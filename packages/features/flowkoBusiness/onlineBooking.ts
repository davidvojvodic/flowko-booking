// Flowko U41: a customer books on the page. Checked and written like a visit made by staff (bookingWriter.ts), but by
// the online rules (onlineTimes.ts) and never in spite of a warning. Online saves of one business go one after the other
// and only for the moment of writing: in that turn come the form key, the offer, the 3 visits, the workers' locks, the
// choice for „Kdorkoli“ and the write. Google is asked before it, anew. Every refusal is a code and nothing is saved.
// Mails and the worker's Google calendar follow after the answer (`afterOnlineVisit`). Server only.
import { checkRateLimitAndThrowError } from "@calcom/lib/checkRateLimitAndThrowError";
import type { OnlineSaveAnswer, OnlineSaveInput } from "@calcom/lib/flowkoBusiness/onlineRequests";
import { onlineWindow } from "@calcom/lib/flowkoBusiness/onlineWindow";
import { addDays, todayIn, weekdayOf } from "@calcom/lib/flowkoBusiness/roster";
import { WEEKDAYS } from "@calcom/lib/flowkoBusiness/schemas";
import { dayBounds, type Interval, type LocalDate } from "@calcom/lib/flowkoSalon";
import { HttpError } from "@calcom/lib/http-error";
import logger from "@calcom/lib/logger";
import { piiHasher } from "@calcom/lib/server/PiiHasher";
import { Prisma } from "@calcom/prisma/client";
import { BookingStatus } from "@calcom/prisma/enums";
import {
  combinedSteps,
  type GoogleBusy,
  googleBusyFor,
  googleWithTimeout,
  HOLDING_STATUSES,
  loadOnlineVisit,
  loadTeamBookings,
} from "./bookingDay";
import {
  bookableWorker,
  bookableWorkerSelect,
  bookingTitle,
  insertVisit,
  isIdempotencyKeyConflict,
  isServiceForeignKeyRace,
  sendMailAfterCommit,
  syncGoogleAfterCommit,
} from "./bookingWriter";
import { type Customer, parseCustomer } from "./customer";
import type { FlowkoDb } from "./db";
import { FlowkoBusinessError } from "./errors";
import { memberTx } from "./memberTx";
import { ensureWorkerMirror } from "./mirror";
import { type AskGoogle, keptGoogleBusyFor } from "./onlineGoogle";
import { type OnlineOffer, readOnlineOffer } from "./onlineOffer";
import { onlineStartsOf } from "./onlineTimes";
import { loadBusinessDay } from "./roster";
import { lockOnlineTurn, lockWorkerAdvisory } from "./workerLock";

const log = logger.getSubLogger({ prefix: ["flowko-online-booking"] });

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;
/** Upcoming online visits of one customer in one business. */
const ONLINE_VISITS_PER_CUSTOMER = 3;
/** Online visits of one business within 24 hours. */
const ONLINE_VISITS_PER_DAY = 60;
const TRIES_PER_HOUR = 5;

export type OnlineSaveDeps = { googleBusy?: AskGoogle };
/** `bookingId` only for a visit that was written just now: it still needs `afterOnlineVisit`. */
export type OnlineSaveResult = { answer: OnlineSaveAnswer; bookingId: number | null };
type OfferedWorker = OnlineOffer["workers"][number];
type Refusal = Exclude<OnlineSaveAnswer["code"], "saved">;

const refuse = (code: Refusal): OnlineSaveResult => ({ answer: { code }, bookingId: null });

/**
 * The answer to a form that has been saved already, or null for a new one. It is built from the visit alone, so the
 * first answer and every repeat are the same. A key that belongs to anything but this very visit (another business,
 * person, time or customer, a visit cancelled since) leads back to the choice, without a word about what it belongs to.
 */
async function savedBefore(
  db: FlowkoDb,
  input: OnlineSaveInput,
  customer: Customer
): Promise<OnlineSaveAnswer | null> {
  const saved = await db.flowkoOnlineVisit.findUnique({
    where: { formKey: input.formKey },
    select: {
      business: { select: { slug: true, timeZone: true } },
      booking: {
        select: {
          status: true,
          startTime: true,
          endTime: true,
          attendees: { select: { email: true, phoneNumber: true } },
          flowkoBookingSteps: {
            select: { serviceId: true, serviceName: true },
            orderBy: { index: "asc" },
          },
          eventType: {
            select: {
              flowkoWorkerMirror: { select: { member: { select: { id: true, displayName: true } } } },
            },
          },
        },
      },
    },
  });
  if (!saved) return null;
  const { business, booking } = saved;
  const worker = booking.eventType?.flowkoWorkerMirror?.member;
  const services = new Map(booking.flowkoBookingSteps.map((step) => [step.serviceId, step.serviceName]));
  const sameVisit =
    business.slug === input.slug &&
    booking.status === BookingStatus.ACCEPTED &&
    booking.startTime.getTime() === Date.parse(input.start) &&
    (input.workerId === null || input.workerId === worker?.id) &&
    services.size === input.serviceIds.length &&
    input.serviceIds.every((id) => services.has(id)) &&
    booking.attendees.some((a) => a.email === customer.attendeeEmail && a.phoneNumber === customer.phone);
  if (!sameVisit || !worker) return { code: "changed" };
  return {
    code: "saved",
    timeZone: business.timeZone,
    date: todayIn(business.timeZone, booking.startTime),
    start: booking.startTime.toISOString(),
    end: booking.endTime.toISOString(),
    services: Array.from(services.values()),
    worker: worker.displayName,
  };
}

