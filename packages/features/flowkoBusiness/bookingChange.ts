// Flowko U27: cancel and move of a business booking (W7–W9). Staff cancel (W7) and the customer's „Odpovej“ link
// (W8) set the booking CANCELLED in place, keep its step copy (history; every Flowko reader filters status) and log
// a CANCELLED action; the idempotency extension clears the key, so the time can be booked again. A move (W9) keeps
// the worker, the services and the uid: it re-places the booking's own step copy at the new start under the
// worker's advisory lock, re-runs the U24 fit with the booking left out, and rewrites the times, the key, the step
// rows and the U22 reminder claims in place. Cal's handleCancelBooking is not used (it refuses a Cal-locked
// organizer and disableCancelling); nothing here loads a user with a top-level user query (the excludeLockedUsers
// extension would hide a locked worker). Mails go out after the commit and never undo a write. Server only.
// Flowko U28: a move never targets a start in the past (in_past) nor moves a booking that has ended
// (booking_not_active); its needs_confirm carries googleUnavailable (R7).
// Flowko U29e: E6, R9/R10 — the customer's cancel marks its CANCELLED action `details: { by: "customer" }`; a staff
// cancel from „Prestavi k drugemu delavcu“ carries `handoverToMemberId` (OWNER/STAFF only, an ACTIVE OWNER/WORKER of
// the business other than the booking's worker), stored as `details: { handoverToMemberId }`, so the desk day hides it.
// Flowko U29e: E7 — after the customer's cancel, the business notice follows Cal's cancelled mails, only through
// sendMailAfterCommit("cancel_notice") (its dynamic import and try/catch: nothing reaches /api/cancel's answer).
// Flowko U30: create, cancel, customer cancel and move end with runGoogleSync (the worker's Google step events);
// a move's fit leaves the booking's own busy steps out of Google busy (they are its own events).
// Flowko U42: `writeMove` writes every move; a customer's one is checked in moveByCustomer.ts.
import { isLateCancel } from "@calcom/lib/flowkoBusiness/onlineCancel"; // Flowko U41
import { type Interval, placeSteps, totalMinutes } from "@calcom/lib/flowkoSalon";
import { IdempotencyKeyService } from "@calcom/lib/idempotencyKey/idempotencyKeyService";
import type { Prisma } from "@calcom/prisma/client";
import {
  BookingStatus,
  FlowkoBookingActionKind,
  FlowkoBusinessRole, // Flowko U29e: R10
  FlowkoMemberStatus, // Flowko U29e: R10
} from "@calcom/prisma/enums";
import { type BusinessAccess, getBusinessAccess, requireBookingAccess } from "./access";
import {
  type ActorRef,
  fitUnderLock,
  isIdempotencyKeyConflict,
  isServiceForeignKeyRace, // Flowko U29b
  loadBookableWorker,
  lockWorkerAdvisory,
  NeedsConfirm,
  needsConfirmResult,
  placeVisitDay,
  problemKinds,
  resolveActor,
  runGoogleSync, // Flowko U30
  sendMailAfterCommit,
  type VisitMadeBy, // Flowko U42
  type WriteResult,
  type WriterDeps,
} from "./bookingWriter";
import { readMovable, stepsFromCopy, withoutOwnGoogle } from "./bookingDay"; // Flowko U32a
import { type FlowkoDb, withFlowkoTx } from "./db";
import { FlowkoBusinessError } from "./errors";
import { type BusinessBookingRef, businessBookingById, businessBookingByUid } from "./mirror";
import { keptGoogleBusyFor } from "./onlineGoogle"; // Flowko U41

type Tx = Prisma.TransactionClient;

const MINUTE_MS = 60_000;
/** W7: the cancellation reason's maximum length. */
const MAX_REASON_LENGTH = 500;
/** W7/W8: the states a cancel may end (the ones that hold the worker's time). */
const CANCELLABLE_STATUSES = [BookingStatus.ACCEPTED, BookingStatus.PENDING, BookingStatus.AWAITING_HOST];
const MAX_INT4 = 2_147_483_647; // Flowko U29e: R10

