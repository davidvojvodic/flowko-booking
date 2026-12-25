// Flowko U27: the business booking writer (create). Staff of a business write a stepped visit straight into a
// worker's column: one ordinary Cal Booking on the worker's hidden mirror event type (W1), its per-booking step
// copy and a CREATED action-log row, all in one transaction that first takes the worker's advisory lock (W2) and
// re-runs the U24 fit (W3). Problems come back as needs_confirm with nothing written unless the desk confirms the
// override; the who-acted member (W6) is a label, never a right. Cal's mails go out after the commit
// (bookingMail.ts, through sendMailAfterCommit, which never throws). Prismock tests inject the lock; the lock, the
// idempotency key and the rollback are proven on Postgres (bookingWriter.integration-test.ts). The cancel and move
// writers (bookingChange.ts) reuse the worker rule, the sentinel and the mail helper. Server only.
// Flowko U28: no start before `now` on the business grid (R6, in_past, never overridable), needs_confirm tells
// whether Google could not be read (R7), and a WORKER may not name another member as the actor (R9).
// Flowko U30: after the commit (and the mails) the writers bring the worker's Google calendar in line with the
// booking (googleStepSync.ts, through syncGoogleAfterCommit, which never throws).
// Flowko U32b: a booking copied from the notebook (`copied`) sends no mail, still reaches Google, and says so in its
// CREATED action; a customer may have a name only (customer.ts, `noContact`).
import getICalUID from "@calcom/emails/lib/getICalUID";
import { getEventName } from "@calcom/features/eventtypes/lib/eventNaming";
import { getTranslation } from "@calcom/i18n/server";
import { todayIn } from "@calcom/lib/flowkoBusiness/roster";
import {
  dayBounds,
  explainFit,
  type FitProblem,
  type Interval,
  type PlacedStep,
  placeSteps,
  type ServiceStep,
  totalMinutes,
} from "@calcom/lib/flowkoSalon";
import logger from "@calcom/lib/logger";
import { Prisma } from "@calcom/prisma/client";
import {
  BookingStatus,
  FlowkoBookingActionKind,
  FlowkoBusinessRole, // Flowko U28: R9
  FlowkoMemberStatus,
} from "@calcom/prisma/enums";
import short from "short-uuid";
import { type BusinessAccess, mayBookFor, requireBusinessAccess } from "./access";
import {
  combinedSteps,
  googleBusyFor,
  loadServicesForWorker,
  loadWorkerBookings,
  roundDownToGrid,
  type ServiceForBooking,
} from "./bookingDay";
import { type Customer, type CustomerInput, parseCustomer } from "./customer";
import { type FlowkoDb, withFlowkoTx } from "./db";
import { FlowkoBusinessError } from "./errors";
import { ensureWorkerMirror } from "./mirror";
import { loadBusinessDay } from "./roster";
// Flowko U29b: the advisory lock lives in workerLock.ts (the roster savers take it too); re-exported unchanged.
import { lockWorkerAdvisory } from "./workerLock";

export { lockWorkerAdvisory };

type Tx = Prisma.TransactionClient;

const log = logger.getSubLogger({ prefix: ["flowko-business-booking-writer"] });

const MINUTE_MS = 60_000;
/** W1: the customer's attendee locale (Slovene business). */
const ATTENDEE_LOCALE = "sl";
/** M3: the language of the stored title when the worker has none. */
const DEFAULT_TITLE_LOCALE = "sl";
/** The unique index Cal's idempotency extension fills on ACCEPTED bookings (D1). */
const IDEMPOTENCY_INDEX = "Booking_idempotencyKey_key";
const IDEMPOTENCY_COLUMN = "idempotencyKey";
/** Flowko U29b: the foreign key from a booking's step copy to the service (ON DELETE SET NULL). */
const STEP_SERVICE_FK = "FlowkoBookingStep_serviceId_fkey";

