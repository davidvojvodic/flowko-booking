// Flowko U41: what a customer has chosen on the booking page, checked against what the page offers at this moment. It
// starts from readOnlinePage, so what is offered, what times are looked up for and what is saved are one and the same.
// Server only.
import { type OnlineService, visitOf } from "@calcom/lib/flowkoBusiness/online";
import type { OnlineLimits } from "@calcom/lib/flowkoBusiness/onlineWindow";
import type { FlowkoDb } from "./db";
import { readOnlinePage } from "./onlinePage";

export type OnlineOffer = {
  businessId: number;
  timeZone: string;
  address: string | null;
  limits: OnlineLimits;
  /** The chosen services in the order of the salon's list. */
  services: OnlineService[];
  /** The whole visit, waiting time included. */
  minutes: number;
  /** null = no total is shown, because a service has no price. */
  priceCents: number | null;
  /** Who may be chosen, in calendar order; never empty. Each does all of the services. */
  workers: Array<{ memberId: number; userId: number; name: string }>;
};
export type OnlineChoice = {
  slug: string;
  serviceIds: number[];
  /** null = „Kdorkoli“. */
  workerId: number | null;
};

/**
 * "off" = the page is off or gone; "changed" = a service is not open any more, the worker is not offered for it, or
 * nobody does all of them.
 */
export async function readOnlineOffer(
  db: FlowkoDb,
  { slug, serviceIds, workerId }: OnlineChoice
): Promise<OnlineOffer | "off" | "changed"> {
  const page = await readOnlinePage(db, slug);
  if (!page?.on) return "off";
  const { services, minutes, priceCents } = visitOf(page.services, serviceIds);
  if (services.length === 0 || services.length !== serviceIds.length) return "changed";

  const business = await db.flowkoBusiness.findUnique({
    where: { slug },
    select: { id: true, timeZone: true, address: true, onlineNoticeMinutes: true, onlineHorizonDays: true },
  });
  if (!business) return "off";
  const workerIds = services[0].workerIds.filter(
    (id) => (workerId === null || id === workerId) && services.every((s) => s.workerIds.includes(id))
  );
  const members = await db.flowkoBusinessMember.findMany({
    where: { id: { in: workerIds }, businessId: business.id },
    select: { id: true, userId: true, displayName: true },
    orderBy: [{ position: "asc" }, { id: "asc" }],
  });
  // A worker always has a user (U25 CHECK).
  const workers = members.flatMap(({ id, userId, displayName }) =>
    userId === null ? [] : [{ memberId: id, userId, name: displayName }]
  );
  if (workers.length === 0) return "changed";
  return {
    businessId: business.id,
    timeZone: business.timeZone,
    address: business.address,
    limits: { noticeMinutes: business.onlineNoticeMinutes, horizonDays: business.onlineHorizonDays },
    services,
    minutes,
    priceCents,
    workers,
  };
}
