// Flowko U27: Cal's mails for a business booking, sent after the writer's transaction has committed. The event is
// built from the stored booking (CalendarEventBuilder.fromBooking, which carries the business name and phone for
// the mail templates, E1/E2); `type` is the mirror's title (the business name) instead of the mirror slug, as the
// U22 reminder cron does. The stored title is kept: the title source names the mirror's own template, so
// getBookerEventTitle returns Booking.title, and no eventNameObject is passed (it would rebuild the title from the
// mirror template). Each sender logs its own failure (booking id and error class only) and never throws: a mail
// never undoes a booking. Server only.
// Flowko U29e: E7, R13 — `sendBusinessCancelNotice`, the business's own notice on a customer cancel (one more
// mail after Cal's cancelled mails; reached only through bookingWriter's sendMailAfterCommit("cancel_notice")).
// Flowko U41: `sendOnlineVisitMails`, the mails of a visit a customer booked on the page.
// Flowko U42: `sendCustomerMoveMails`, the mails when a customer has moved a visit by the link.
import {
  sendCancelledEmailsAndSMS,
  sendFlowkoCancelNoticeEmail, // Flowko U29e: E7
  sendFlowkoMoveNoticeEmail, // Flowko U42
  sendFlowkoOnlineNoticeEmail, // Flowko U41
  sendRescheduledEmailsAndSMS,
  sendScheduledEmailsAndSMS,
} from "@calcom/emails/email-manager";
import type { BookerTitleSource } from "@calcom/emails/lib/getBookerEventTitle";
import type { MailSendOutcome } from "@calcom/emails/templates/_base-email"; // Flowko U42
import type { FlowkoCancelNoticeMail } from "@calcom/emails/templates/flowko-cancel-notice-email"; // Flowko U29e
import type {
  FlowkoMoveNoticeMail,
  FlowkoVisitTime,
} from "@calcom/emails/templates/flowko-move-notice-email"; // Flowko U42
import type { FlowkoOnlineNoticeMail } from "@calcom/emails/templates/flowko-online-notice-email"; // Flowko U41
import { BookingRepository } from "@calcom/features/bookings/repositories/BookingRepository";
import { CalendarEventBuilder } from "@calcom/features/CalendarEventBuilder";
import { WEBAPP_URL } from "@calcom/lib/constants"; // Flowko U29e: E7
import { formatHm } from "@calcom/lib/flowkoBusiness/desk"; // Flowko U29e: E7
import { slInviteDate } from "@calcom/lib/flowkoBusiness/invites"; // Flowko U29e: E7
import { printPhone } from "@calcom/lib/flowkoBusiness/printPhone"; // Flowko U41
import { todayIn } from "@calcom/lib/flowkoBusiness/roster"; // Flowko U29e: E7
import { fullVisitDate, visitDate } from "@calcom/lib/flowkoBusiness/visitDate"; // Flowko U41
import isSmsCalEmail from "@calcom/lib/isSmsCalEmail"; // Flowko U29e: E7
import logger from "@calcom/lib/logger";
import prisma from "@calcom/prisma";
import type { Prisma } from "@calcom/prisma/client";
import { BookingStatus, FlowkoBookingActionKind } from "@calcom/prisma/enums"; // Flowko U29e: E7
import { EventTypeMetaDataSchema } from "@calcom/prisma/zod-utils";
import type { CalendarEvent } from "@calcom/types/Calendar";
import { z } from "zod";
import { withMoveOffer } from "./moveOffer"; // Flowko U42
import { salonMailAddress } from "./salonMail"; // Flowko U41

const log = logger.getSubLogger({ prefix: ["flowko-business-booking-mail"] });

const MINUTE_MS = 60_000;

type MailKind = "created" | "moved" | "cancelled";

type BusinessEvent = {
  evt: CalendarEvent;
  metadata: Parameters<typeof sendScheduledEmailsAndSMS>[4];
  titleSource: BookerTitleSource;
  lengthMinutes: number;
  /** Flowko U42: its present start unless it was cancelled, read together with everything above. */
  standsAt: number | null;
};

