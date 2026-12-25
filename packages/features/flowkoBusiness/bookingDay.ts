// Flowko U27: what the booking writer (Task 5) and the free-starts API (Task 8) read before they place a visit:
// a worker's existing bookings of a day mapped to the U24 engine's ExistingBooking, the worker's Google busy
// time, the grid rounding of "now" (E4), the services of a visit (W5) and the free-starts service itself. The
// U24 engine decides whether a booking's step copy is trusted (availability.ts); this module only maps rows.
// Google code is loaded lazily so the module stays cheap to import. Server only.

import type { getBusyCalendarTimes } from "@calcom/features/calendars/lib/CalendarManager";
import { serviceStepsSchema } from "@calcom/lib/flowkoBusiness/schemas";
import {
  busyIntervals, // Flowko U32a
  concatServices,
  type ExistingBooking,
  freeStarts,
  type Interval,
  type LocalDate,
  type PlacedStep,
  roundDownToGrid, // Flowko U28: moved to flowkoSalon/time.ts
  type ServiceStep,
  subtract, // Flowko U32a
} from "@calcom/lib/flowkoSalon";
import logger from "@calcom/lib/logger";
import type { Prisma } from "@calcom/prisma/client"; // Flowko U41
import { BookingStatus } from "@calcom/prisma/enums";
import { requireBookingAccess, requireBusinessAccess } from "./access";
import type { FlowkoDb } from "./db";
import { FlowkoBusinessError } from "./errors";
import { businessBookingById } from "./mirror"; // Flowko U32a
import { loadBusinessDay } from "./roster";

const MAX_SERVICES_PER_VISIT = 5;
const MINUTE_MS = 60_000;
/** W3: bookings in these states hold the worker's time. */
// Flowko U28: exported for the desk read service (desk.ts).
export const HOLDING_STATUSES = [BookingStatus.ACCEPTED, BookingStatus.PENDING, BookingStatus.AWAITING_HOST];

const log = logger.getSubLogger({ prefix: ["flowko-booking-day"] });

export type StepCopyRow = { index: number; kind: "busy" | "processing"; startTime: Date; endTime: Date };

const toPlacedSteps = (steps: StepCopyRow[]): PlacedStep[] =>
  steps.map(
    (s): PlacedStep => ({
      index: s.index,
      kind: s.kind,
      start: s.startTime.getTime(),
      end: s.endTime.getTime(),
    })
  );

/** A booking row and its step rows as the engine's ExistingBooking; no rows = no `steps` (blocks its whole span). */
export function toExistingBooking(b: {
  startTime: Date;
  endTime: Date;
  steps: StepCopyRow[];
}): ExistingBooking {
  const existing: ExistingBooking = { start: b.startTime.getTime(), end: b.endTime.getTime() };
  if (b.steps.length > 0) {
    existing.steps = toPlacedSteps(b.steps);
  }
  return existing;
}

/** The booking's own step copy as engine steps (serviceRef = the row's index), in index order. */
// Flowko U32a: moved here from bookingChange.ts; the free starts of a move use it too.
export function stepsFromCopy(rows: StepCopyRow[]): ServiceStep[] {
  return rows.map((row) => ({
    kind: row.kind,
    minutes: Math.round((row.endTime.getTime() - row.startTime.getTime()) / MINUTE_MS),
    serviceRef: String(row.index),
  }));
}

/**
 * Flowko U30: R6 — the booking's own busy steps are in Google as its own events; for its own move they are not
 * external busy time (unless Google could not be read: then the whole day stands in for the failure and stays).
 * Flowko U32a: shared by the save (bookingChange.ts) and the free starts of a move.
 */
export function withoutOwnGoogle(google: GoogleBusy, rows: StepCopyRow[]): GoogleBusy {
  if (google.unavailable) return google;
  const own = busyIntervals(toPlacedSteps(rows));
  return { busy: subtract(google.busy, own), unavailable: false };
}

