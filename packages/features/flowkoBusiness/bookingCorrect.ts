// Flowko U32d: corrects the customer of one saved appointment (name, phone, e-mail), beside move, hand-over and
// no-show. Rights = act on the booking (U25; a WORKER only on her own, a LOCKED worker's booking included, as cancel);
// only an ACCEPTED business booking, also after it ended (later searches take the customer's details from it). One
// transaction changes the attendee, the booking's answers and the stored title, and writes one action row: the
// existing, otherwise unused kind GUESTS_ADDED with `details.corrected` = the names of the changed fields, never their
// values. A new kind would need a migration, and the previous image could not read a day that holds it. Nobody is
// mailed; the next reminder, move or cancel mail reads the new details. Google follows after the commit and never
// undoes a correction. A replaced or removed e-mail gives the booking a new uid, so earlier links no longer match;
// everything else that belongs to the appointment hangs on its id, or on a foreign key that follows the uid. Nothing
// here loads a user with a top-level user query. Server only.
import isSmsCalEmail from "@calcom/lib/isSmsCalEmail";
import type { Prisma } from "@calcom/prisma/client";
import { BookingStatus, FlowkoBookingActionKind } from "@calcom/prisma/enums";
import short from "short-uuid";
import { requireBookingAccess } from "./access";
import {
  type ActorRef,
  bookingTitle,
  customerResponses,
  resolveActor,
  runGoogleSync,
  type WriterDeps,
} from "./bookingWriter";
import { parseCustomer } from "./customer";
import { type FlowkoDb, withFlowkoTx } from "./db";
import { FlowkoBusinessError } from "./errors";
import { type BusinessBookingRef, businessBookingById } from "./mirror";

type Tx = Prisma.TransactionClient;

const MINUTE_MS = 60_000;

/** Only the fields to change: one left out stays as stored, an empty contact is removed. */
export type CorrectCustomerInput = ActorRef & {
  bookingId: number;
  customer: { name?: string; phone?: string | null; email?: string | null };
};
export type CorrectedField = "name" | "phone" | "email";

type CorrectWrite = {
  ref: BusinessBookingRef;
  customer: CorrectCustomerInput["customer"];
  /** The stored title with the new name; null when no name was given. */
  title: string | null;
  actor: { memberId: number; name: string };
  actorUserId: number;
};

const isBlank = (value: string | null | undefined) => typeof value !== "string" || value.trim() === "";

/** The title the booking would have been saved with under this name (its own step copy, its worker). */
async function titleFor(db: FlowkoDb, ref: BusinessBookingRef, customerName: string): Promise<string> {
  const [booking, worker] = await Promise.all([
    db.booking.findUnique({
      where: { id: ref.bookingId },
      select: {
        startTime: true,
        endTime: true,
        flowkoBookingSteps: { select: { serviceName: true }, orderBy: { index: "asc" } },
      },
    }),
    db.flowkoBusinessMember.findUnique({
      where: { id: ref.memberId },
      select: { displayName: true, user: { select: { name: true, locale: true } } },
    }),
  ]);
  if (!booking || !worker) throw new FlowkoBusinessError("booking_not_active");
  const services = Array.from(new Set(booking.flowkoBookingSteps.map((step) => step.serviceName)));
  return bookingTitle(
    { name: worker.user?.name?.trim() || worker.displayName, locale: worker.user?.locale ?? null },
    services.map((name) => ({ name })),
    { name: customerName },
    Math.round((booking.endTime.getTime() - booking.startTime.getTime()) / MINUTE_MS)
  );
}

/**
 * null when every value is already stored: nothing is written then, so a reminder that is due stays due. Else the uid
 * the booking had before, when a stored e-mail was replaced or removed. Its iCalUID stays: the worker's calendar entry
 * from an earlier mail is still updated by the next one.
 */