/** The stored booking as Cal's mail event; throws for a missing booking or one that is not on a mirror. */
async function businessEvent(bookingId: number): Promise<BusinessEvent> {
  const row = await new BookingRepository(prisma).getBookingForCalEventBuilder(bookingId);
  if (!row?.eventType?.flowkoWorkerMirror) throw new Error("Flowko U27: not a business booking");
  const { eventType } = row;
  const built = (await CalendarEventBuilder.fromBooking(row)).build();
  // Mirrors are written by Flowko with a valid metadata object; unreadable metadata only loses the opt-outs
  // (disableStandardEmails), which mirrors never set.
  const parsed = EventTypeMetaDataSchema.safeParse(eventType.metadata);
  return {
    evt: await withMoveOffer(prisma, { ...built, type: eventType.title }), // Flowko U42
    metadata: parsed.success ? (parsed.data ?? undefined) : undefined,
    titleSource: { eventType: eventType.title, eventName: eventType.eventName },
    lengthMinutes: Math.round((row.endTime.getTime() - row.startTime.getTime()) / MINUTE_MS),
    standsAt: row.status === BookingStatus.ACCEPTED ? row.startTime.getTime() : null,
  };
}

/** The event type's settings with the worker's own mail left out. */
function withoutWorker(metadata: BusinessEvent["metadata"]): BusinessEvent["metadata"] {
  const mails = metadata?.disableStandardEmails;
  return { ...metadata, disableStandardEmails: { ...mails, all: { ...mails?.all, host: true } } };
}

async function sendLogged(kind: MailKind, bookingId: number, send: () => Promise<unknown>): Promise<void> {
  try {
    await send();
  } catch (error) {
    log.error("business booking mail not sent", {
      kind,
      bookingId,
      errorClass: error instanceof Error ? error.name : typeof error,
    });
  }
}

/** The customer's and the worker's „booked“ mails. */
export function sendBusinessBookingCreated(bookingId: number): Promise<void> {
  return sendLogged("created", bookingId, async () => {
    const { evt, metadata, titleSource } = await businessEvent(bookingId);
    await sendScheduledEmailsAndSMS(evt, undefined, false, false, metadata, titleSource);
  });
}

/** What the salon's notices say about a booking: the customer and the services. */
const CUSTOMER_AND_SERVICES = {
  attendees: { select: { name: true, email: true, phoneNumber: true }, orderBy: { id: "asc" }, take: 1 },
  flowkoBookingSteps: { select: { serviceName: true }, orderBy: { index: "asc" } },
} satisfies Prisma.BookingSelect;

/** Flowko U41: what a visit booked on the page says in its mails; throws for one made by staff. */
function readOnlineVisit(bookingId: number) {
  return prisma.flowkoOnlineVisit.findUniqueOrThrow({
    where: { bookingId },
    select: {
      business: {
        select: { id: true, email: true, timeZone: true, selfCancelHours: true, onlineVisitEmail: true },
      },
      booking: {
        select: {
          startTime: true,
          endTime: true,
          ...CUSTOMER_AND_SERVICES,
          eventType: {
            select: { flowkoWorkerMirror: { select: { member: { select: { displayName: true } } } } },
          },
        },
      },
    },
  });
}
type OnlineVisit = Awaited<ReturnType<typeof readOnlineVisit>>;

type Notice = "flowko_online_notice" | "flowko_move_notice";
/** Flowko U41: logged like the cancel notice: the booking id and the outcome or the error's class, never an address. */
const noticeNotSent = (notice: Notice, bookingId: number, why: { outcome: string } | { error: string }) =>
  log.warn(`${notice}_not_sent`, { bookingId, ...why });
const classOf = (error: unknown) => (error instanceof Error ? error.name : "unknown");

/** Where an answer to the salon's notice goes: the customer's real address, else nowhere. */
const answerTo = ({ email }: { email: string }) => (isSmsCalEmail(email) ? null : email);

/** The distinct service names of a booking, in the order they are done. */
const serviceNames = (steps: { serviceName: string }[]) =>
  Array.from(new Set(steps.map((step) => step.serviceName)));