/** The offer as the customer saw it, or why not. */
async function offerSeen(db: FlowkoDb, input: OnlineSaveInput): Promise<OnlineOffer | "off" | "changed"> {
  const offer = await readOnlineOffer(db, input);
  if (typeof offer === "string") return offer;
  return offer.minutes === input.minutes && offer.priceCents === input.priceCents ? offer : "changed";
}

function weekOf(date: LocalDate, timeZone: string): Interval {
  const monday = addDays(date, -WEEKDAYS.indexOf(weekdayOf(date)));
  return { start: dayBounds(monday, timeZone).start, end: dayBounds(addDays(monday, 6), timeZone).end };
}

/**
 * Upcoming online visits under the same e-mail or the same phone. Both are stored as customer.ts writes them, so
 * another spelling of the same number is the same number.
 */
function upcomingVisits(
  tx: Prisma.TransactionClient,
  businessId: number,
  customer: Customer,
  now: Date
): Promise<number> {
  return tx.flowkoOnlineVisit.count({
    where: {
      businessId,
      booking: {
        status: { in: HOLDING_STATUSES },
        startTime: { gt: now },
        attendees: { some: { OR: [{ email: customer.attendeeEmail }, { phoneNumber: customer.phone }] } },
      },
    },
  });
}

/** Tries of one customer, by e-mail and by phone; the counters hold hashes only. */
async function triedTooOften(customer: Customer): Promise<boolean> {
  try {
    for (const [name, value] of [
      ["Email", customer.attendeeEmail],
      ["Phone", customer.phone ?? ""],
    ]) {
      await checkRateLimitAndThrowError({
        rateLimitingType: "core",
        identifier: `flowkoOnlineSave${name}:${piiHasher.hash(value)}`,
        opts: { limit: { limit: TRIES_PER_HOUR, duration: "1h" } },
      });
    }
    return false;
  } catch (error) {
    if (error instanceof HttpError && error.statusCode === 429) return true;
    throw error;
  }
}

type Candidate = { memberId: number; day: number; week: number };

/** „Kdorkoli“: the fewest visits that day, then that week; `free` is in calendar order, so the first wins a draw. */
function fewestVisits(free: Candidate[]): Candidate | undefined {
  return free.slice().sort((a, b) => a.day - b.day || a.week - b.week)[0];
}

/**
 * What happens in the turn. The offer is read again: the salon may have changed it while Google was being asked.
 */
async function saveInTurn(
  tx: Prisma.TransactionClient,
  businessId: number,
  input: OnlineSaveInput,
  customer: Customer,
  google: Map<number, GoogleBusy>,
  now: Date
): Promise<OnlineSaveResult> {
  await lockOnlineTurn(tx, businessId);
  const again = await savedBefore(tx, input, customer);
  if (again) return { answer: again, bookingId: null };
  const offer = await offerSeen(tx, input);
  if (typeof offer === "string") return refuse(offer);

  // Counted in the database, not in the process: exact in the turn, and a new version does not start again at 0.
  const today = await tx.flowkoOnlineVisit.count({
    where: { businessId, createdAt: { gt: new Date(now.getTime() - DAY_MS) } },
  });
  if (today >= ONLINE_VISITS_PER_DAY) return refuse("notNow");
  if ((await upcomingVisits(tx, businessId, customer, now)) >= ONLINE_VISITS_PER_CUSTOMER) {
    return refuse("limit");
  }

  const { timeZone } = offer;
  const start = Date.parse(input.start);
  const date = todayIn(timeZone, new Date(start));
  const week = weekOf(date, timeZone);
  const visit = await loadOnlineVisit(tx, businessId, input.serviceIds);
  const steps = combinedSteps(visit.services);
  const { bookable } = onlineWindow(now, offer.limits, timeZone);

  // Who cannot be read is not chosen; when that is everybody, nobody knows whether the time is free.
  const isRead = (worker: OfferedWorker) => google.get(worker.memberId)?.unavailable === false;
  const people = offer.workers.filter(isRead);
  if (people.length === 0) return refuse("failed");

  // Everyone who may be chosen is locked before the choice, so whoever is chosen stays free, and in ascending user id
  // like the roster savers: the calendar's order would let the two wait for each other.
  const userIds = offer.workers.map((worker) => worker.userId).sort((a, b) => a - b);
  for (const userId of userIds) await lockWorkerAdvisory(tx, userId);
  const day = await loadBusinessDay(tx, businessId, date);
  const bookings = await loadTeamBookings(tx, businessId, userIds, week);
  const isFree = (worker: OfferedWorker) => {
    const taken = {
      bookings: bookings.get(worker.userId) ?? [],
      googleBusy: google.get(worker.memberId)?.busy ?? [],
    };
    return onlineStartsOf(day, worker.memberId, taken, steps, bookable).includes(start);
  };
  const free = people.filter(isFree).map(({ memberId, userId }): Candidate => {
    // Every visit on the calendar that begins in that time and still stands; private bookings are not work here.
    const visitsIn = (time: Interval) =>
      (bookings.get(userId) ?? []).filter((b) => b.onCalendar && b.start >= time.start && b.start < time.end)
        .length;
    return { memberId, day: visitsIn(day.rules.day), week: visitsIn(week) };
  });
  const chosen = fewestVisits(free);
  if (!chosen) {
    // Someone unread who is free by the salon's calendar may well be free: then it is not „taken“.
    const perhaps = offer.workers.some((worker) => !isRead(worker) && isFree(worker));
    return refuse(perhaps ? "failed" : "taken");
  }

  const member = await tx.flowkoBusinessMember.findUniqueOrThrow({
    where: { id: chosen.memberId },
    select: bookableWorkerSelect,
  });
  const worker = bookableWorker(member);
  const mirror = await ensureWorkerMirror(tx, worker.memberId);
  const written = await insertVisit(
    tx,
    businessId,
    mirror.eventTypeId,
    {
      worker,
      customer,
      services: visit.services,
      start,
      end: start + offer.minutes * MINUTE_MS,
      timeZone,
      location: offer.address,
      title: await bookingTitle(worker, visit.services, customer, offer.minutes),
    },
    { actorMemberId: null, actorName: customer.name, userId: null, details: { by: "customer" } }
  );
  await tx.flowkoOnlineVisit.create({
    data: {
      bookingId: written.bookingId,
      businessId,
      formKey: input.formKey,
      totalPriceCents: offer.priceCents,
      createdAt: now,
    },
  });
  const answer = await savedBefore(tx, input, customer);
  if (!answer)
    throw new Error(`Flowko U41: the visit just written is not there (booking ${written.bookingId})`);
  return { answer, bookingId: written.bookingId };
}