/** Flowko U41: W3 as a query, shared by one worker's day and a whole team's range. */
const holdingIn = (range: Interval) => ({
  status: { in: HOLDING_STATUSES },
  startTime: { lt: new Date(range.end) },
  endTime: { gt: new Date(range.start) },
});
const bookingTimes = {
  startTime: true,
  endTime: true,
  flowkoBookingSteps: {
    select: { index: true, kind: true, startTime: true, endTime: true },
    orderBy: { index: "asc" },
  },
} satisfies Prisma.BookingSelect;

/**
 * W3: the user's ACCEPTED, PENDING and AWAITING_HOST bookings that overlap `day` (startTime < day.end and
 * endTime > day.start), with their step copies ordered by index; `exceptBookingId` leaves one booking out (a
 * move must not collide with itself). Every booking of the user counts, business or Cal's own.
 */
export async function loadWorkerBookings(
  db: FlowkoDb,
  userId: number,
  day: Interval,
  exceptBookingId?: number
): Promise<ExistingBooking[]> {
  const rows = await db.booking.findMany({
    where: {
      userId,
      ...holdingIn(day),
      ...(exceptBookingId !== undefined && { id: { not: exceptBookingId } }),
    },
    select: bookingTimes,
    orderBy: { startTime: "asc" },
  });
  return rows.map((row) =>
    toExistingBooking({ startTime: row.startTime, endTime: row.endTime, steps: row.flowkoBookingSteps })
  );
}

/** Flowko U41: a booking as online booking needs it; see OnlineWorkerDay. */
export type TeamBooking = ExistingBooking & { onCalendar: boolean };

/**
 * Flowko U41: the same bookings as loadWorkerBookings for several workers of the business and any stretch of time,
 * read at once. `onCalendar`: a visit on this business's calendar; the worker's other bookings (Cal's own) hold
 * their time all the same, staff see them without details. `exceptBookingId` leaves one booking out, as above.
 */
export async function loadTeamBookings(
  db: FlowkoDb,
  businessId: number,
  userIds: number[],
  range: Interval,
  exceptBookingId?: number
): Promise<Map<number, TeamBooking[]>> {
  const byUser = new Map(userIds.map((userId): [number, TeamBooking[]] => [userId, []]));
  if (userIds.length === 0) return byUser;
  const mirrors = await db.flowkoWorkerMirror.findMany({
    where: { businessId },
    select: { eventTypeId: true },
  });
  const calendar = new Set(mirrors.map((m) => m.eventTypeId));
  const rows = await db.booking.findMany({
    where: {
      userId: { in: userIds },
      ...holdingIn(range),
      ...(exceptBookingId !== undefined && { id: { not: exceptBookingId } }),
    },
    select: { ...bookingTimes, userId: true, eventTypeId: true },
    orderBy: { startTime: "asc" },
  });
  for (const row of rows) {
    if (row.userId === null) continue;
    byUser.get(row.userId)?.push({
      ...toExistingBooking({ startTime: row.startTime, endTime: row.endTime, steps: row.flowkoBookingSteps }),
      onCalendar: row.eventTypeId !== null && calendar.has(row.eventTypeId),
    });
  }
  return byUser;
}

export type GoogleBusy = { busy: Interval[]; unavailable: boolean };

/** What goes wrong with Google is logged by class only: messages can quote calendar names or addresses. */
function failedGoogle(day: Interval, reason: string): GoogleBusy {
  log.warn("google busy unavailable", { reason });
  return { busy: [day], unavailable: true };
}

/**
 * The user's busy time from their connected calendars for `day`, mode "slots", user-level selected calendars.
 * No calendar credential: nothing busy and available. A failed or thrown fetch fails closed: the whole day busy
 * and `unavailable` (the desk may book anyway, the writer decides). The Google code is imported lazily.
 */