export type ActorRef = { actorMemberId?: number | null };
export type CreateBookingInput = ActorRef & {
  workerMemberId: number;
  serviceIds: number[];
  start: Date;
  customer: CustomerInput;
  confirmOverride: boolean;
  /** Flowko U32b: copied from the paper notebook, so nobody is mailed about it now; later changes mail as usual. */
  copied?: boolean;
};
/** U24 FitProblem; intervals in epoch ms. */
export type FitProblemOut = FitProblem;
/**
 * Flowko U28 (R7): `googleUnavailable` = the worker's Google calendar could not be read, so the whole day counted
 * as external busy time; the desk then says so instead of naming an overlap.
 */
export type NeedsConfirmResult = {
  status: "needs_confirm";
  problems: FitProblemOut[];
  googleUnavailable: boolean;
};
export type WriteResult<S extends string> =
  | { status: S; bookingId: number; uid: string }
  | NeedsConfirmResult;
export type WriterDeps = {
  lockWorker?: (tx: Prisma.TransactionClient, userId: number) => Promise<void>;
  googleBusy?: typeof googleBusyFor;
  sendMails?: boolean;
  /** Flowko U30: runs after the commit and the mails; default syncGoogleAfterCommit with the writer's own db. */
  // Flowko U32d: `previousUid` only when the booking has just got a new uid.
  syncGoogle?: (bookingId: number, previousUid?: string) => Promise<unknown>;
};

/** D1: true for a unique violation of Booking.idempotencyKey, in the classic and in the driver-adapter form. */
export function isIdempotencyKeyConflict(error: unknown): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") return false;
  const meta = (error.meta ?? {}) as {
    target?: unknown;
    driverAdapterError?: { cause?: { constraint?: { fields?: unknown; index?: unknown } } };
  };
  const names = (value: unknown): string[] =>
    (Array.isArray(value) ? value : [value])
      .filter((v): v is string => typeof v === "string")
      .map((v) => v.replace(/"/g, ""));
  const constraint = meta.driverAdapterError?.cause?.constraint;
  const named = [...names(meta.target), ...names(constraint?.fields), ...names(constraint?.index)];
  return named.some((name) => name === IDEMPOTENCY_COLUMN || name === IDEMPOTENCY_INDEX);
}

/**
 * Flowko U29b (D1 e): true for a foreign-key violation (P2003) of FlowkoBookingStep.serviceId: the service was
 * removed between the desk's read and the step insert. The constraint name is looked for in the whole meta, as
 * services.ts isNameClash does, so the classic (field_name) and the driver-adapter (cause.constraint) forms both
 * match; any other P2003 is not this race. Used by the create and the move writer.
 */
export function isServiceForeignKeyRace(error: unknown): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2003") return false;
  return JSON.stringify(error.meta ?? {}).includes(STEP_SERVICE_FK);
}

/**
 * Flowko U29e: E7 — "cancel_notice" = the business's own notice after a customer cancel. Flowko U41: "online" = the mails
 * of a visit booked on the page.
 */
export type BusinessMailKind = "created" | "moved" | "cancelled" | "cancel_notice" | "online";

/**
 * Cal's mails of a committed business booking. Loading the mail module and sending both sit inside one
 * try/catch: a failure is logged (kind, booking id, error class) and never rejects the writer's call, whose
 * booking is already committed.
 */
export function sendMailAfterCommit(kind: BusinessMailKind, bookingId: number): Promise<void> {
  return mailAfterCommit(kind, bookingId, (mail) => {
    const senders: Record<BusinessMailKind, (id: number) => Promise<void>> = {
      created: mail.sendBusinessBookingCreated,
      moved: mail.sendBusinessBookingMoved,
      cancelled: mail.sendBusinessBookingCancelled,
      cancel_notice: mail.sendBusinessCancelNotice, // Flowko U29e: E7
      online: mail.sendOnlineVisitMails, // Flowko U41
    };
    return senders[kind](bookingId);
  });
}

/** Flowko U42: the same for a move by the customer, whose mails name the times of this one move. */
export const sendMoveMailsAfterCommit = (bookingId: number, move: { from: Date; to: Date }): Promise<void> =>
  mailAfterCommit("moved", bookingId, (mail) => mail.sendCustomerMoveMails(bookingId, move));

