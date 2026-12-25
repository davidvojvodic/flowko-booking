// Flowko U41: a customer cancels without the e-mail, with her name, e-mail and the time of the visit. Who sends the form
// is a stranger, so the answer (receiveFormCancel) never depends on whether there is a visit: it is given before
// anybody looks. What really happened is said by e-mail only (finishFormCancel, after the answer), because only the owner
// of the address reads it. Server only.
import type { CancelFormAnswer, CancelFormInput } from "@calcom/lib/flowkoBusiness/cancelForm";
import { foldName } from "@calcom/lib/flowkoBusiness/customerSearch";
import { wallClockToMs } from "@calcom/lib/flowkoSalon";
import isSmsCalEmail from "@calcom/lib/isSmsCalEmail";
import type { Prisma } from "@calcom/prisma/client";
import { BookingStatus, FlowkoBookingActionKind } from "@calcom/prisma/enums";
import { cancelBusinessBookingAsCustomer, type CustomerCancelDeps } from "./bookingChange";
import type { FlowkoDb } from "./db";
import { FlowkoBusinessError } from "./errors";
import { onlinePageExists } from "./onlinePage";

const MINUTE_MS = 60_000;

/** One accepted form: which business, what was typed, and when it came in. */
export type FormCancel = {
  businessId: number;
  timeZone: string;
  name: string;
  email: string;
  start: Date;
  sent: Date;
};
export type ReceivedFormCancel =
  | { code: Exclude<CancelFormAnswer["code"], "received"> }
  | { code: "received"; cancel: FormCancel };

export async function receiveFormCancel(
  db: FlowkoDb,
  input: CancelFormInput,
  now: Date
): Promise<ReceivedFormCancel> {
  const business = await db.flowkoBusiness.findUnique({
    where: { slug: input.slug },
    select: { id: true, timeZone: true },
  });
  if (!business || !(await onlinePageExists(db, input.slug))) return { code: "off" };
  const { id: businessId, timeZone } = business;
  const start = new Date(wallClockToMs(input.date, input.time, timeZone));
  if (start <= now) return { code: "past" };
  const { name, email } = input;
  return { code: "received", cancel: { businessId, timeZone, name, email, start, sent: now } };
}

const visitSelect = {
  id: true,
  uid: true,
  status: true,
  attendees: { select: { name: true, email: true }, orderBy: { id: "asc" }, take: 1 },
} satisfies Prisma.BookingSelect;
type Visit = Prisma.BookingGetPayload<{ select: typeof visitSelect }>;

const OVER: BookingStatus[] = [BookingStatus.CANCELLED, BookingStatus.REJECTED];
const sameAddress = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const nameOf = (visit: Visit) => foldedName(visit.attendees[0]?.name ?? "");
const foldedName = (name: string) => foldName(name.trim().replace(/\s+/g, " "));

/** The visits at that time under that address; with different names among them, only those with the typed one. */
async function visitsOf(db: FlowkoDb, { businessId, name, email, start }: FormCancel): Promise<Visit[]> {
  const atThatTime = await db.booking.findMany({
    where: {
      startTime: { gte: start, lt: new Date(start.getTime() + MINUTE_MS) },
      eventType: { flowkoWorkerMirror: { businessId } },
    },
    select: visitSelect,
    orderBy: { id: "asc" },
  });
  const visits = atThatTime.filter(({ attendees: [customer] }) => {
    return customer && !isSmsCalEmail(customer.email) && sameAddress(customer.email, email);
  });
  if (new Set(visits.map(nameOf)).size < 2) return visits;
  return visits.filter((visit) => nameOf(visit) === foldedName(name));
}

/** Cancels the one visit that is meant and lets the mails say what happened. */
export async function finishFormCancel(
  db: FlowkoDb,
  cancel: FormCancel,
  deps: Omit<CustomerCancelDeps, "later"> = {}
): Promise<void> {
  const visits = await visitsOf(db, cancel);
  const standing = visits.filter((visit) => !OVER.includes(visit.status));
  if (standing.length === 1) {
    const { uid } = standing[0];
    try {
      await cancelBusinessBookingAsCustomer(db, { uid, sessionUserId: null }, cancel.sent, deps);
    } catch (error) {
      // The same form twice at once, or the link beside it: the other one cancelled the visit.
      if (!(error instanceof FlowkoBusinessError) || error.code !== "booking_not_active") throw error;
      await receiptAgain(standing[0].id, cancel);
    }
    return;
  }
  const cancelled = await lastCancelled(db, visits);
  if (standing.length === 0 && cancelled !== null) return receiptAgain(cancelled, cancel);
  const { sendFormCancelNotFound } = await import("./cancelFormMail");
  await sendFormCancelNotFound(db, cancel);
}

async function receiptAgain(bookingId: number, { sent, timeZone }: FormCancel): Promise<void> {
  const { sendBusinessCancelReceiptAgain } = await import("./bookingMail");
  await sendBusinessCancelReceiptAgain(bookingId, { at: sent, timeZone });
}

/** Of the cancelled visits the one cancelled last: a visit handed to another worker leaves an older one behind. */
async function lastCancelled(db: FlowkoDb, visits: Visit[]): Promise<number | null> {
  const last = await db.flowkoBookingAction.findFirst({
    where: { bookingId: { in: visits.map((visit) => visit.id) }, action: FlowkoBookingActionKind.CANCELLED },
    select: { bookingId: true },
    orderBy: { id: "desc" },
  });
  return last?.bookingId ?? null;
}
