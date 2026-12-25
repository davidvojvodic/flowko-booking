// Flowko U42: a customer moves a visit by the link. Written by the code of a move made by staff (`writeMove`), but checked by
// the online rules (onlineTimes.ts) and never saved in spite of a warning. Google is asked before the worker's lock, anew;
// under the lock the visit is read again and every question is asked once more. Every refusal is a code and nothing is
// written then. Mails and the worker's Google calendar follow after the answer (`afterCustomerMove`). Server only.
import { formatHm } from "@calcom/lib/flowkoBusiness/desk";
import type { MoveSaveAnswer, MoveSaveInput } from "@calcom/lib/flowkoBusiness/moveRequests";
import { onlineWindow } from "@calcom/lib/flowkoBusiness/onlineWindow";
import { todayIn } from "@calcom/lib/flowkoBusiness/roster";
import { dayBounds } from "@calcom/lib/flowkoSalon";
import logger from "@calcom/lib/logger";
import type { Prisma } from "@calcom/prisma/client";
import { BookingStatus } from "@calcom/prisma/enums";
import { customerAndWorker, writeMove } from "./bookingChange";
import {
  type GoogleBusy,
  googleBusyFor,
  googleWithTimeout,
  loadTeamBookings,
  readMovable,
  stepsFromCopy,
  withoutOwnGoogle,
} from "./bookingDay";
import {
  isIdempotencyKeyConflict,
  isServiceForeignKeyRace,
  sendMoveMailsAfterCommit,
  syncGoogleAfterCommit,
} from "./bookingWriter";
import type { FlowkoDb } from "./db";
import { FlowkoBusinessError } from "./errors";
import { memberTx } from "./memberTx";
import { keptGoogleBusyFor } from "./onlineGoogle";
import { type OnlineDeps, onlineStartsOf } from "./onlineTimes";
import { loadBusinessDay } from "./roster";
import { type Asker, isMember, visitAskedAbout } from "./visitMove";
import { lockWorkerAdvisory } from "./workerLock";

const log = logger.getSubLogger({ prefix: ["flowko-customer-move"] });

/** A move that was written just now: it still needs `afterCustomerMove`. */
export type CustomerMove = { bookingId: number; workerUserId: number; from: Date; to: Date };
export type CustomerMoveResult = { answer: MoveSaveAnswer; moved: CustomerMove | null };
type Input = MoveSaveInput & Asker;

const refuse = (code: Exclude<MoveSaveAnswer["code"], "saved">): CustomerMoveResult => ({
  answer: { code },
  moved: null,
});

/**
 * The answer when the visit stands at the new time already, else null. It is built from the visit alone, so the first
 * answer and every repeat are the same.
 */
async function standsThere(db: FlowkoDb, input: Input): Promise<MoveSaveAnswer | null> {
  const visit = await db.booking.findUnique({
    where: { uid: input.uid },
    select: {
      status: true,
      startTime: true,
      eventType: {
        select: {
          flowkoWorkerMirror: { select: { businessId: true, business: { select: { timeZone: true } } } },
        },
      },
    },
  });
  const mirror = visit?.eventType?.flowkoWorkerMirror;
  if (!visit || !mirror || visit.status !== BookingStatus.ACCEPTED) return null;
  if (visit.startTime.getTime() !== Date.parse(input.to)) return null;
  if (await isMember(db, input.sessionUserId, mirror.businessId)) return null;
  const { timeZone } = mirror.business;
  return {
    code: "saved",
    date: todayIn(timeZone, visit.startTime),
    time: formatHm(visit.startTime.getTime(), timeZone),
  };
}

/**
 * Refused, unless the visit stands at the new time by now: this very request, sent before and slow, may have moved it since
 * the last look.
 */
async function refuseUnlessThere(
  db: FlowkoDb,
  input: Input,
  code: "changed" | "failed"
): Promise<CustomerMoveResult> {
  const answer = await standsThere(db, input);
  return answer ? { answer, moved: null } : refuse(code);
}

/** Why a customer reads that it did not work: a code only, never whose visit it is. */
const logNotSaved = (businessId: number, code: string) =>
  log.warn("customer move not saved", { businessId, code });