export async function googleBusyFor(
  userId: number,
  day: Interval,
  deps: { getBusy?: typeof getBusyCalendarTimes } = {}
): Promise<GoogleBusy> {
  try {
    const { getUsersCredentialsIncludeServiceAccountKey } = await import(
      "@calcom/app-store/delegationCredential"
    );
    const credentials = (await getUsersCredentialsIncludeServiceAccountKey({ id: userId, email: "" })).filter(
      (c) => c.type.endsWith("_calendar")
    );
    if (credentials.length === 0) return { busy: [], unavailable: false };

    const getBusy =
      deps.getBusy ?? (await import("@calcom/features/calendars/lib/CalendarManager")).getBusyCalendarTimes;
    const { SelectedCalendarRepository } = await import(
      "@calcom/features/selectedCalendar/repositories/SelectedCalendarRepository"
    );
    const selectedCalendars = await SelectedCalendarRepository.findManyUserLevel({ where: { userId } });

    const result = await getBusy(
      credentials,
      new Date(day.start).toISOString(),
      new Date(day.end).toISOString(),
      selectedCalendars,
      "slots"
    );
    if (!result.success) return failedGoogle(day, "fetch_failed");
    const busy: Interval[] = [];
    for (const item of result.data) {
      const start = new Date(item.start).getTime();
      const end = new Date(item.end).getTime();
      if (Number.isFinite(start) && Number.isFinite(end) && end > start) busy.push({ start, end });
    }
    return { busy, unavailable: false };
  } catch (error) {
    return failedGoogle(day, error instanceof Error ? error.name : typeof error);
  }
}

/** R3: how long a read waits for one user's Google busy time. */
const GOOGLE_TIMEOUT_MS = 3_000;

/**
 * R3: one user's Google busy time for the whole range, never longer than 3 s. A failure (googleBusyFor's
 * whole-range `unavailable` block, a rejection or the timeout) is unavailable with no Google block at all.
 * Flowko U41: moved here from desk.ts; the public free times wait as long as the desk does.
 */
export async function googleWithTimeout(
  googleBusy: (userId: number, range: Interval) => Promise<GoogleBusy>,
  userId: number,
  range: Interval
): Promise<GoogleBusy> {
  const unavailable: GoogleBusy = { busy: [], unavailable: true };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<GoogleBusy>((resolve) => {
    timer = setTimeout(() => resolve(unavailable), GOOGLE_TIMEOUT_MS);
  });
  try {
    const result = await Promise.race([googleBusy(userId, range).catch(() => unavailable), timeout]);
    return result.unavailable ? unavailable : { busy: result.busy, unavailable: false };
  } finally {
    clearTimeout(timer);
  }
}

// Flowko U28: roundDownToGrid moved to @calcom/lib/flowkoSalon (client-safe, shared with the desk); re-exported here.
export { roundDownToGrid };

export type ServiceForBooking = { id: number; name: string; steps: ServiceStep[] };

function distinctIdsOrFail(serviceIds: number[]): void {
  if (
    serviceIds.length < 1 ||
    serviceIds.length > MAX_SERVICES_PER_VISIT ||
    !serviceIds.every((id) => Number.isInteger(id) && id > 0) ||
    new Set(serviceIds).size !== serviceIds.length
  ) {
    throw new FlowkoBusinessError("bad_booking");
  }
}

/**
 * The business's services in input order; an unknown id or another business's id is bad_booking. Flowko U41: "list" =
 * in the order of the business's own list instead.
 */
async function readServices(
  db: FlowkoDb,
  businessId: number,
  serviceIds: number[],
  order: "input" | "list" = "input"
): Promise<ServiceForBooking[]> {
  distinctIdsOrFail(serviceIds);
  const rows = await db.flowkoService.findMany({
    where: { id: { in: serviceIds }, businessId },
    select: { id: true, name: true, steps: true },
    orderBy: [{ position: "asc" }, { id: "asc" }],
  });
  if (rows.length !== serviceIds.length) throw new FlowkoBusinessError("bad_booking");
  const byId = new Map(rows.map((row) => [row.id, row]));
  const ordered = order === "list" ? rows.map((row) => row.id) : serviceIds;
  return ordered.map((id) => {
    const row = byId.get(id);
    if (!row) throw new FlowkoBusinessError("bad_booking");
    const steps = serviceStepsSchema.safeParse(row.steps);
    // Stored steps are validated on write; a failure here is corrupt data, not a bad request.
    if (!steps.success) throw new Error("Flowko U27: stored service steps invalid");
    return { id: row.id, name: row.name, steps: steps.data };
  });
}