export type CancelBookingInput = ActorRef & {
  bookingId: number;
  reason?: string | null;
  /** Flowko U29e: R10 — the re-enter's new worker; null/undefined = an ordinary cancel. */
  handoverToMemberId?: number | null;
};
export type CustomerCancelInput = { uid: string; reason?: string | null; sessionUserId: number | null };
export type CustomerCancelDeps = Pick<WriterDeps, "sendMails" | "syncGoogle"> & {
  /** Flowko U41: takes the mails and Google of the customer's cancel, so that her answer does not wait for them. */
  later?: (task: () => Promise<void>) => void;
};
export type MoveBookingInput = ActorRef & { bookingId: number; start: Date; confirmOverride: boolean };

/** Optional, trimmed, empty = none; longer than 500 characters is bad_booking. */
function cancellationReason(reason: string | null | undefined): string | null {
  if (reason === null || reason === undefined) return null;
  if (typeof reason !== "string") throw new FlowkoBusinessError("bad_booking");
  const trimmed = reason.trim();
  if (trimmed.length > MAX_REASON_LENGTH) throw new FlowkoBusinessError("bad_booking");
  return trimmed === "" ? null : trimmed;
}

/** M6: the business booking with this id, else not_business_booking. */
async function requireBusinessBooking(db: FlowkoDb, bookingId: number): Promise<BusinessBookingRef> {
  const ref = await businessBookingById(db, bookingId);
  if (!ref) throw new FlowkoBusinessError("not_business_booking");
  return ref;
}

type CancelActor = { actorMemberId: number | null; actorName: string; userId: number | null };
/** Flowko U29e: E6 — what the CANCELLED action's details record (none for an ordinary staff cancel). */
// Flowko U29i: P1 — a staff cancel's typed text rides in `details.reason` (never on the booking).
// Flowko U41: `late` = the customer cancelled after the owner's deadline, as it was at that moment.
type CancelDetails = { by: "customer"; late?: true } | { handoverToMemberId?: number; reason?: string };

/**
 * Flowko U29e: R10 — the hand-over marker is accepted only from an OWNER or STAFF session (the desk's mayReenter
 * rule) and only for an ACTIVE OWNER/WORKER member of the booking's business other than the booking's own worker;
 * anything else is forbidden before any write. No marker → null.
 */
async function handoverDetails(
  db: FlowkoDb,
  access: BusinessAccess,
  ref: BusinessBookingRef,
  handoverToMemberId: number | null | undefined
): Promise<{ handoverToMemberId: number } | null> {
  if (handoverToMemberId === undefined || handoverToMemberId === null) return null;
  if (access.role !== FlowkoBusinessRole.OWNER && access.role !== FlowkoBusinessRole.STAFF) {
    throw new FlowkoBusinessError("forbidden");
  }
  const id = handoverToMemberId;
  if (!Number.isInteger(id) || id <= 0 || id > MAX_INT4 || id === ref.memberId) {
    throw new FlowkoBusinessError("forbidden");
  }
  const target = await db.flowkoBusinessMember.findUnique({
    where: { id },
    select: { businessId: true, role: true, status: true },
  });
  if (
    !target ||
    target.businessId !== ref.businessId ||
    target.status !== FlowkoMemberStatus.ACTIVE ||
    (target.role !== FlowkoBusinessRole.OWNER && target.role !== FlowkoBusinessRole.WORKER)
  ) {
    throw new FlowkoBusinessError("forbidden");
  }
  return { handoverToMemberId: id };
}

/**
 * The guarded cancel: one conditional update (status still cancellable and `timeGuard` still true), so two
 * cancels at once end in one CANCELLED action and the other in booking_not_active. Step rows stay.
 */
async function cancelInTx(
  tx: Tx,
  ref: BusinessBookingRef,
  timeGuard: Prisma.BookingWhereInput,
  storedReason: string | null // Flowko U29i: P1 — only the customer branch passes text here; staff pass null
): Promise<void> {
  const { count } = await tx.booking.updateMany({
    where: { id: ref.bookingId, status: { in: CANCELLABLE_STATUSES }, ...timeGuard },
    // The idempotency extension sets idempotencyKey null for a CANCELLED write.
    data: {
      status: BookingStatus.CANCELLED,
      cancellationReason: storedReason,
      cancelledBy: null,
      iCalSequence: { increment: 1 },
    },
  });
  if (count !== 1) throw new FlowkoBusinessError("booking_not_active");
}