async function correctInTx(tx: Tx, write: CorrectWrite): Promise<{ previousUid?: string } | null> {
  const { ref, customer } = write;
  // The row lock a concurrent cancel or correction also takes: whoever commits first is read below.
  await tx.$queryRaw`SELECT 1 FROM "Booking" WHERE "id" = ${ref.bookingId} FOR UPDATE`;
  const booking = await tx.booking.findUnique({
    where: { id: ref.bookingId },
    select: {
      uid: true,
      status: true,
      responses: true,
      attendees: {
        select: { id: true, name: true, email: true, phoneNumber: true },
        orderBy: { id: "asc" },
        take: 1,
      },
    },
  });
  const attendee = booking?.attendees[0];
  if (!booking || !attendee || booking.status !== BookingStatus.ACCEPTED) {
    throw new FlowkoBusinessError("booking_not_active");
  }

  const storedEmail = isSmsCalEmail(attendee.email) ? null : attendee.email;
  const storedPhone = attendee.phoneNumber || null;
  // What was left out is filled in from the row just read, never from what a desk showed some time ago.
  const { name = attendee.name, phone = storedPhone, email = storedEmail } = customer;
  const next = parseCustomer({ name, phone, email, noContact: isBlank(phone) && isBlank(email) });
  if (next.email === null && next.phone === null) {
    // Only a customer who has a name only may stay without a contact; the booking keeps its own placeholder.
    if (storedEmail !== null || storedPhone !== null) throw new FlowkoBusinessError("bad_customer");
    next.attendeeEmail = attendee.email;
  }

  const corrected: CorrectedField[] = [];
  if (customer.name !== undefined && next.name !== attendee.name) corrected.push("name");
  if (next.phone !== storedPhone) corrected.push("phone");
  if (next.email !== (storedEmail?.toLowerCase() ?? null)) corrected.push("email");
  if (corrected.length === 0) return null;
  const newUid = storedEmail !== null && corrected.includes("email");

  const answers = { ...(booking.responses as Prisma.JsonObject | null) };
  for (const key of ["name", "email", "attendeePhoneNumber"]) delete answers[key];
  const { count } = await tx.booking.updateMany({
    where: { id: ref.bookingId, status: BookingStatus.ACCEPTED },
    data: {
      responses: { ...answers, ...customerResponses(next) },
      ...(corrected.includes("name") && write.title !== null && { title: write.title }),
      ...(newUid && { uid: short().generate() }),
    },
  });
  if (count !== 1) throw new FlowkoBusinessError("booking_not_active");
  await tx.attendee.update({
    where: { id: attendee.id },
    data: { name: next.name, email: next.attendeeEmail, phoneNumber: next.phone },
  });
  await tx.flowkoBookingAction.create({
    data: {
      bookingId: ref.bookingId,
      businessId: ref.businessId,
      action: FlowkoBookingActionKind.GUESTS_ADDED,
      actorMemberId: write.actor.memberId,
      actorName: write.actor.name,
      userId: write.actorUserId,
      details: { corrected },
    },
  });
  return newUid ? { previousUid: booking.uid } : {};
}

/**
 * Corrects the customer of one appointment; the customer's other appointments stay. Order: act access (missing =
 * foreign = forbidden) → business booking (else not_business_booking) → actor (W6) → transaction: ACCEPTED (else
 * booking_not_active), the customer rules of a new appointment on the stored details with the given fields in place
 * (else bad_customer; without any contact only when there was none), the writes. The same values again: success
 * without a write.
 */
export async function correctBusinessCustomer(
  db: FlowkoDb,
  actorUserId: number,
  input: CorrectCustomerInput,
  deps: Pick<WriterDeps, "syncGoogle"> = {}
): Promise<{ status: "corrected" }> {
  if (!Number.isInteger(input.bookingId)) throw new FlowkoBusinessError("forbidden");
  const { access } = await requireBookingAccess(db, actorUserId, input.bookingId, "act");
  const ref = await businessBookingById(db, input.bookingId);
  if (!ref) throw new FlowkoBusinessError("not_business_booking");
  if (ref.businessId !== access.businessId) throw new FlowkoBusinessError("forbidden");
  const actor = await resolveActor(db, access, input.actorMemberId);
  const { customer } = input;
  const title = customer.name === undefined ? null : await titleFor(db, ref, customer.name.trim());

  const written = await withFlowkoTx(db, (tx) =>
    correctInTx(tx, { ref, customer, title, actor, actorUserId })
  );
  if (written) await runGoogleSync(db, deps, ref.bookingId, written.previousUid);
  return { status: "corrected" };
}
