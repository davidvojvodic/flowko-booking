// Flowko U27: the "call the business" page and the helpers that decide when a Cal page sends a visitor there.
// A column worker of a business (and the hidden mirror event types the business writes on) is booked only by the
// business itself, so Cal's public pages for them (profile, event type, private link, reschedule) redirect to
// /poklicite/<business slug>. Flowko U40: the same for the owner of a team (the rule for Cal's screens,
// calScreensClosedFor), and a visit made on such a page earlier is moved by phone. The redirects stay temporary.
// Flowko U41: from there /poklicite/<slug> leads on to the booking page /<slug> when the business has one
// (hasOnlinePage), so the pages above and their embeds, which stay with the phone, need no rule of their own. Uses the
// global client (like calGuards.ts: the Cal call sites have no `db`) and reuses the mirror.ts lookups. Server only.
import {
  calMovingClosedFor,
  calScreensClosedFor,
  mirrorIdsOfUser,
  mirrorOfEventType,
} from "@calcom/features/flowkoBusiness/mirror";
import { onlinePageExists } from "@calcom/features/flowkoBusiness/onlinePage"; // Flowko U41
import { prisma } from "@calcom/prisma";

/** "/poklicite/<slug>", or "/poklicite/<slug>/embed" for the embed variant. */
export function callPagePath(businessSlug: string, embed: boolean): string {
  const base = `/poklicite/${businessSlug}`;
  return embed ? `${base}/embed` : base;
}

/**
 * The business slug for a WORKER or STAFF member (any status) and, since U40, for the owner of a team; null for an
 * owner who works alone and for a user in no business.
 */
export async function callPageForUser(userId: number): Promise<string | null> {
  const closed = await calScreensClosedFor(prisma, userId);
  return closed ? closed.businessSlug : null;
}

/** The business slug when this event type is a worker mirror, else null. */
export async function callPageForEventType(eventTypeId: number): Promise<string | null> {
  const mirror = await mirrorOfEventType(prisma, eventTypeId);
  if (!mirror) return null;
  const business = await prisma.flowkoBusiness.findUnique({
    where: { id: mirror.businessId },
    select: { slug: true },
  });
  return business ? business.slug : null;
}

/**
 * /[user]/[type]: the business slug when the user's own page is closed (any slug, callPageForUser), or when `slug` is
 * the slug of the user's own mirror event type (that of an owner who works alone). Must run BEFORE getPublicEvent: a
 * mirror is hidden and would 404 there instead of redirecting.
 */
export async function callPageForUserSlug(userId: number, slug: string): Promise<string | null> {
  const ofUser = await callPageForUser(userId);
  if (ofUser) return ofUser;
  const { eventTypeIds } = await mirrorIdsOfUser(prisma, userId);
  if (eventTypeIds.length === 0) return null;
  const mirrorType = await prisma.eventType.findFirst({
    where: { userId, slug, id: { in: eventTypeIds } },
    select: { id: true },
  });
  return mirrorType ? callPageForEventType(mirrorType.id) : null;
}

/** The business slug when only the business moves this visit (a business booking, or U40: see calMovingClosedFor). */
export async function callPageForBookingUid(uid: string): Promise<string | null> {
  const closed = await calMovingClosedFor(prisma, uid);
  return closed ? closed.businessSlug : null;
}

/** Flowko U41: does /<slug> show the business's booking page (switched off, it shows the phone there)? */
export async function hasOnlinePage(slug: string): Promise<boolean> {
  return onlinePageExists(prisma, slug);
}

/** What the call page shows: name, phone and address of the business. Never any customer data. */
export async function loadCallPageBusiness(
  slug: string
): Promise<{ name: string; phone: string | null; address: string | null } | null> {
  return prisma.flowkoBusiness.findUnique({
    where: { slug },
    select: { name: true, phone: true, address: true },
  });
}
