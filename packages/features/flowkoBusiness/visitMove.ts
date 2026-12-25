// Flowko U42: may the customer move this visit by the link now? One function answers it for the page, the free times,
// the save (once more, inside its transaction) and the mails, so none of them says something else. It starts from what
// the booking page offers at this moment. It never says which condition failed. Server only.
import type { MoveOverviewInput } from "@calcom/lib/flowkoBusiness/moveRequests";
import { isLateCancel } from "@calcom/lib/flowkoBusiness/onlineCancel";
import type { OnlineLimits } from "@calcom/lib/flowkoBusiness/onlineWindow";
import type { Ms } from "@calcom/lib/flowkoSalon";
import type { Prisma } from "@calcom/prisma/client";
import { BookingStatus, FlowkoBookingActionKind } from "@calcom/prisma/enums";
import { getBusinessAccess } from "./access";
import type { StepCopyRow } from "./bookingDay";
import type { FlowkoDb } from "./db";
import { readOnlineOffer } from "./onlineOffer";

const DAY_MS = 86_400_000;
/** So many times a customer may move one visit within 24 hours. */
const MOVES_A_DAY = 5;

/** A visit that may be moved, with all that a move needs. */
export type VisitToMove = {
  bookingId: number;
  businessId: number;
  timeZone: string;
  limits: OnlineLimits;
  worker: { memberId: number; userId: number };
  /** Where it stands now. */
  start: Ms;
  /** The owner's deadline: it can be moved until so many hours before its start. */
  deadlineHours: number;
  /** Its own steps, which it keeps. */
  rows: StepCopyRow[];
};

const visitSelect = {
  id: true,
  status: true,
  startTime: true,
  flowkoBookingSteps: {
    select: { index: true, kind: true, startTime: true, endTime: true, serviceId: true },
    orderBy: { index: "asc" },
  },
  eventType: {
    select: {
      flowkoWorkerMirror: {
        select: {
          memberId: true,
          business: { select: { slug: true, selfCancelHours: true } },
        },
      },
    },
  },
} satisfies Prisma.BookingSelect;

/** The visit behind the link if the customer may move it now, else null. */
export async function visitToMove(db: FlowkoDb, uid: string, now: Date): Promise<VisitToMove | null> {
  const visit = await db.booking.findUnique({ where: { uid }, select: visitSelect });
  const mirror = visit?.eventType?.flowkoWorkerMirror;
  if (!visit || !mirror || visit.status !== BookingStatus.ACCEPTED) return null;
  const start = visit.startTime.getTime();
  const { slug, selfCancelHours } = mirror.business;
  // Past the deadline is also: it has started.
  if (isLateCancel(start, now.getTime(), selfCancelHours)) return null;

  // A step without its service: the salon has removed that service since.
  const serviceIds = new Set<number>();
  for (const { serviceId } of visit.flowkoBookingSteps) {
    if (serviceId === null) return null;
    serviceIds.add(serviceId);
  }
  const offer = await readOnlineOffer(db, {
    slug,
    serviceIds: Array.from(serviceIds),
    workerId: mirror.memberId,
  });
  if (typeof offer === "string") return null;

  const moves = await db.flowkoBookingAction.count({
    where: {
      bookingId: visit.id,
      action: FlowkoBookingActionKind.RESCHEDULED,
      details: { path: ["by"], equals: "customer" },
      createdAt: { gt: new Date(now.getTime() - DAY_MS) },
    },
  });
  if (moves >= MOVES_A_DAY) return null;
  const [{ memberId, userId }] = offer.workers;
  return {
    bookingId: visit.id,
    businessId: offer.businessId,
    timeZone: offer.timeZone,
    limits: offer.limits,
    worker: { memberId, userId },
    start,
    deadlineHours: selfCancelHours,
    rows: visit.flowkoBookingSteps.map(({ index, kind, startTime, endTime }) => ({
      index,
      kind,
      startTime,
      endTime,
    })),
  };
}

/** Who asks: a customer, with or without a login of their own, or a member of the business. */
export type Asker = { sessionUserId: number | null };

/** A signed-in member of the business: visits are moved on the calendar, and nothing is answered behind the link. */
export async function isMember(
  db: FlowkoDb,
  sessionUserId: Asker["sessionUserId"],
  businessId: number
): Promise<boolean> {
  if (sessionUserId === null) return false;
  return (await getBusinessAccess(db, sessionUserId))?.businessId === businessId;
}

/** The visit the customer sees, if it still stands there and may be moved, else null. */
export async function visitAskedAbout(
  db: FlowkoDb,
  { uid, from, sessionUserId }: MoveOverviewInput & Asker,
  now: Date
): Promise<VisitToMove | null> {
  const visit = await visitToMove(db, uid, now);
  if (!visit || visit.start !== Date.parse(from)) return null;
  return (await isMember(db, sessionUserId, visit.businessId)) ? null : visit;
}