async function mailAfterCommit(
  kind: BusinessMailKind,
  bookingId: number,
  send: (mail: typeof import("./bookingMail")) => Promise<void>
): Promise<void> {
  try {
    await send(await import("./bookingMail"));
  } catch (error) {
    log.error("business booking mail not sent", {
      kind,
      bookingId,
      errorClass: error instanceof Error ? error.name : typeof error,
    });
  }
}

/**
 * Flowko U30: brings the worker's Google calendar in line with a committed business booking (googleStepSync.ts).
 * Uses the writer's own `db`, never the global client. Loading the module and syncing sit inside one try/catch: a
 * failure is logged (booking id, error class) and never rejects the writer's call, whose booking is committed.
 * Flowko U32d: with a `previousUid` the events written under it are removed first.
 */
export async function syncGoogleAfterCommit(
  db: FlowkoDb,
  bookingId: number,
  previousUid?: string
): Promise<void> {
  try {
    const sync = await import("./googleStepSync");
    const now = new Date();
    if (previousUid !== undefined) await sync.removeStepEventsOfUid(db, bookingId, previousUid, now);
    await sync.syncBookingStepEvents(db, bookingId, now);
  } catch (error) {
    log.error("google step events not synced", {
      bookingId,
      errorClass: error instanceof Error ? error.name : typeof error,
    });
  }
}

// Flowko U30: how long a writer waits for the Google sync (the sync itself carries on after this).
const GOOGLE_SYNC_WAIT_MS = 10_000;

/**
 * Flowko U30: the writers' one call after the mails: the injected `syncGoogle`, else the default; never rejects.
 * The writer waits at most 10 s for it: when it is slower the writer answers and logs "google step events sync
 * slow" (booking id only); the sync is not cancelled and finishes on its own.
 */
export async function runGoogleSync(
  db: FlowkoDb,
  deps: Pick<WriterDeps, "syncGoogle">,
  bookingId: number,
  previousUid?: string // Flowko U32d
): Promise<void> {
  const args: [number, string?] = previousUid === undefined ? [bookingId] : [bookingId, previousUid];
  const sync =
    deps.syncGoogle === undefined
      ? syncGoogleAfterCommit(db, ...args)
      : (async () => {
          try {
            await deps.syncGoogle?.(...args);
          } catch (error) {
            log.error("google step events not synced", {
              bookingId,
              errorClass: error instanceof Error ? error.name : typeof error,
            });
          }
        })();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const slow = new Promise<"slow">((resolve) => {
    timer = setTimeout(() => resolve("slow"), GOOGLE_SYNC_WAIT_MS);
  });
  try {
    if ((await Promise.race([sync.then(() => "done" as const), slow])) === "slow") {
      log.error("google step events sync slow", { bookingId });
    }
  } finally {
    clearTimeout(timer);
  }
}

/**
 * W6: who acted. `actorMemberId` = any ACTIVE member of the actor's business (staff without login and desk-only
 * workers included); missing = the actor's own member. Unknown, foreign or LOCKED ids are forbidden. A label for
 * the action log, never a right. Flowko U28 (R9): a WORKER acts only as herself; naming another member is
 * forbidden (OWNER and STAFF, the shared desk, may name any ACTIVE member).
 * Flowko U29a (S7): naming another member counts only when the business has the shared device switch on; off,
 * an OWNER/STAFF session is recorded as itself whatever id it names (a stale desk choice never fails a
 * write). The switch is read only when another member is named, so the common path costs no extra query.
 */