/** The CANCELLED action of a cancel that has just been written (cancelInTx). */
async function logCancel(
  tx: Tx,
  ref: BusinessBookingRef,
  actor: CancelActor,
  details: CancelDetails | null = null // Flowko U29e: E6
): Promise<void> {
  await tx.flowkoBookingAction.create({
    data: {
      bookingId: ref.bookingId,
      businessId: ref.businessId,
      action: FlowkoBookingActionKind.CANCELLED,
      actorMemberId: actor.actorMemberId,
      actorName: actor.actorName,
      userId: actor.userId,
      ...(details !== null && { details }), // Flowko U29e: E6 (no key at all for an ordinary staff cancel)
    },
  });
}

/**
 * Flowko U41: does this customer cancel after the owner's deadline? It counts only while the booking page is on. Read
 * after cancelInTx has the row, so a move at the same moment cannot change the start any more.
 */
async function isLateNow(tx: Tx, ref: BusinessBookingRef, now: Date): Promise<boolean> {
  const { onlinePageOn, selfCancelHours } = await tx.flowkoBusiness.findUniqueOrThrow({
    where: { id: ref.businessId },
    select: { onlinePageOn: true, selfCancelHours: true },
  });
  if (!onlinePageOn) return false;
  const { startTime } = await tx.booking.findUniqueOrThrow({
    where: { id: ref.bookingId },
    select: { startTime: true },
  });
  return isLateCancel(startTime.getTime(), now.getTime(), selfCancelHours);
}

/**
 * W7: staff cancel. Rights = act on the booking (U25; a missing id answers like a foreign one: forbidden); only a
 * business booking (else not_business_booking) that is ACCEPTED, PENDING or AWAITING_HOST and has not ended (else
 * booking_not_active). Works for a booking of a locked worker. Mails after the commit unless `sendMails` false.
 * Flowko U29e: R10 — an optional `handoverToMemberId` (checked by handoverDetails) marks a „Prestavi k drugemu
 * delavcu“ cancel.
 */
export async function cancelBusinessBooking(
  db: FlowkoDb,
  actorUserId: number,
  input: CancelBookingInput,
  now: Date,
  deps: Pick<WriterDeps, "sendMails" | "syncGoogle"> = {} // Flowko U30: syncGoogle
): Promise<{ status: "cancelled" }> {
  if (!Number.isInteger(input.bookingId)) throw new FlowkoBusinessError("forbidden");
  const { access } = await requireBookingAccess(db, actorUserId, input.bookingId, "act");
  const ref = await requireBusinessBooking(db, input.bookingId);
  if (ref.businessId !== access.businessId) throw new FlowkoBusinessError("forbidden");
  const actor = await resolveActor(db, access, input.actorMemberId);
  const handover = await handoverDetails(db, access, ref, input.handoverToMemberId); // Flowko U29e: R10
  const reason = cancellationReason(input.reason);
  // Flowko U29i: P1 — the desk's text stays on the desk record (merged with a hand-over marker); an ordinary staff
  // cancel without a reason still writes no details key.
  const staffDetails: CancelDetails | null =
    reason === null && handover === null ? null : { ...(handover ?? {}), ...(reason !== null && { reason }) };

  await withFlowkoTx(db, async (tx) => {
    await cancelInTx(tx, ref, { endTime: { gt: now } }, null);
    const by: CancelActor = { actorMemberId: actor.memberId, actorName: actor.name, userId: actorUserId };
    await logCancel(tx, ref, by, staffDetails);
  });
  if (deps.sendMails !== false) await sendMailAfterCommit("cancelled", ref.bookingId);
  await runGoogleSync(db, deps, ref.bookingId); // Flowko U30
  return { status: "cancelled" };
}

/**
 * The customer's name as the action log's actor: the booking form's name, else the first attendee's.
 * Flowko U41: and the worker's user, whose Google answer the booking page forgets.
 */