/** Flowko U41: the salon's notice; null = the owner switched it off, or it cannot go out (logged). */
async function onlineNotice(bookingId: number, visit: OnlineVisit): Promise<FlowkoOnlineNoticeMail | null> {
  const { business, booking } = visit;
  if (!business.onlineVisitEmail) return null;
  try {
    const salon = await salonMailAddress(prisma, business);
    const [customer] = booking.attendees;
    const worker = booking.eventType?.flowkoWorkerMirror?.member;
    if (!salon || !customer || !worker) {
      noticeNotSent("flowko_online_notice", bookingId, { outcome: "no_recipient" });
      return null;
    }
    const date = todayIn(business.timeZone, booking.startTime);
    return {
      to: salon.address,
      replyTo: customer.email,
      customerName: customer.name,
      customerPhone: printPhone(customer.phoneNumber ?? ""),
      serviceNames: serviceNames(booking.flowkoBookingSteps),
      workerName: worker.displayName,
      day: visitDate(date, "sl"),
      date: fullVisitDate(date, "sl"),
      start: formatHm(booking.startTime.getTime(), business.timeZone),
      end: formatHm(booking.endTime.getTime(), business.timeZone),
    };
  } catch (error) {
    noticeNotSent("flowko_online_notice", bookingId, { error: classOf(error) });
    return null;
  }
}

/** False when sending it failed. Whatever keeps it from going out is logged. */
async function sendNotice(
  notice: Notice,
  bookingId: number,
  send: () => Promise<MailSendOutcome>
): Promise<boolean> {
  try {
    const outcome = await send();
    if (outcome !== "sent") noticeNotSent(notice, bookingId, { outcome });
    return true;
  } catch (error) {
    noticeNotSent(notice, bookingId, { error: classOf(error) });
    return false;
  }
}

/**
 * Flowko U41: the mails of a visit booked on the page: the customer's confirmation with the salon's hours, the salon's
 * notice, and the worker's „booked“ mail as for every visit. One mail per address: where the salon's notice goes to the
 * worker's own address, it is the only one there, unless sending it failed. A notice that fails takes nothing from the other two.
 */
export function sendOnlineVisitMails(bookingId: number): Promise<void> {
  return sendLogged("created", bookingId, async () => {
    const visit = await readOnlineVisit(bookingId);
    const { evt, metadata, titleSource } = await businessEvent(bookingId);
    const notice = await onlineNotice(bookingId, visit);
    const confirmed = { ...evt, flowkoOnlineCancelHours: visit.business.selfCancelHours };
    const sending =
      notice &&
      sendNotice("flowko_online_notice", bookingId, () => sendFlowkoOnlineNoticeEmail(notice, "sl"));
    const sameAddress = notice?.to.toLowerCase() === evt.organizer.email.toLowerCase();
    const workerHasIt = sameAddress && (await sending) === true;
    await Promise.all([
      sendScheduledEmailsAndSMS(confirmed, undefined, workerHasIt, false, metadata, titleSource),
      sending,
    ]);
  });
}

/** The „moved“ mails (no request-to-reschedule reason). */
export function sendBusinessBookingMoved(bookingId: number): Promise<void> {
  return sendLogged("moved", bookingId, async () => {
    const { evt, metadata, titleSource } = await businessEvent(bookingId);
    await sendRescheduledEmailsAndSMS(evt, metadata, titleSource);
  });
}

/** Flowko U42: one move of a visit, from its start before to its start after. */
type Move = { from: Date; to: Date };

/** Flowko U42: the salon's notice of a move, and the worker's address; null = it cannot go out (logged). */
async function moveNotice(
  bookingId: number,
  { from, to }: Move
): Promise<{ mail: FlowkoMoveNoticeMail; workerEmail: string | undefined } | null> {
  try {
    const booking = await prisma.booking.findUniqueOrThrow({
      where: { id: bookingId },
      select: {
        startTime: true,
        endTime: true,
        ...CUSTOMER_AND_SERVICES,
        user: { select: { email: true } },
        eventType: {
          select: {
            flowkoWorkerMirror: {
              select: {
                member: { select: { displayName: true } },
                business: { select: { id: true, email: true, timeZone: true } },
              },
            },
          },
        },
      },
    });
    const [customer] = booking.attendees;
    const mirror = booking.eventType?.flowkoWorkerMirror;
    const salon = mirror && (await salonMailAddress(prisma, mirror.business));
    if (!salon || !customer) {
      noticeNotSent("flowko_move_notice", bookingId, { outcome: "no_recipient" });
      return null;
    }
    // The times are those of this move, also when the visit stands elsewhere by now; its length stays the same.
    const lengthMs = booking.endTime.getTime() - booking.startTime.getTime();
    const { timeZone } = mirror.business;
    const when = (start: Date): FlowkoVisitTime => ({
      date: todayIn(timeZone, start),
      start: formatHm(start.getTime(), timeZone),
      end: formatHm(start.getTime() + lengthMs, timeZone),
    });
    const mail = {
      to: salon.address,
      replyTo: answerTo(customer),
      customerName: customer.name,
      customerPhone: customer.phoneNumber ? printPhone(customer.phoneNumber) : null,
      serviceNames: serviceNames(booking.flowkoBookingSteps),
      workerName: mirror.member.displayName,
      from: when(from),
      now: when(to),
    };
    return { mail, workerEmail: booking.user?.email };
  } catch (error) {
    noticeNotSent("flowko_move_notice", bookingId, { error: classOf(error) });
    return null;
  }
}