export async function resolveActor(
  tx: FlowkoDb,
  access: BusinessAccess,
  actorMemberId?: number | null
): Promise<{ memberId: number; name: string }> {
  let id = actorMemberId ?? access.memberId;
  if (!Number.isInteger(id)) throw new FlowkoBusinessError("forbidden");
  // Flowko U28: R9, the history must not misstate who acted.
  if (access.role === FlowkoBusinessRole.WORKER && id !== access.memberId) {
    throw new FlowkoBusinessError("forbidden");
  }
  // Flowko U29a: S7, the shared device switch (null/missing = off).
  if (id !== access.memberId) {
    const business = await tx.flowkoBusiness.findUnique({
      where: { id: access.businessId },
      select: { sharedDevice: true },
    });
    if (business?.sharedDevice !== true) id = access.memberId;
  }
  const member = await tx.flowkoBusinessMember.findUnique({
    where: { id },
    select: { id: true, businessId: true, status: true, displayName: true },
  });
  if (!member || member.businessId !== access.businessId || member.status !== FlowkoMemberStatus.ACTIVE) {
    throw new FlowkoBusinessError("forbidden");
  }
  return { memberId: member.id, name: member.displayName };
}

export type BookableWorker = {
  memberId: number;
  userId: number;
  email: string;
  name: string;
  locale: string | null;
};

/**
 * Ruling 1: the target worker loaded from the database (missing = another business's = forbidden), then the
 * actor's role rule ignoring the worker's status (OWNER/STAFF any column member, WORKER only self; else
 * forbidden), then a LOCKED worker = worker_locked.
 */
export async function loadBookableWorker(
  db: FlowkoDb,
  access: BusinessAccess,
  memberId: number
): Promise<BookableWorker> {
  if (!Number.isInteger(memberId)) throw new FlowkoBusinessError("forbidden");
  const member = await db.flowkoBusinessMember.findUnique({
    where: { id: memberId },
    select: { ...bookableWorkerSelect, businessId: true, role: true, status: true },
  });
  if (!member || member.businessId !== access.businessId) throw new FlowkoBusinessError("forbidden");
  const ref = { memberId: member.id, businessId: member.businessId, role: member.role };
  if (!mayBookFor(access, { ...ref, status: FlowkoMemberStatus.ACTIVE })) {
    throw new FlowkoBusinessError("forbidden");
  }
  if (member.status !== FlowkoMemberStatus.ACTIVE) throw new FlowkoBusinessError("worker_locked");
  return bookableWorker(member);
}

/** Flowko U41: what `bookableWorker` is built from; read by the desk's writer above and by the online save. */
export const bookableWorkerSelect = {
  id: true,
  displayName: true,
  userId: true,
  user: { select: { email: true, name: true, locale: true } },
} satisfies Prisma.FlowkoBusinessMemberSelect;

export function bookableWorker(
  member: Prisma.FlowkoBusinessMemberGetPayload<{ select: typeof bookableWorkerSelect }>
): BookableWorker {
  // A column member always has a user (U25 CHECK).
  if (member.userId === null || !member.user) throw new Error("Flowko U27: column member without user");
  return {
    memberId: member.id,
    userId: member.userId,
    email: member.user.email,
    name: member.user.name?.trim() || member.displayName,
    locale: member.user.locale,
  };
}

/** M3: Cal's default title in the worker's language: „Barvanje + Moško striženje (Ana, Marija Novak)“ (Flowko U37). */
// Flowko U32d: exported with only the fields it reads; a corrected name rebuilds the title (bookingCorrect.ts).
export async function bookingTitle(
  worker: Pick<BookableWorker, "name" | "locale">,
  services: Pick<ServiceForBooking, "name">[],
  customer: Pick<Customer, "name">,
  minutes: number
) {
  return getEventName({
    eventType: services.map((s) => s.name).join(" + "),
    host: worker.name,
    attendeeName: customer.name,
    eventDuration: minutes,
    t: await getTranslation(worker.locale ?? DEFAULT_TITLE_LOCALE, "common"),
  });
}

/** Flowko U32d: the customer as the booking's answers; shared by the create and the correction. */
export function customerResponses(customer: Customer) {
  return {
    name: customer.name,
    ...(customer.email !== null && { email: customer.email }),
    ...(customer.phone !== null && { attendeePhoneNumber: customer.phone }),
    // Flowko U32b: mail building (the worker's later mails, the reminder) refuses answers without any contact.
    ...(customer.email === null && customer.phone === null && { email: customer.attendeeEmail }),
  };
}

