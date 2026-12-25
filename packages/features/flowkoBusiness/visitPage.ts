// Flowko U41: the read behind the link in a customer's mail („Vaš termin“), for every visit on a business's calendar. Who
// has the link sees one visit and nothing else, so the answer is built field by field here and nowhere else (VisitPage in
// packages/lib/flowkoBusiness/onlineCancel.ts is all of it): never a name, an e-mail, a phone or a number of the customer.
// Reading changes nothing. The page for cancelling without the e-mail has its read here too (CancelFormPage). Server only.
import { formatHm } from "@calcom/lib/flowkoBusiness/desk";
import type { OnlineSalon } from "@calcom/lib/flowkoBusiness/online";
import {
  type CancelFormPage,
  isLateCancel,
  type VisitPage,
  type VisitState,
} from "@calcom/lib/flowkoBusiness/onlineCancel";
import { todayIn } from "@calcom/lib/flowkoBusiness/roster";
import type { Prisma } from "@calcom/prisma/client";
import { BookingStatus } from "@calcom/prisma/enums";
import { getBusinessAccess } from "./access";
import type { FlowkoDb } from "./db";
import { onlinePageExists, privacyHrefOf } from "./onlinePage";

const MINUTE_MS = 60_000;

const visitSelect = {
  status: true,
  startTime: true,
  endTime: true,
  flowkoBookingSteps: { select: { serviceName: true }, orderBy: { index: "asc" } },
  flowkoOnlineVisit: { select: { totalPriceCents: true } },
  eventType: {
    select: {
      flowkoWorkerMirror: {
        select: {
          businessId: true,
          member: { select: { displayName: true } },
          business: {
            select: {
              name: true,
              address: true,
              phone: true,
              slug: true,
              timeZone: true,
              onlinePageOn: true,
              selfCancelHours: true,
            },
          },
        },
      },
    },
  },
} satisfies Prisma.BookingSelect;

const OVER: BookingStatus[] = [BookingStatus.CANCELLED, BookingStatus.REJECTED];
const textOrNull = (value: string | null): string | null => value?.trim() || null;

/** What strangers may know about a salon. */
export function publicSalon(business: OnlineSalon): OnlineSalon {
  return {
    name: business.name,
    address: textOrNull(business.address),
    phone: textOrNull(business.phone),
  };
}

/**
 * What the link shows, or null when today's page answers: there is no such visit, it is not on a business's calendar, or
 * a signed-in member of that business opened it.
 */
export async function readVisitPage(
  db: FlowkoDb,
  input: { uid: string; sessionUserId: number | null },
  now: Date
): Promise<VisitPage | null> {
  const visit = await db.booking.findUnique({ where: { uid: input.uid }, select: visitSelect });
  const mirror = visit?.eventType?.flowkoWorkerMirror;
  if (!visit || !mirror) return null;
  if (input.sessionUserId !== null) {
    const access = await getBusinessAccess(db, input.sessionUserId);
    if (access?.businessId === mirror.businessId) return null;
  }

  const { business } = mirror;
  const start = visit.startTime.getTime();
  const state = (): VisitState => {
    if (OVER.includes(visit.status)) return { is: "cancelled" };
    if (start <= now.getTime()) return { is: "started" };
    const late = business.onlinePageOn && isLateCancel(start, now.getTime(), business.selfCancelHours);
    return late ? { is: "late", hours: business.selfCancelHours } : { is: "open" };
  };
  return {
    salon: publicSalon(business),
    bookAgain: business.onlinePageOn ? business.slug : null,
    state: state(),
    date: todayIn(business.timeZone, visit.startTime),
    time: formatHm(start, business.timeZone),
    services: Array.from(new Set(visit.flowkoBookingSteps.map((step) => step.serviceName))),
    minutes: Math.round((visit.endTime.getTime() - start) / MINUTE_MS),
    worker: mirror.member.displayName,
    priceCents: visit.flowkoOnlineVisit?.totalPriceCents ?? null,
  };
}

/** What /<slug>/odpoved shows, switched on or off; null = /<slug> is no booking page. */
export async function readCancelForm(db: FlowkoDb, slug: string): Promise<CancelFormPage | null> {
  if (!(await onlinePageExists(db, slug))) return null;
  const business = await db.flowkoBusiness.findUnique({
    where: { slug },
    select: { name: true, address: true, phone: true, privacyNoticeUrl: true, privacyNoticeText: true },
  });
  return business && { salon: publicSalon(business), privacyHref: privacyHrefOf(slug, business) };
}