export async function customerAndWorker(
  db: FlowkoDb,
  bookingId: number
): Promise<{ name: string; workerUserId: number | null }> {
  const booking = await db.booking.findUnique({
    where: { id: bookingId },
    select: {
      userId: true,
      responses: true,
      attendees: { select: { name: true }, orderBy: { id: "asc" }, take: 1 },
    },
  });
  const workerUserId = booking?.userId ?? null;
  const responses = booking?.responses;
  const name =
    typeof responses === "object" && responses !== null && !Array.isArray(responses)
      ? (responses as Record<string, unknown>).name
      : undefined;
  if (typeof name === "string" && name.trim() !== "") return { name: name.trim(), workerUserId };
  return { name: booking?.attendees[0]?.name ?? "", workerUserId };
}

/**
 * W8: the cancel link in the customer's mail. A signed-in user who may act on the booking → the staff cancel
 * (W7) with their own member as actor; a signed-in ACTIVE member of the booking's business without that right →
 * forbidden (a worker never cancels a colleague's booking through the link); anyone else is the customer: the
 * same writes with actor = the customer (no member, the form's name, the session user if any), allowed until the
 * start (D4), else booking_not_active. A uid that is no business booking → not_business_booking.
 */
export async function cancelBusinessBookingAsCustomer(
  db: FlowkoDb,
  input: CustomerCancelInput,
  now: Date,
  deps: CustomerCancelDeps = {} // Flowko U30: syncGoogle
): Promise<{ status: "cancelled" }> {
  const ref = typeof input.uid === "string" ? await businessBookingByUid(db, input.uid) : null;
  if (!ref) throw new FlowkoBusinessError("not_business_booking");

  const { sessionUserId } = input;
  if (sessionUserId !== null) {
    const access = await getBusinessAccess(db, sessionUserId);
    if (access && access.businessId === ref.businessId) {
      // The staff cancel checks act access first: forbidden for a member without it (no customer fallback).
      return cancelBusinessBooking(
        db,
        sessionUserId,
        { bookingId: ref.bookingId, reason: input.reason },
        now,
        deps
      );
    }
  }

  const reason = cancellationReason(input.reason);
  const { name: actorName, workerUserId } = await customerAndWorker(db, ref.bookingId);
  await withFlowkoTx(db, async (tx) => {
    // Flowko U32d: the link still has to name the booking at the write (a correction may just have renewed the uid).
    await cancelInTx(tx, ref, { startTime: { gt: now }, uid: ref.uid }, reason);
    const late = await isLateNow(tx, ref, now); // Flowko U41
    // Flowko U29e: E6, R9 (`by` survives a member SetNull)
    await logCancel(
      tx,
      ref,
      { actorMemberId: null, actorName, userId: sessionUserId },
      { by: "customer", ...(late && { late }) }
    );
  });
  // Nothing in here rejects: the visit is cancelled whatever the mails and Google do.
  const tellEverybody = async () => {
    if (deps.sendMails !== false) {
      await sendMailAfterCommit("cancelled", ref.bookingId);
      await sendMailAfterCommit("cancel_notice", ref.bookingId); // Flowko U29e: E7, R13 (after Cal's mails)
    }
    await runGoogleSync(db, deps, ref.bookingId); // Flowko U30
    // Flowko U41: the visit has left Google, so the booking page must not use the answer it kept.
    if (workerUserId !== null) keptGoogleBusyFor.forget(workerUserId);
  };
  if (deps.later) deps.later(tellEverybody);
  else await tellEverybody();
  return { status: "cancelled" };
}

type MoveTarget = {
  ref: BusinessBookingRef;
  workerUserId: number;
  start: number;
  date: string;
  dayEnd: number;
  googleBusy: Interval[];
  googleUnavailable: boolean; // Flowko U28: R7
  actor: { memberId: number; name: string };
};

