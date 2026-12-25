// Flowko U41: the public read behind /<business>, the booking page of a team. A visitor is a stranger, so the answer is
// built field by field here and nowhere else (OnlinePage in packages/lib/flowkoBusiness/online.ts is all of it): the
// salon's name, address and phone, where its privacy notice is, its deadline for cancelling, the open services with length, price and the numbers of
// the workers who do them, the other services by name. Never an e-mail, a user id, a role or a reason. Server only.
import type {
  OnlinePage,
  OnlinePrivacyNotice,
  OnlineSalon,
  OnlineService,
} from "@calcom/lib/flowkoBusiness/online";
import { storedPriceCents } from "@calcom/lib/flowkoBusiness/price";
import { serviceStepsSchema } from "@calcom/lib/flowkoBusiness/schemas";
import { totalMinutes } from "@calcom/lib/flowkoSalon";
import type { Prisma } from "@calcom/prisma/client";
import { FlowkoBusinessRole, FlowkoMemberStatus } from "@calcom/prisma/enums";
import type { FlowkoDb } from "./db";
import { bookedByTheBusiness, bookedByTheBusinessSelect } from "./mirror";

/** The workers a customer can choose: ACTIVE, online, with a column on the calendar. */
const onlineWorkerWhere = {
  role: { in: [FlowkoBusinessRole.OWNER, FlowkoBusinessRole.WORKER] },
  status: FlowkoMemberStatus.ACTIVE,
  online: true,
} satisfies Prisma.FlowkoBusinessMemberWhereInput;

const pageSelect = { id: true, ...bookedByTheBusinessSelect } satisfies Prisma.FlowkoBusinessSelect;
type PageBusiness = Prisma.FlowkoBusinessGetPayload<{ select: typeof pageSelect }>;

/**
 * There is a page for a team, while it is switched on, and as long as one visit was made on it, so a customer with an
 * online visit never loses it.
 */
async function hasPage(db: FlowkoDb, business: PageBusiness): Promise<boolean> {
  if (bookedByTheBusiness(business)) return true;
  const visit = await db.flowkoOnlineVisit.findFirst({
    where: { businessId: business.id },
    select: { id: true },
  });
  return visit !== null;
}

/** Does /<slug> show anything? The call page and the old public pages lead there when it does. */
export async function onlinePageExists(db: FlowkoDb, slug: string): Promise<boolean> {
  const business = await db.flowkoBusiness.findUnique({ where: { slug }, select: pageSelect });
  return business !== null && (await hasPage(db, business));
}

const textOrNull = (value: string | null): string | null => value?.trim() || null;

/** What strangers may know about a salon. */
export function publicSalon(business: OnlineSalon): OnlineSalon {
  return {
    name: business.name,
    address: textOrNull(business.address),
    phone: textOrNull(business.phone),
  };
}

/** What /<slug> shows, or null: no such business, or one without a page (hasPage). */
export async function readOnlinePage(db: FlowkoDb, slug: string): Promise<OnlinePage | null> {
  const business = await db.flowkoBusiness.findUnique({
    where: { slug },
    select: {
      ...pageSelect,
      name: true,
      address: true,
      phone: true,
      privacyNoticeUrl: true,
      privacyNoticeText: true,
      selfCancelHours: true,
    },
  });
  if (!business || !(await hasPage(db, business))) return null;
  const salon = publicSalon(business);
  if (!business.onlinePageOn) return { on: false, salon };

  const [stored, workers] = await Promise.all([
    db.flowkoService.findMany({
      where: { businessId: business.id },
      select: { id: true, name: true, category: true, steps: true, priceCents: true, openOnline: true },
      orderBy: [{ position: "asc" }, { id: "asc" }],
    }),
    db.flowkoBusinessMember.findMany({
      where: { businessId: business.id, ...onlineWorkerWhere },
      select: { id: true, services: { select: { serviceId: true } } },
      orderBy: [{ position: "asc" }, { id: "asc" }],
    }),
  ]);
  const services: OnlineService[] = [];
  const closedServices: string[] = [];
  for (const row of stored) {
    const workerIds = workers.filter((w) => w.services.some((s) => s.serviceId === row.id)).map((w) => w.id);
    const steps = serviceStepsSchema.safeParse(row.steps);
    if (!row.openOnline || workerIds.length === 0 || !steps.success) {
      closedServices.push(row.name);
      continue;
    }
    services.push({
      id: row.id,
      name: row.name,
      category: row.category,
      minutes: totalMinutes(steps.data),
      priceCents: storedPriceCents(row.priceCents),
      workerIds,
    });
  }
  return {
    on: true,
    salon,
    privacyHref: privacyHrefOf(slug, business),
    cancelHours: business.selfCancelHours,
    services,
    closedServices,
  };
}

/** Where the salon's privacy notice is: its own link, or the page with its text; null = it has none. */
export function privacyHrefOf(
  slug: string,
  notice: { privacyNoticeUrl: string | null; privacyNoticeText: string | null }
): string | null {
  return notice.privacyNoticeUrl ?? (notice.privacyNoticeText === null ? null : `/${slug}/zasebnost`);
}

/** What /<slug>/zasebnost shows, or null: no page of the business, or no notice as a text. */
export async function readPrivacyNotice(db: FlowkoDb, slug: string): Promise<OnlinePrivacyNotice | null> {
  const business = await db.flowkoBusiness.findUnique({
    where: { slug },
    select: { ...pageSelect, name: true, address: true, privacyNoticeText: true },
  });
  if (!business || business.privacyNoticeText === null || !(await hasPage(db, business))) return null;
  return { name: business.name, address: textOrNull(business.address), text: business.privacyNoticeText };
}