/** For each member: how many of `serviceIds` the member performs. */
async function assignedServiceCounts(db: FlowkoDb, serviceIds: number[]): Promise<Map<number, number>> {
  // At most five ids; OR of equalities rather than `in` (prismock returns nothing for `in` on this composite-key model).
  const rows = await db.flowkoServiceWorker.findMany({
    where: { OR: serviceIds.map((serviceId) => ({ serviceId })) },
    select: { memberId: true, serviceId: true },
  });
  const counts = new Map<number, number>();
  for (const row of rows) counts.set(row.memberId, (counts.get(row.memberId) ?? 0) + 1);
  return counts;
}

/**
 * W5: the visit's 1–5 distinct services of the business, in input order, all assigned to the worker. Duplicates,
 * unknown ids and another business's ids are bad_booking; a service the worker does not perform is
 * service_not_assigned.
 */
export async function loadServicesForWorker(
  db: FlowkoDb,
  businessId: number,
  memberId: number,
  serviceIds: number[]
): Promise<ServiceForBooking[]> {
  const services = await readServices(db, businessId, serviceIds);
  const counts = await assignedServiceCounts(db, serviceIds);
  if ((counts.get(memberId) ?? 0) !== serviceIds.length)
    throw new FlowkoBusinessError("service_not_assigned");
  return services;
}

/**
 * Flowko U41: a visit booked online: its services in the order of the business's own list, whatever order the customer
 * tapped them in, and the members who perform all of them.
 */
export async function loadOnlineVisit(
  db: FlowkoDb,
  businessId: number,
  serviceIds: number[]
): Promise<{ services: ServiceForBooking[]; performs: (memberId: number) => boolean }> {
  const services = await readServices(db, businessId, serviceIds, "list");
  const counts = await assignedServiceCounts(db, serviceIds);
  return { services, performs: (memberId) => counts.get(memberId) === services.length };
}

/** The visit's steps back to back in input order; every step carries its service's id as serviceRef. */
export function combinedSteps(services: ServiceForBooking[]): ServiceStep[] {
  return concatServices(services.map((s) => s.steps.map((step) => ({ ...step, serviceRef: String(s.id) }))));
}

/** Flowko U32a: for a new visit the services, for a move the booking alone. */
export type FreeStartsInput = { date: LocalDate } & ({ serviceIds: number[] } | { movingBookingId: number });

export type FreeStartsView = {
  date: LocalDate;
  timeZone: string;
  slotStepMinutes: number;
  holiday: { name: string; open: boolean } | null;
  workers: Array<{ memberId: number; displayName: string; starts: string[]; googleUnavailable: boolean }>;
};

/**
 * The booking's status, start and step copy (index order); the move reads it again under the lock. Flowko U28:
 * a booking that has ended (endTime ≤ now) is booking_not_active (R6), checked again under the lock.
 */
// Flowko U32a: moved here from bookingChange.ts; the free starts of a move refuse the same bookings.
export async function readMovable(db: FlowkoDb, bookingId: number, now: Date) {
  const booking = await db.booking.findUnique({
    where: { id: bookingId },
    select: {
      status: true,
      startTime: true,
      endTime: true, // Flowko U28
      flowkoBookingSteps: {
        select: {
          index: true,
          kind: true,
          startTime: true,
          endTime: true,
          serviceId: true,
          serviceName: true,
        },
        orderBy: { index: "asc" },
      },
    },
  });
  if (!booking || booking.status !== BookingStatus.ACCEPTED) {
    throw new FlowkoBusinessError("booking_not_active");
  }
  if (booking.endTime.getTime() <= now.getTime()) throw new FlowkoBusinessError("booking_not_active");
  // Every business booking is written with its step copy (W1).
  if (booking.flowkoBookingSteps.length === 0) throw new Error("Flowko U27: business booking without steps");
  return { fromStart: booking.startTime, rows: booking.flowkoBookingSteps };
}