/** Flowko U42: a move whose new start has been checked, as `writeMove` writes it. */
export type MoveToWrite = {
  ref: Pick<BusinessBookingRef, "bookingId" | "businessId">;
  workerUserId: number;
  /** The new start. */
  start: number;
  /** Where it stands now, read under the lock. */
  visit: Awaited<ReturnType<typeof readMovable>>;
  /** Who moves it; `details` stand beside from when to when. */
  movedBy: VisitMadeBy;
  /** What still has to hold at the write itself, beside ACCEPTED. */
  guard?: Prisma.BookingWhereInput;
  /** When it was moved; left out = now, by the database's clock. */
  movedAt?: Date;
};

/**
 * Flowko U42: the one way a visit is moved, for staff and for a customer: its times and key, its step copy, its reminder
 * and the RESCHEDULED action. The caller holds the worker's lock and has checked the new start under it.
 */
export async function writeMove(tx: Tx, move: MoveToWrite): Promise<void> {
  const { ref, workerUserId, visit, movedBy, movedAt } = move;
  const steps = stepsFromCopy(visit.rows);
  const startTime = new Date(move.start);
  const endTime = new Date(move.start + totalMinutes(steps) * MINUTE_MS);
  // Guarded on ACCEPTED: a cancel that won the race leaves nothing to move.
  const { count } = await tx.booking.updateMany({
    where: { ...move.guard, id: ref.bookingId, status: BookingStatus.ACCEPTED },
    data: {
      startTime,
      endTime,
      idempotencyKey: IdempotencyKeyService.generate({ startTime, endTime, userId: workerUserId }),
      iCalSequence: { increment: 1 },
    },
  });
  if (count !== 1) throw new FlowkoBusinessError("booking_not_active");

  const byIndex = new Map(visit.rows.map((row) => [String(row.index), row]));
  await tx.flowkoBookingStep.deleteMany({ where: { bookingId: ref.bookingId } });
  await tx.flowkoBookingStep.createMany({
    data: placeSteps(move.start, steps).map((placed) => {
      const row = placed.serviceRef === undefined ? undefined : byIndex.get(placed.serviceRef);
      if (!row) throw new Error("Flowko U27: moved step without its row");
      return {
        bookingId: ref.bookingId,
        index: row.index,
        kind: placed.kind,
        startTime: new Date(placed.start),
        endTime: new Date(placed.end),
        serviceId: row.serviceId,
        serviceName: row.serviceName,
      };
    }),
  });
  // U22: claims of the old time go; the new time gets its own reminder (the 60-minute gap still applies).
  await tx.flowkoAttendeeReminder.deleteMany({ where: { bookingId: ref.bookingId } });

  const { details, ...actor } = movedBy;
  await tx.flowkoBookingAction.create({
    data: {
      bookingId: ref.bookingId,
      businessId: ref.businessId,
      action: FlowkoBookingActionKind.RESCHEDULED,
      ...actor,
      details: { fromStart: visit.fromStart.toISOString(), toStart: startTime.toISOString(), ...details },
      ...(movedAt && { createdAt: movedAt }),
    },
  });
}

async function moveInTx(
  tx: Tx,
  actorUserId: number,
  target: MoveTarget,
  confirmOverride: boolean,
  now: Date,
  lockWorker: NonNullable<WriterDeps["lockWorker"]>
): Promise<void> {
  const { ref, workerUserId } = target;
  await lockWorker(tx, workerUserId);

  // Read again under the lock: a concurrent move or cancel of this booking has committed by now, so fromStart
  // and the step copy are the ones this move replaces.
  const visit = await readMovable(tx, ref.bookingId, now);
  const { rows } = visit;
  const steps = stepsFromCopy(rows);
  const end = target.start + totalMinutes(steps) * MINUTE_MS;
  // Flowko U30: R6 — the booking's own busy steps are in Google as its own events; they are not external busy time
  // (unless Google could not be read: then the whole day stands in for the failure and stays as it is).
  const googleBusy = withoutOwnGoogle(
    { busy: target.googleBusy, unavailable: target.googleUnavailable },
    rows
  ).busy;
  if (end > target.dayEnd) throw new FlowkoBusinessError("bad_booking");

  // W3 under the lock, the booking itself left out.
  const problems = await fitUnderLock(tx, {
    businessId: ref.businessId,
    date: target.date,
    memberId: ref.memberId,
    userId: workerUserId,
    steps,
    start: target.start,
    googleBusy, // Flowko U30: R6
    googleUnavailable: target.googleUnavailable,
    now,
    exceptBookingId: ref.bookingId,
    confirmOverride,
  });

  const overrides = problemKinds(problems);
  await writeMove(tx, {
    ref,
    workerUserId,
    start: target.start,
    visit,
    movedBy: {
      actorMemberId: target.actor.memberId,
      actorName: target.actor.name,
      userId: actorUserId,
      details: overrides.length > 0 ? { overrides } : {},
    },
  });
}