/**
 * Flowko U42: the mails when a customer has moved a visit: the salon's notice with the times of this move, always, and the
 * „moved“ mails, the customer's with the previous time. Those two tell where the visit stands: once it has been moved on
 * or cancelled they stay away, because that change sends its own. One mail per address, as for an online visit.
 */
export async function sendCustomerMoveMails(bookingId: number, move: Move): Promise<void> {
  const notice = await moveNotice(bookingId, move);
  const sending =
    notice !== null &&
    sendNotice("flowko_move_notice", bookingId, () => sendFlowkoMoveNoticeEmail(notice.mail, "sl"));
  const movedMails = sendLogged("moved", bookingId, async () => {
    const sameAddress = notice !== null && notice.mail.to.toLowerCase() === notice.workerEmail?.toLowerCase();
    const workerHasIt = sameAddress && (await sending);
    // Read after that wait, so it is where the visit stands now.
    const { evt, metadata, titleSource, lengthMinutes, standsAt } = await businessEvent(bookingId);
    if (standsAt !== move.to.getTime()) return;
    const flowkoPreviousTime = {
      start: move.from.toISOString(),
      end: new Date(move.from.getTime() + lengthMinutes * MINUTE_MS).toISOString(),
    };
    await sendRescheduledEmailsAndSMS(
      { ...evt, flowkoPreviousTime },
      workerHasIt ? withoutWorker(metadata) : metadata,
      titleSource
    );
  });
  await Promise.all([sending, movedMails]);
}

const customerCancelSchema = z.object({ by: z.literal("customer"), late: z.boolean().optional() });
type CustomerCancel = { at: Date; late: boolean; timeZone: string };

/** Flowko U41: the customer's own cancellation of this booking; null when the business cancelled or handed it over. */
async function customerCancel(bookingId: number): Promise<CustomerCancel | null> {
  const cancel = await prisma.flowkoBookingAction.findFirst({
    where: { bookingId, action: FlowkoBookingActionKind.CANCELLED },
    select: { createdAt: true, details: true, business: { select: { timeZone: true } } },
    orderBy: { id: "desc" },
  });
  const details = customerCancelSchema.safeParse(cancel?.details);
  if (!cancel || !details.success) return null;
  return { at: cancel.createdAt, late: details.data.late === true, timeZone: cancel.business.timeZone };
}

/** Flowko U41: what the customer's receipt names; nothing for a cancellation that was not her own. */
async function cancelReceipt(
  bookingId: number,
  cancel: Omit<CustomerCancel, "late"> | null
): Promise<Pick<CalendarEvent, "flowkoCancelReceipt">> {
  if (!cancel) return {};
  const steps = await prisma.flowkoBookingStep.findMany({
    where: { bookingId },
    select: { serviceName: true },
    orderBy: { index: "asc" },
  });
  return {
    flowkoCancelReceipt: {
      serviceNames: serviceNames(steps),
      cancelledAt: cancel.at.toISOString(),
      timeZone: cancel.timeZone,
    },
  };
}

/** The „cancelled“ mails; `length` is set because Cal's cancel sender logs an error without it. */
export function sendBusinessBookingCancelled(bookingId: number): Promise<void> {
  return sendLogged("cancelled", bookingId, async () => {
    const { evt, metadata, titleSource, lengthMinutes } = await businessEvent(bookingId);
    const receipt = await cancelReceipt(bookingId, await customerCancel(bookingId)); // Flowko U41
    await sendCancelledEmailsAndSMS({ ...evt, length: lengthMinutes, ...receipt }, titleSource, metadata);
  });
}

/**
 * Flowko U41: the receipt of a visit that is cancelled already, once more and to the customer alone. It is the one she
 * got; when the business had cancelled the visit, it names the time she `sent` hers.
 */