/**
 * Flowko U32a: the booking being moved, refused like the save refuses it (moveBusinessBooking): no right to act on
 * it, unknown or of another business = forbidden; not a live business booking = booking_not_active or bad_booking.
 */
async function readMoving(db: FlowkoDb, actorUserId: number, bookingId: number, now: Date) {
  const { access } = await requireBookingAccess(db, actorUserId, bookingId, "act");
  const ref = await businessBookingById(db, bookingId);
  if (!ref || ref.businessId !== access.businessId) throw new FlowkoBusinessError("bad_booking");
  const { fromStart, rows } = await readMovable(db, bookingId, now);
  return {
    access,
    steps: stepsFromCopy(rows),
    rows,
    bookingId,
    memberId: ref.memberId,
    start: fromStart.getTime(),
  };
}

/** The visit asked for by its services, and how many of them each worker performs. */
async function readVisit(db: FlowkoDb, actorUserId: number, serviceIds: number[]) {
  const access = await requireBusinessAccess(db, actorUserId);
  const services = await readServices(db, access.businessId, serviceIds);
  const counts = await assignedServiceCounts(
    db,
    services.map((s) => s.id)
  );
  return {
    access,
    steps: combinedSteps(services),
    performs: (id: number) => counts.get(id) === services.length,
  };
}

/**
 * The free starts of a day for a visit, per column worker who performs every requested service. Rights: any
 * business access (owner, worker, staff); a stranger gets forbidden. The business grid is used; `now` is rounded
 * down to it and the notice is 0 (E4). Each worker's bookings and Google busy time are read per call.
 * Flowko U32a: `movingBookingId` asks for the starts this booking can move to, by the same rules as the save
 * (moveBusinessBooking): its own worker only, its own step copy as the length (its services may be gone by now), the
 * booking itself and its own Google events left out. Its current start is not offered.
 */
export async function getFreeStarts(
  db: FlowkoDb,
  actorUserId: number,
  input: FreeStartsInput,
  now: Date,
  deps: { googleBusy?: typeof googleBusyFor } = {}
): Promise<FreeStartsView> {
  const moving =
    "movingBookingId" in input ? await readMoving(db, actorUserId, input.movingBookingId, now) : null;
  const visit = "serviceIds" in input ? await readVisit(db, actorUserId, input.serviceIds) : null;
  const asked = moving ?? visit;
  if (!asked) throw new FlowkoBusinessError("bad_booking");
  const { access, steps } = asked;

  const business = await db.flowkoBusiness.findUnique({
    where: { id: access.businessId },
    select: { timeZone: true },
  });
  if (!business) throw new FlowkoBusinessError("forbidden");
  const loaded = await loadBusinessDay(db, access.businessId, input.date);
  const rules = {
    ...loaded.rules,
    minimumNoticeMinutes: 0,
    now: roundDownToGrid(now, loaded.rules.day, loaded.rules.slotStepMinutes),
  };
  const googleBusy = deps.googleBusy ?? googleBusyFor;

  const eligible = loaded.workers.filter((w) =>
    moving ? w.memberId === moving.memberId : visit?.performs(w.memberId)
  );
  const workers = await Promise.all(
    eligible.map(async (w) => {
      const [bookings, readGoogle] = await Promise.all([
        loadWorkerBookings(db, w.userId, loaded.rules.day, moving?.bookingId),
        googleBusy(w.userId, loaded.rules.day),
      ]);
      const google = moving ? withoutOwnGoogle(readGoogle, moving.rows) : readGoogle;
      const starts = freeStarts(
        { shifts: w.shifts, timeOff: w.timeOff, bookings, externalBusy: google.busy },
        steps,
        rules
      ).filter((start) => start !== moving?.start);
      return {
        memberId: w.memberId,
        displayName: w.displayName,
        starts: starts.map((ms) => new Date(ms).toISOString()),
        googleUnavailable: google.unavailable,
      };
    })
  );

  return {
    date: loaded.date,
    timeZone: business.timeZone,
    slotStepMinutes: loaded.rules.slotStepMinutes,
    holiday: loaded.holiday,
    workers,
  };
}