/**
 * W9: move a business booking to a new start, same worker, same services (its own step copy, re-placed). Order:
 * act access → business booking → the worker (Ruling 1: role rule, LOCKED → worker_locked) → actor (W6) →
 * ACCEPTED only (else booking_not_active; Flowko U28: also once it has ended) → the new business-local day
 * (crossing midnight or an invalid start is bad_booking; Flowko U28: a new start before `now` on the grid is
 * in_past, never overridable) → Google busy, outside the transaction → transaction: worker lock → fit without
 * the booking → needs_confirm (nothing written) or the in-place writes. rescheduled, fromReschedule and
 * rescheduledBy stay untouched. A unique violation of the idempotency key (another booking of the worker at
 * exactly these times) is duplicate_time. Mails after the commit unless `deps.sendMails === false`.
 */
export async function moveBusinessBooking(
  db: FlowkoDb,
  actorUserId: number,
  input: MoveBookingInput,
  now: Date,
  deps: WriterDeps = {}
): Promise<WriteResult<"moved">> {
  if (!Number.isInteger(input.bookingId)) throw new FlowkoBusinessError("forbidden");
  const { access, booking: owned } = await requireBookingAccess(db, actorUserId, input.bookingId, "act");
  const ref = await requireBusinessBooking(db, input.bookingId);
  if (ref.businessId !== access.businessId) throw new FlowkoBusinessError("forbidden");
  const worker = await loadBookableWorker(db, access, ref.memberId);
  if (worker.userId !== owned.userId) throw new Error("Flowko U27: mirror worker is not the organizer");
  const actor = await resolveActor(db, access, input.actorMemberId);

  // Early refusals and the visit's length; the transaction reads the booking again under the lock.
  const { rows } = await readMovable(db, ref.bookingId, now);
  const business = await db.flowkoBusiness.findUnique({
    where: { id: ref.businessId },
    select: { timeZone: true, slotGridMinutes: true },
  });
  if (!business) throw new FlowkoBusinessError("forbidden");
  const placed = await placeVisitDay(
    business.timeZone,
    input.start,
    totalMinutes(stepsFromCopy(rows)),
    worker.userId,
    { now, slotStepMinutes: business.slotGridMinutes },
    deps.googleBusy
  );

  const target: MoveTarget = {
    ref,
    workerUserId: worker.userId,
    start: placed.start,
    date: placed.date,
    dayEnd: placed.day.end,
    googleBusy: placed.googleBusy,
    googleUnavailable: placed.googleUnavailable,
    actor,
  };
  try {
    await withFlowkoTx(db, (tx) =>
      moveInTx(tx, actorUserId, target, input.confirmOverride, now, deps.lockWorker ?? lockWorkerAdvisory)
    );
  } catch (error) {
    if (error instanceof NeedsConfirm) return needsConfirmResult(error);
    // Outside the transaction: on Postgres the failed update has aborted it.
    if (isIdempotencyKeyConflict(error)) throw new FlowkoBusinessError("duplicate_time");
    // Flowko U29b: a service removed between the step copy's read and its re-insert (D1 e).
    if (isServiceForeignKeyRace(error)) throw new FlowkoBusinessError("service_not_assigned");
    throw error;
  }

  if (deps.sendMails !== false) await sendMailAfterCommit("moved", ref.bookingId);
  await runGoogleSync(db, deps, ref.bookingId); // Flowko U30
  return { status: "moved", bookingId: ref.bookingId, uid: ref.uid };
}