/** Each problem kind once, in the engine's order. */
export function problemKinds(problems: FitProblem[]): string[] {
  return Array.from(new Set(problems.map((p) => p.kind)));
}

/** Thrown inside the transaction so a refused fit rolls back the lock-time writes (the lazy mirror). */
export class NeedsConfirm extends Error {
  // Flowko U28: googleUnavailable (R7) travels with the problems out of the transaction.
  constructor(
    readonly problems: FitProblem[],
    readonly googleUnavailable: boolean
  ) {
    super("needs_confirm");
    this.name = "NeedsConfirm";
  }
}

/** Flowko U28: the needs_confirm answer of create and move. */
export function needsConfirmResult(error: NeedsConfirm): NeedsConfirmResult {
  return { status: "needs_confirm", problems: error.problems, googleUnavailable: error.googleUnavailable };
}

/**
 * Flowko U28 (R6): a start before `now` rounded down to the business grid (anchored at the visit day's start, as
 * the fit rounds it) is in the past. The current slot stays bookable (walk-ins).
 */
export function startsInPast(start: number, now: Date, day: Interval, slotStepMinutes: number): boolean {
  return start < roundDownToGrid(now, day, slotStepMinutes);
}

/**
 * The business-local day of a visit of `minutes` starting at `start`, and the worker's Google busy time of that
 * day (fetched here, outside any transaction). An invalid start, or a visit ending after the local day ends
 * (crossing midnight), is bad_booking; Flowko U28: a start in the past (startsInPast) is in_past, before Google
 * is asked and before any fit, so no override reaches it. `googleUnavailable` (R7) passes Google's flag on.
 * Shared by create and move.
 */
export async function placeVisitDay(
  timeZone: string,
  start: Date,
  minutes: number,
  workerUserId: number,
  grid: { now: Date; slotStepMinutes: number }, // Flowko U28: R6
  googleBusy?: WriterDeps["googleBusy"]
): Promise<{
  start: number;
  end: number;
  date: string;
  day: Interval;
  googleBusy: Interval[];
  googleUnavailable: boolean;
}> {
  const startMs = start instanceof Date ? start.getTime() : Number.NaN;
  if (!Number.isFinite(startMs)) throw new FlowkoBusinessError("bad_booking");
  const end = startMs + minutes * MINUTE_MS;
  const date = todayIn(timeZone, new Date(startMs));
  const day = dayBounds(date, timeZone);
  if (end > day.end) throw new FlowkoBusinessError("bad_booking");
  if (startsInPast(startMs, grid.now, day, grid.slotStepMinutes)) throw new FlowkoBusinessError("in_past");
  const google = await (googleBusy ?? googleBusyFor)(workerUserId, day);
  return { start: startMs, end, date, day, googleBusy: google.busy, googleUnavailable: google.unavailable };
}

export type FitUnderLockInput = {
  businessId: number;
  date: string;
  memberId: number;
  userId: number;
  steps: ServiceStep[];
  start: number;
  googleBusy: Interval[];
  /** Flowko U28: R7, reported with the problems. */
  googleUnavailable: boolean;
  now: Date;
  /** A move leaves the booking itself out. */
  exceptBookingId?: number;
  confirmOverride: boolean;
};

/**
 * W3: the U24 fit, run inside the transaction after the worker's lock, on the worker's current bookings of the
 * day (notice 0, `now` on the business grid). A worker no longer in the day's columns (locked meanwhile) is
 * worker_locked; problems without `confirmOverride` throw NeedsConfirm (the caller's transaction rolls back).
 * Returns the problems the desk confirmed (empty when it fits). Shared by create and move.
 */