async function moveUnderLock(
  tx: Prisma.TransactionClient,
  input: Input,
  workerUserId: number,
  google: GoogleBusy,
  now: Date
): Promise<CustomerMoveResult> {
  await lockWorkerAdvisory(tx, workerUserId);
  const again = await standsThere(tx, input);
  if (again) return { answer: again, moved: null };
  const visit = await visitAskedAbout(tx, input, now);
  if (!visit) return refuse("changed");
  const { bookingId, businessId, timeZone, worker } = visit;
  const start = Date.parse(input.to);
  const day = await loadBusinessDay(tx, businessId, todayIn(timeZone, new Date(start)));
  const bookings = await loadTeamBookings(tx, businessId, [workerUserId], day.rules.day, bookingId);
  const taken = {
    bookings: bookings.get(workerUserId) ?? [],
    googleBusy: withoutOwnGoogle(google, visit.rows).busy,
  };
  const { bookable } = onlineWindow(now, visit.limits, timeZone);
  const starts = onlineStartsOf(day, worker.memberId, taken, stepsFromCopy(visit.rows), bookable);
  if (!starts.includes(start)) return refuse("taken");
  // Free by the salon's own calendar, but nobody knows about the worker's Google: then it is not „taken“.
  if (google.unavailable) {
    logNotSaved(businessId, "google_unavailable");
    return refuse("failed");
  }

  await writeMove(tx, {
    ref: { bookingId, businessId },
    workerUserId,
    start,
    visit: await readMovable(tx, bookingId, now),
    // A cancellation or a corrected e-mail does not wait for the worker's lock: the link still has to name the visit.
    guard: { uid: input.uid },
    movedBy: {
      actorMemberId: null,
      actorName: (await customerAndWorker(tx, bookingId)).name,
      userId: input.sessionUserId,
      details: { by: "customer" },
    },
    movedAt: now,
  });
  const answer = await standsThere(tx, input);
  if (!answer) throw new Error(`Flowko U42: the visit just moved is not there (booking ${bookingId})`);
  return { answer, moved: { bookingId, workerUserId, from: new Date(visit.start), to: new Date(start) } };
}

/** Moves the visit behind the link to the new time, if it still stands where the customer saw it. */
export async function saveCustomerMove(
  db: FlowkoDb,
  input: Input,
  now: Date,
  deps: OnlineDeps = {}
): Promise<CustomerMoveResult> {
  // Before the rule: a visit moved to tomorrow morning is past its deadline, and its repeat still has to hear „saved“.
  const again = await standsThere(db, input);
  if (again) return { answer: again, moved: null };
  const visit = await visitAskedAbout(db, input, now);
  if (!visit) return refuseUnlessThere(db, input, "changed");
  // A time outside the notice and the horizon is no reason to ask Google; a date that does not exist is outside too.
  const start = Date.parse(input.to);
  const { bookable } = onlineWindow(now, visit.limits, visit.timeZone);
  if (!(start >= bookable.start && start < bookable.end)) return refuse("taken");
  const { userId } = visit.worker;
  const range = dayBounds(todayIn(visit.timeZone, new Date(start)), visit.timeZone);
  const google = await googleWithTimeout(deps.googleBusy ?? googleBusyFor, userId, range);
  try {
    const result = await memberTx(db, (tx) => moveUnderLock(tx, input, userId, google, now));
    // The page reads the times again: a calendar that has just taken this one must not offer it from what is kept.
    if (result.answer.code === "taken") keptGoogleBusyFor.forget(userId);
    return result;
  } catch (error) {
    // Outside the transaction: on Postgres the failed statement has aborted it.
    if (isIdempotencyKeyConflict(error)) return refuse("taken");
    if (isServiceForeignKeyRace(error)) return refuse("changed");
    if (!(error instanceof FlowkoBusinessError)) throw error;
    // Cancelled, or given another link, between the reading and the write.
    if (error.code === "booking_not_active") return refuse("changed");
    if (error.code !== "member_conflict") throw error;
    // Waited too long for the worker's day.
    logNotSaved(visit.businessId, error.code);
    return refuseUnlessThere(db, input, "failed");
  }
}

/**
 * What follows a move once the customer has the answer: the mails and the worker's Google calendar. Neither ever throws;
 * a failure is logged by class only and the visit stays where it was moved. The booking page may offer the old time as
 * soon as Google knows of the move, so what was kept about that calendar is dropped then.
 */
export async function afterCustomerMove(db: FlowkoDb, move: CustomerMove): Promise<void> {
  const { bookingId, workerUserId } = move;
  const google = syncGoogleAfterCommit(db, bookingId).then(() => keptGoogleBusyFor.forget(workerUserId));
  await Promise.all([sendMoveMailsAfterCommit(bookingId, move), google]);
}