/** Books the visit of a form. A phone number or an e-mail address the app does not accept is bad_customer. */
export async function saveOnlineVisit(
  db: FlowkoDb,
  input: OnlineSaveInput,
  now: Date,
  deps: OnlineSaveDeps = {}
): Promise<OnlineSaveResult> {
  if (input.website !== "") return refuse("notNow");
  const customer = parseCustomer(input);
  // Staff may enter one of them; here both are needed, for the confirmation and for the 3 visits.
  if (customer.email === null || customer.phone === null) throw new FlowkoBusinessError("bad_customer");
  // Before the limits and the offer, so that a repeat hears the same also when the salon has changed something since.
  const again = await savedBefore(db, input, customer);
  if (again) return { answer: again, bookingId: null };
  if (await triedTooOften(customer)) return refuse("notNow");
  const offer = await offerSeen(db, input);
  if (typeof offer === "string") return refuse(offer);
  // A time outside the notice and the horizon is no reason to ask Google.
  const start = Date.parse(input.start);
  const { bookable } = onlineWindow(now, offer.limits, offer.timeZone);
  if (start < bookable.start || start >= bookable.end) return refuse("taken");
  const range = dayBounds(todayIn(offer.timeZone, new Date(start)), offer.timeZone);
  const google = new Map(
    await Promise.all(
      offer.workers.map(
        async ({ memberId, userId }): Promise<[number, GoogleBusy]> => [
          memberId,
          await googleWithTimeout(deps.googleBusy ?? googleBusyFor, userId, range),
        ]
      )
    )
  );
  try {
    const result = await memberTx(db, (tx) => saveInTurn(tx, offer.businessId, input, customer, google, now));
    // The page reads the day again: a calendar that has just taken this time must not offer it from what is kept.
    if (result.answer.code === "taken") {
      for (const { userId } of offer.workers) keptGoogleBusyFor.forget(userId);
    }
    return result;
  } catch (error) {
    // Outside the transaction: on Postgres the failed statement has aborted it.
    if (isIdempotencyKeyConflict(error)) return refuse("taken");
    if (isServiceForeignKeyRace(error)) return refuse("changed");
    // The same form key in another business at the same moment: the turn is one per business, the key is not.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const other = await savedBefore(db, input, customer);
      if (other) return { answer: other, bookingId: null };
    }
    // Waited too long for the turn or a worker.
    if (error instanceof FlowkoBusinessError && error.code === "member_conflict") {
      log.warn("online visit not saved", { businessId: offer.businessId, errorClass: error.name });
      return refuse("failed");
    }
    throw error;
  }
}

/**
 * What follows a saved visit once the customer has the answer: the mails to the customer, the salon and the worker, and
 * the worker's Google calendar. Neither ever throws; a failure is logged by class only and the visit stays.
 */
export async function afterOnlineVisit(db: FlowkoDb, bookingId: number): Promise<void> {
  await Promise.all([sendMailAfterCommit("online", bookingId), syncGoogleAfterCommit(db, bookingId)]);
}