export async function fitUnderLock(tx: Tx, input: FitUnderLockInput): Promise<FitProblem[]> {
  const loaded = await loadBusinessDay(tx, input.businessId, input.date);
  const column = loaded.workers.find((w) => w.memberId === input.memberId);
  if (!column) throw new FlowkoBusinessError("worker_locked");
  const bookings = await loadWorkerBookings(tx, input.userId, loaded.rules.day, input.exceptBookingId);
  const problems = explainFit(
    { shifts: column.shifts, timeOff: column.timeOff, bookings, externalBusy: input.googleBusy },
    input.steps,
    input.start,
    {
      opening: loaded.rules.opening,
      slotStepMinutes: loaded.rules.slotStepMinutes,
      minimumNoticeMinutes: 0,
      now: roundDownToGrid(input.now, loaded.rules.day, loaded.rules.slotStepMinutes),
      day: loaded.rules.day,
    }
  );
  if (problems.length > 0 && !input.confirmOverride)
    throw new NeedsConfirm(problems, input.googleUnavailable);
  return problems;
}

/** Flowko U41: a visit whose time is settled, as `insertVisit` writes it. */
export type VisitToWrite = {
  worker: BookableWorker;
  customer: Customer;
  services: ServiceForBooking[];
  start: number;
  end: number;
  timeZone: string;
  location: string | null;
  title: string;
};
/** Flowko U41: who made it, for the CREATED action; a customer has no member. */
export type VisitMadeBy = {
  actorMemberId: number | null;
  actorName: string;
  userId: number | null;
  details: Prisma.InputJsonObject;
};
type Visit = VisitToWrite & {
  actor: { memberId: number; name: string };
  date: string;
  googleBusy: Interval[];
  googleUnavailable: boolean; // Flowko U28: R7
};

function stepRows(bookingId: number, placed: PlacedStep[], services: ServiceForBooking[]) {
  const byRef = new Map(services.map((s) => [String(s.id), s]));
  return placed.map((p) => {
    const service = p.serviceRef === undefined ? undefined : byRef.get(p.serviceRef);
    if (!service) throw new Error("Flowko U27: step without its service");
    return {
      bookingId,
      index: p.index,
      kind: p.kind,
      startTime: new Date(p.start),
      endTime: new Date(p.end),
      serviceId: service.id,
      serviceName: service.name,
    };
  });
}

async function writeInTx(
  tx: Tx,
  businessId: number,
  actorUserId: number,
  visit: Visit,
  input: CreateBookingInput,
  now: Date,
  lockWorker: NonNullable<WriterDeps["lockWorker"]>
): Promise<{ bookingId: number; uid: string }> {
  const { worker } = visit;
  await lockWorker(tx, worker.userId);
  const mirror = await ensureWorkerMirror(tx, worker.memberId);

  const problems = await fitUnderLock(tx, {
    businessId,
    date: visit.date,
    memberId: worker.memberId,
    userId: worker.userId,
    steps: combinedSteps(visit.services),
    start: visit.start,
    googleBusy: visit.googleBusy,
    googleUnavailable: visit.googleUnavailable,
    now,
    confirmOverride: input.confirmOverride,
  });

  const overrides = problemKinds(problems);
  return insertVisit(tx, businessId, mirror.eventTypeId, visit, {
    actorMemberId: visit.actor.memberId,
    actorName: visit.actor.name,
    userId: actorUserId,
    // Flowko U32b: `copied` in the details, no new action kind.
    details: {
      ...(input.copied === true && { copied: true }),
      ...(overrides.length > 0 && { overrides }),
    },
  });
}

/**
 * Flowko U41: the one way a visit is written, for staff and for a customer: the booking on the worker's mirror, its
 * step copy and the CREATED action. The caller holds the worker's lock and has checked the time under it.
 */