export function sendBusinessCancelReceiptAgain(
  bookingId: number,
  sent: Omit<CustomerCancel, "late">
): Promise<void> {
  return sendLogged("cancelled", bookingId, async () => {
    const { evt, metadata, titleSource, lengthMinutes } = await businessEvent(bookingId);
    const receipt = await cancelReceipt(bookingId, (await customerCancel(bookingId)) ?? sent);
    const again = { ...evt, length: lengthMinutes, ...receipt };
    await sendCancelledEmailsAndSMS(again, titleSource, withoutWorker(metadata));
  });
}

/** Flowko U29e: E7 — what the notice mail is built from (the template's own type). */
export type CancelNoticeArgs = FlowkoCancelNoticeMail;

/** Flowko U29e: E7 — why no notice could be built (logged as the outcome, like a mail outcome). */
type NoNotice = "not_business_booking" | "not_cancelled" | "no_recipient";

/**
 * Flowko U29e: E7, R13 — the notice's content, read from the committed booking: the customer (first attendee; the
 * phone when stored; Reply-To only for a real address), the distinct service names in step order, the worker's
 * current Flowko name, the business-local date and times, the stored reason and the desk day link. To = the
 * business's own address (salonMail.ts).
 */
async function cancelNoticeArgs(bookingId: number): Promise<CancelNoticeArgs | NoNotice> {
  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    select: {
      status: true,
      startTime: true,
      endTime: true,
      cancellationReason: true,
      eventTypeId: true,
      ...CUSTOMER_AND_SERVICES,
    },
  });
  if (!booking || booking.eventTypeId === null) return "not_business_booking";
  const mirror = await prisma.flowkoWorkerMirror.findUnique({
    where: { eventTypeId: booking.eventTypeId },
    select: {
      businessId: true,
      member: { select: { displayName: true } },
      business: { select: { email: true, timeZone: true } },
    },
  });
  if (!mirror) return "not_business_booking";
  if (booking.status !== BookingStatus.CANCELLED) return "not_cancelled";

  const salon = await salonMailAddress(prisma, { id: mirror.businessId, email: mirror.business.email });
  if (!salon) return "no_recipient";

  const { timeZone } = mirror.business;
  const attendee = booking.attendees[0];
  const cancel = await customerCancel(bookingId); // Flowko U41
  const date = todayIn(timeZone, booking.startTime);
  return {
    to: salon.address,
    replyTo: attendee ? answerTo(attendee) : null,
    customerName: attendee?.name ?? "",
    customerPhone: attendee?.phoneNumber || null,
    serviceNames: serviceNames(booking.flowkoBookingSteps),
    workerName: mirror.member.displayName,
    date: slInviteDate(date),
    start: formatHm(booking.startTime.getTime(), timeZone),
    end: formatHm(booking.endTime.getTime(), timeZone),
    reason: booking.cancellationReason || null,
    dayUrl: `${WEBAPP_URL}/koledar?view=day&date=${date}`,
    ownerFallback: salon.ownerFallback,
    // Flowko U41: „Pozna odpoved“
    ...(cancel?.late && {
      late: {
        visit: visitDate(date, "sl"),
        cancelledAt: `${fullVisitDate(todayIn(timeZone, cancel.at), "sl")}, ${formatHm(cancel.at.getTime(), timeZone)}`,
      },
    }),
  };
}

/**
 * Flowko U29e: E7, R13 — the business notice after a customer's cancel has committed. Never throws: only "sent"
 * counts; any other outcome, a notice that cannot be built and any throw are logged once as
 * `flowko_cancel_notice_not_sent` with the booking id and the outcome or the error class only (never an address,
 * a name, the reason or the subject). Slovene.
 */
export async function sendBusinessCancelNotice(bookingId: number): Promise<void> {
  try {
    const args = await cancelNoticeArgs(bookingId);
    if (typeof args === "string") {
      log.warn("flowko_cancel_notice_not_sent", { bookingId, outcome: args });
      return;
    }
    const outcome = await sendFlowkoCancelNoticeEmail(args, "sl");
    if (outcome !== "sent") log.warn("flowko_cancel_notice_not_sent", { bookingId, outcome });
  } catch (error) {
    log.warn("flowko_cancel_notice_not_sent", {
      bookingId,
      error: error instanceof Error ? error.name : "unknown",
    });
  }
}