export async function insertVisit(
  tx: Tx,
  businessId: number,
  eventTypeId: number,
  visit: VisitToWrite,
  madeBy: VisitMadeBy
): Promise<{ bookingId: number; uid: string }> {
  // W1: Cal's booking, written directly (the U23 fields).
  const uid = short().generate();
  const { customer, worker } = visit;
  const booking = await tx.booking.create({
    data: {
      uid,
      iCalUID: getICalUID({ uid }),
      iCalSequence: 0,
      title: visit.title,
      startTime: new Date(visit.start),
      endTime: new Date(visit.end),
      status: BookingStatus.ACCEPTED,
      userPrimaryEmail: worker.email,
      responses: customerResponses(customer),
      location: visit.location,
      metadata: {},
      oneTimePassword: null,
      eventType: { connect: { id: eventTypeId } },
      // Never an unchecked userId: the idempotency extension reads only user.connect.id.
      user: { connect: { id: worker.userId } },
      attendees: {
        create: {
          name: customer.name,
          email: customer.attendeeEmail,
          timeZone: visit.timeZone,
          locale: ATTENDEE_LOCALE,
          phoneNumber: customer.phone,
        },
      },
    },
    select: { id: true, uid: true },
  });

  await tx.flowkoBookingStep.createMany({
    data: stepRows(booking.id, placeSteps(visit.start, combinedSteps(visit.services)), visit.services),
  });
  const { details, ...actor } = madeBy;
  await tx.flowkoBookingAction.create({
    data: {
      bookingId: booking.id,
      businessId,
      action: FlowkoBookingActionKind.CREATED,
      ...actor,
      ...(Object.keys(details).length > 0 && { details }),
    },
  });
  return { bookingId: booking.id, uid: booking.uid };
}

/**
 * Creates a business booking. Order: access → target worker (Ruling 1) → actor (W6) → customer (W4) → services
 * (W5) → the business-local day (a visit crossing midnight is bad_booking; Flowko U28: a start before `now` on
 * the grid is in_past) → Google busy, outside the transaction → transaction: worker lock → mirror → fit →
 * needs_confirm (nothing written) or the writes. A unique violation of the idempotency key (same worker, same
 * start and end) is duplicate_time. Mails after the commit unless `deps.sendMails === false` or (Flowko U32b) the
 * booking is `copied`.
 */
export async function createBusinessBooking(
  db: FlowkoDb,
  actorUserId: number,
  input: CreateBookingInput,
  now: Date,
  deps: WriterDeps = {}
): Promise<WriteResult<"created">> {
  const access = await requireBusinessAccess(db, actorUserId);
  const worker = await loadBookableWorker(db, access, input.workerMemberId);
  const actor = await resolveActor(db, access, input.actorMemberId);
  const customer = parseCustomer(input.customer);
  const services = await loadServicesForWorker(db, access.businessId, worker.memberId, input.serviceIds);

  const business = await db.flowkoBusiness.findUnique({
    where: { id: access.businessId },
    select: { timeZone: true, address: true, slotGridMinutes: true },
  });
  if (!business) throw new FlowkoBusinessError("forbidden");
  const minutes = totalMinutes(combinedSteps(services));
  const placed = await placeVisitDay(
    business.timeZone,
    input.start,
    minutes,
    worker.userId,
    { now, slotStepMinutes: business.slotGridMinutes },
    deps.googleBusy
  );
  const visit: Visit = {
    worker,
    actor,
    customer,
    services,
    start: placed.start,
    end: placed.end,
    date: placed.date,
    timeZone: business.timeZone,
    location: business.address ?? null,
    title: await bookingTitle(worker, services, customer, minutes),
    googleBusy: placed.googleBusy,
    googleUnavailable: placed.googleUnavailable,
  };

  let written: { bookingId: number; uid: string };
  try {
    written = await withFlowkoTx(db, (tx) =>
      writeInTx(tx, access.businessId, actorUserId, visit, input, now, deps.lockWorker ?? lockWorkerAdvisory)
    );
  } catch (error) {
    if (error instanceof NeedsConfirm) return needsConfirmResult(error);
    // Caught here, outside the transaction: on Postgres the failed insert has aborted it.
    if (isIdempotencyKeyConflict(error)) throw new FlowkoBusinessError("duplicate_time");
    // Flowko U29b: a service removed between the read above and the step insert (D1 e); the desk refetches.
    if (isServiceForeignKeyRace(error)) throw new FlowkoBusinessError("service_not_assigned");
    throw error;
  }

  // Flowko U32b: a copied booking is quiet.
  if (deps.sendMails !== false && input.copied !== true) {
    await sendMailAfterCommit("created", written.bookingId);
  }
  await runGoogleSync(db, deps, written.bookingId); // Flowko U30
  return { status: "created", ...written };
}
