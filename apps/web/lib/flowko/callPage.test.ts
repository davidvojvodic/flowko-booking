// Flowko U27: the call-the-business page's helpers and the branch each public Cal page runs before it books:
// /[user], /[user]/[type] (plain and embed), /d/[link]/[slug], /reschedule/[uid] and EventRepository.getPublicEvent.
// Business A (owner Olga, worker Ana, staff Rok, locked worker Dan); Ana and Olga have a mirror, Ana's carries a
// business booking, Olga's own event type a visit from before the team. Real helpers on prismock through the global
// client; everything else the pages call is mocked.
// Flowko U40: Olga has a team, so her pages lead to the call page as the workers' do. Sonja owns a business and works
// alone (reception and a locked colleague do not count), and hers work as before.
import prismock from "@calcom/testing/lib/__mocks__/prisma";
import "@calcom/prisma";
import type { Prisma } from "@calcom/prisma/client";
import { FlowkoBusinessRole, FlowkoMemberStatus } from "@calcom/prisma/enums";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  usersByName: {} as Record<string, Record<string, unknown>>,
  hashedLink: null as Record<string, unknown> | null,
  getPublicEvent: vi.fn(),
  buildEventUrlFromBooking: vi.fn(),
}));

vi.mock("@calcom/features/auth/lib/getServerSession", () => ({ getServerSession: vi.fn(async () => null) }));
vi.mock("@lib/handleOrgRedirect", () => ({
  handleOrgRedirect: vi.fn(async () => null),
  getRedirectWithOriginAndSearchString: vi.fn(async () => null),
}));
vi.mock("@calcom/features/users/repositories/UserRepository", () => ({
  UserRepository: class {
    async findUsersByUsername({ usernameList }: { usernameList: string[] }) {
      return usernameList.map((name) => mocks.usersByName[name]).filter(Boolean);
    }
    async findPlatformMembersByUsernames() {
      return [];
    }
    async enrichUserWithItsProfile({ user }: { user: unknown }) {
      return user;
    }
  },
}));
vi.mock("@calcom/features/eventtypes/lib/getEventTypesPublic", () => ({
  getEventTypesPublic: vi.fn(async () => []),
}));
vi.mock("@calcom/features/eventtypes/lib/getPublicEvent", () => ({ getPublicEvent: mocks.getPublicEvent }));
vi.mock("@calcom/features/profile/lib/hideBranding", () => ({
  shouldHideBrandingForUserEvent: vi.fn(() => false),
  shouldHideBrandingForTeamEvent: vi.fn(() => false),
}));
vi.mock("@calcom/features/bookings/lib/get-booking", () => ({
  getBookingForReschedule: vi.fn(async () => null),
  getBookingForSeatedEvent: vi.fn(async () => null),
  getMultipleDurationValue: vi.fn(() => 30),
}));
vi.mock("@calcom/features/hashedLink/lib/service/HashedLinkService", () => ({
  HashedLinkService: class {
    async validate() {}
    async findLinkWithDetails() {
      return mocks.hashedLink;
    }
  },
}));
vi.mock("@calcom/features/bookings/lib/buildEventUrlFromBooking", () => ({
  buildEventUrlFromBooking: mocks.buildEventUrlFromBooking,
}));
vi.mock("@calcom/features/bookings/lib/reschedule/determineReschedulePreventionRedirect", () => ({
  determineReschedulePreventionRedirect: vi.fn(() => null),
}));
vi.mock("@calcom/lib/server/maybeGetBookingUidFromSeat", () => ({
  maybeGetBookingUidFromSeat: vi.fn(async (_db: unknown, uid: string) => ({
    uid,
    seatReferenceUid: undefined,
    bookingSeat: null,
  })),
}));
vi.mock("@calcom/lib/markdownToSafeHTML", () => ({
  markdownToSafeHTML: (text: string | null) => text ?? "",
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`);
  },
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));

import { EventRepository } from "@calcom/features/eventtypes/repositories/EventRepository";
import { addLoginMember, createBusiness } from "@calcom/features/flowkoBusiness/business";
import type { FlowkoDb } from "@calcom/features/flowkoBusiness/db";
import { ensureWorkerMirror } from "@calcom/features/flowkoBusiness/mirror";
import withEmbedSsrAppDir from "app/WithEmbedSSR";
import type { GetServerSidePropsContext } from "next";
import { getServerSideProps as typeServerSideProps } from "../../server/lib/[user]/[type]/getServerSideProps";
import { getServerSideProps as userServerSideProps } from "../../server/lib/[user]/getServerSideProps";
import { getServerSideProps as privateLinkServerSideProps } from "../d/[link]/[slug]/getServerSideProps";
import { getServerSideProps as rescheduleServerSideProps } from "../reschedule/[uid]/getServerSideProps";
import {
  callPageForBookingUid,
  callPageForEventType,
  callPageForUser,
  callPageForUserSlug,
  callPagePath,
  hasOnlinePage,
  loadCallPageBusiness,
} from "./callPage";

const db = prismock as unknown as FlowkoDb;
const tx = prismock as unknown as Prisma.TransactionClient;
let seq = 0;

async function makeUser(name: string): Promise<{ id: number; username: string }> {
  seq += 1;
  const username = `${name.toLowerCase()}${seq}`;
  const user = await prismock.user.create({
    data: { email: `${username}@example.com`, username, name },
    select: { id: true },
  });
  mocks.usersByName[username] = {
    id: user.id,
    username,
    name,
    bio: null,
    avatarUrl: null,
    verified: false,
    allowSEOIndexing: true,
    profile: { organization: null, username, id: null, upId: `usr-${user.id}` },
  };
  return { id: user.id, username };
}

async function bookingOn(eventTypeId: number | null, userId: number): Promise<{ id: number; uid: string }> {
  seq += 1;
  return prismock.booking.create({
    data: {
      uid: `u27-call-booking-${seq}`,
      title: "Booking",
      startTime: new Date("2026-11-16T09:00:00Z"),
      endTime: new Date("2026-11-16T09:30:00Z"),
      eventTypeId,
      userId,
    },
    select: { id: true, uid: true },
  });
}

type Fixture = {
  slug: string;
  olga: { id: number; username: string };
  ana: { id: number; username: string };
  rok: { id: number; username: string };
  dan: { id: number; username: string };
  stranger: { id: number; username: string };
  sonja: { id: number; username: string };
  sonjaSlug: string;
  sonjaMirror: { eventTypeId: number; slug: string };
  sonjaOrdinary: { id: number; slug: string };
  sonjaVisit: { id: number; uid: string };
  anaMirror: { eventTypeId: number; slug: string };
  olgaMirror: { eventTypeId: number; slug: string };
  anaOrdinary: { id: number; slug: string };
  olgaOrdinary: { id: number; slug: string };
  business: { id: number; uid: string };
  oldVisit: { id: number; uid: string };
  oldVisitWithoutType: { id: number; uid: string };
};

async function mirrorSlugOf(eventTypeId: number): Promise<string> {
  const row = await prismock.eventType.findUnique({ where: { id: eventTypeId }, select: { slug: true } });
  return row?.slug ?? "";
}

/** Sonja's business: a mirror and an event type of her own, reception and a colleague who no longer works there. */
async function setUpOwnerAlone() {
  const sonja = await makeUser("Sonja");
  const sonjaSlug = `salon-alone-${seq}`;
  const { businessId } = await createBusiness(db, {
    ownerUserId: sonja.id,
    name: "Salon Sonja",
    slug: sonjaSlug,
    templateId: "hair-salon",
  });
  await prismock.flowkoBusiness.update({ where: { id: businessId }, data: { openHolidays: [] } });
  await addLoginMember(db, businessId, (await makeUser("Recepcija")).id, FlowkoBusinessRole.STAFF);
  const former = await addLoginMember(db, businessId, (await makeUser("Eva")).id, FlowkoBusinessRole.WORKER);
  await prismock.flowkoBusinessMember.update({
    where: { id: former.memberId },
    data: { status: FlowkoMemberStatus.LOCKED, lockedAt: new Date() },
  });
  const member = await prismock.flowkoBusinessMember.findUniqueOrThrow({
    where: { userId: sonja.id },
    select: { id: true },
  });
  const mirror = await ensureWorkerMirror(tx, member.id);
  const sonjaOrdinary = await prismock.eventType.create({
    data: { title: "Sonja ordinary", slug: `sonja-ordinary-${seq}`, length: 30, userId: sonja.id },
    select: { id: true, slug: true },
  });
  return {
    sonja,
    sonjaSlug,
    sonjaMirror: { eventTypeId: mirror.eventTypeId, slug: await mirrorSlugOf(mirror.eventTypeId) },
    sonjaOrdinary,
    sonjaVisit: await bookingOn(sonjaOrdinary.id, sonja.id),
  };
}

async function setUp(): Promise<Fixture> {
  const olga = await makeUser("Olga");
  const slug = `salon-call-${seq}`;
  const created = await createBusiness(db, {
    ownerUserId: olga.id,
    name: "Salon Call",
    slug,
    templateId: "hair-salon",
    phone: "+386 1 234 56 78",
    address: "Slovenska cesta 1, Ljubljana",
  });
  await prismock.flowkoBusiness.update({ where: { id: created.businessId }, data: { openHolidays: [] } });
  const ana = await makeUser("Ana");
  const rok = await makeUser("Rok");
  const dan = await makeUser("Dan");
  const stranger = await makeUser("Stranger");
  const anaMember = await addLoginMember(db, created.businessId, ana.id, FlowkoBusinessRole.WORKER);
  await addLoginMember(db, created.businessId, rok.id, FlowkoBusinessRole.STAFF);
  const danMember = await addLoginMember(db, created.businessId, dan.id, FlowkoBusinessRole.WORKER);
  await prismock.flowkoBusinessMember.update({
    where: { id: danMember.memberId },
    data: { status: FlowkoMemberStatus.LOCKED, lockedAt: new Date() },
  });
  const olgaMemberRow = await prismock.flowkoBusinessMember.findUnique({
    where: { userId: olga.id },
    select: { id: true },
  });

  const anaMirror = await ensureWorkerMirror(tx, anaMember.memberId);
  const olgaMirror = await ensureWorkerMirror(tx, olgaMemberRow!.id);
  const anaOrdinary = await prismock.eventType.create({
    data: { title: "Ana ordinary", slug: `ana-ordinary-${seq}`, length: 30, userId: ana.id },
    select: { id: true, slug: true },
  });
  const olgaOrdinary = await prismock.eventType.create({
    data: { title: "Olga ordinary", slug: `olga-ordinary-${seq}`, length: 30, userId: olga.id },
    select: { id: true, slug: true },
  });
  return {
    slug,
    olga,
    ana,
    rok,
    dan,
    stranger,
    anaMirror: { eventTypeId: anaMirror.eventTypeId, slug: await mirrorSlugOf(anaMirror.eventTypeId) },
    olgaMirror: { eventTypeId: olgaMirror.eventTypeId, slug: await mirrorSlugOf(olgaMirror.eventTypeId) },
    anaOrdinary,
    olgaOrdinary,
    business: await bookingOn(anaMirror.eventTypeId, ana.id),
    oldVisit: await bookingOn(olgaOrdinary.id, olga.id),
    oldVisitWithoutType: await bookingOn(null, olga.id),
    ...(await setUpOwnerAlone()),
  };
}

let f: Fixture;

beforeEach(async () => {
  mocks.getPublicEvent.mockReset();
  mocks.getPublicEvent.mockImplementation(
    async (_u: string, _s: string, _t: unknown, _o: unknown, _p: unknown, _f: unknown) => ({
      id: 4242,
      title: "Event",
      metadata: {},
      owner: null,
    })
  );
  mocks.buildEventUrlFromBooking.mockReset();
  mocks.hashedLink = null;
  f = await setUp();
});

const ctx = (params: Record<string, string>, query: Record<string, string> = {}) =>
  ({
    params,
    query: { ...params, ...query },
    req: { headers: {}, cookies: {} },
    res: { setHeader: vi.fn() },
  }) as unknown as GetServerSidePropsContext;

describe("callPagePath", () => {
  it("builds the page and the embed path", () => {
    expect(callPagePath("salon-a", false)).toBe("/poklicite/salon-a");
    expect(callPagePath("salon-a", true)).toBe("/poklicite/salon-a/embed");
  });
});

describe("call page helpers", () => {
  it("callPageForUser: worker, staff, locked worker and the owner of a team -> slug; an owner alone, a stranger -> null", async () => {
    expect(await callPageForUser(f.ana.id)).toBe(f.slug);
    expect(await callPageForUser(f.rok.id)).toBe(f.slug);
    expect(await callPageForUser(f.dan.id)).toBe(f.slug);
    expect(await callPageForUser(f.olga.id)).toBe(f.slug);
    expect(await callPageForUser(f.sonja.id)).toBeNull();
    expect(await callPageForUser(f.stranger.id)).toBeNull();
  });

  it("callPageForEventType: a mirror -> its business slug; an ordinary type, a missing id -> null", async () => {
    expect(await callPageForEventType(f.anaMirror.eventTypeId)).toBe(f.slug);
    expect(await callPageForEventType(f.olgaMirror.eventTypeId)).toBe(f.slug);
    expect(await callPageForEventType(f.olgaOrdinary.id)).toBeNull();
    expect(await callPageForEventType(987654)).toBeNull();
  });

  it("callPageForUserSlug: any slug of a worker and of the owner of a team, only the mirror's of an owner alone", async () => {
    expect(await callPageForUserSlug(f.ana.id, f.anaOrdinary.slug)).toBe(f.slug);
    expect(await callPageForUserSlug(f.ana.id, f.anaMirror.slug)).toBe(f.slug);
    expect(await callPageForUserSlug(f.olga.id, f.olgaMirror.slug)).toBe(f.slug);
    expect(await callPageForUserSlug(f.olga.id, f.olgaOrdinary.slug)).toBe(f.slug);
    expect(await callPageForUserSlug(f.sonja.id, f.sonjaMirror.slug)).toBe(f.sonjaSlug);
    expect(await callPageForUserSlug(f.sonja.id, f.sonjaOrdinary.slug)).toBeNull();
    expect(await callPageForUserSlug(f.sonja.id, f.anaMirror.slug)).toBeNull();
    expect(await callPageForUserSlug(f.stranger.id, f.olgaMirror.slug)).toBeNull();
  });

  it("callPageForBookingUid: a business booking, a visit from before the team -> slug; an owner's alone, an unknown uid -> null", async () => {
    expect(await callPageForBookingUid(f.business.uid)).toBe(f.slug);
    expect(await callPageForBookingUid(f.oldVisit.uid)).toBe(f.slug);
    expect(await callPageForBookingUid(f.oldVisitWithoutType.uid)).toBe(f.slug);
    expect(await callPageForBookingUid(f.sonjaVisit.uid)).toBeNull();
    expect(await callPageForBookingUid("no-such-uid")).toBeNull();
  });

  it("loadCallPageBusiness: name, phone and address of the business; unknown slug -> null", async () => {
    expect(await loadCallPageBusiness(f.slug)).toEqual({
      name: "Salon Call",
      phone: "+386 1 234 56 78",
      address: "Slovenska cesta 1, Ljubljana",
    });
    expect(await loadCallPageBusiness("no-such-business")).toBeNull();
  });
});

// Flowko U41: the call page leads on to /<slug> only when something is there, and /<slug> never leads back.
describe("the booking page behind the call page (U41)", () => {
  it("is there for a team, on or off; for an owner alone only while it is on", async () => {
    expect(await hasOnlinePage(f.slug)).toBe(true);
    expect(await hasOnlinePage(f.sonjaSlug)).toBe(false);
    await prismock.flowkoBusiness.update({ where: { slug: f.sonjaSlug }, data: { onlinePageOn: true } });
    expect(await hasOnlinePage(f.sonjaSlug)).toBe(true);
    expect(await hasOnlinePage("no-such-business")).toBe(false);
  });

  it("a business name is no username: the older page and its embed answer not found there", async () => {
    expect(await userServerSideProps(ctx({ user: f.slug }))).toEqual({ notFound: true });
    const embedded = withEmbedSsrAppDir(userServerSideProps as never);
    await expect(embedded(ctx({ user: f.slug }, { embed: "ns" }))).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("with the page on, the pages of an owner alone go on leading there", async () => {
    await prismock.flowkoBusiness.update({ where: { slug: f.sonjaSlug }, data: { onlinePageOn: true } });
    const dest = { redirect: { permanent: false, destination: `/poklicite/${f.sonjaSlug}` } };
    expect(await userServerSideProps(ctx({ user: f.sonja.username }))).toEqual(dest);
    const type = f.sonjaOrdinary.slug;
    expect(await typeServerSideProps(ctx({ user: f.sonja.username, type }))).toEqual(dest);
  });
});

describe("/[user]", () => {
  it("redirects a worker's profile and that of the owner of a team; an owner's alone is unchanged", async () => {
    const worker = await userServerSideProps(ctx({ user: f.ana.username }));
    expect(worker).toEqual({ redirect: { permanent: false, destination: `/poklicite/${f.slug}` } });
    const staff = await userServerSideProps(ctx({ user: f.rok.username }));
    expect(staff).toEqual({ redirect: { permanent: false, destination: `/poklicite/${f.slug}` } });
    const owner = await userServerSideProps(ctx({ user: f.olga.username }));
    expect(owner).toEqual({ redirect: { permanent: false, destination: `/poklicite/${f.slug}` } });
    const ownerAlone = await userServerSideProps(ctx({ user: f.sonja.username }));
    expect(ownerAlone).toHaveProperty("props");
    const stranger = await userServerSideProps(ctx({ user: f.stranger.username }));
    expect(stranger).toHaveProperty("props");
  });

  it("the embed variant ends in /poklicite/<slug>/embed, not a doubled /embed", async () => {
    const embedded = withEmbedSsrAppDir(userServerSideProps as never);
    for (const person of [f.ana, f.olga]) {
      await expect(
        embedded(ctx({ user: person.username }, { embed: "ns", layout: "month_view" }))
      ).rejects.toThrow(`NEXT_REDIRECT /poklicite/${f.slug}/embed?layout=month_view&embed=ns`);
    }
    expect(await embedded(ctx({ user: f.sonja.username }, { embed: "ns" }))).toHaveProperty("isEmbed", true);
  });
});

describe("/[user]/[type]", () => {
  it("redirects every slug of the owner of a team, also with a visit to move in the address", async () => {
    const dest = { redirect: { permanent: false, destination: `/poklicite/${f.slug}` } };
    const { username } = f.olga;
    expect(await typeServerSideProps(ctx({ user: username, type: f.olgaOrdinary.slug }))).toEqual(dest);
    expect(await typeServerSideProps(ctx({ user: username, type: f.olgaMirror.slug }))).toEqual(dest);
    const moving = { rescheduleUid: f.oldVisit.uid };
    expect(await typeServerSideProps(ctx({ user: username, type: f.olgaOrdinary.slug }, moving))).toEqual(
      dest
    );
    expect(mocks.getPublicEvent).not.toHaveBeenCalled();
  });

  it("redirects an owner's mirror slug before getPublicEvent runs; the ordinary slug of an owner alone is unchanged", async () => {
    const mirror = await typeServerSideProps(ctx({ user: f.sonja.username, type: f.sonjaMirror.slug }));
    expect(mirror).toEqual({ redirect: { permanent: false, destination: `/poklicite/${f.sonjaSlug}` } });
    expect(mocks.getPublicEvent).not.toHaveBeenCalled();

    const ordinary = await typeServerSideProps(ctx({ user: f.sonja.username, type: f.sonjaOrdinary.slug }));
    expect(ordinary).toHaveProperty("props");
    expect(mocks.getPublicEvent).toHaveBeenCalledTimes(1);
  });

  it("redirects a worker's ordinary slug and mirror slug", async () => {
    const dest = { redirect: { permanent: false, destination: `/poklicite/${f.slug}` } };
    expect(await typeServerSideProps(ctx({ user: f.ana.username, type: f.anaOrdinary.slug }))).toEqual(dest);
    expect(await typeServerSideProps(ctx({ user: f.ana.username, type: f.anaMirror.slug }))).toEqual(dest);
    expect(await typeServerSideProps(ctx({ user: f.dan.username, type: "anything" }))).toEqual(dest);
    expect(mocks.getPublicEvent).not.toHaveBeenCalled();
  });

  it("a dynamic group with a worker or the owner of a team in it redirects too", async () => {
    for (const person of [f.ana, f.olga]) {
      const result = await typeServerSideProps(
        ctx({ user: `${f.stranger.username}+${person.username}`, type: "dynamic" })
      );
      expect(result).toEqual({ redirect: { permanent: false, destination: `/poklicite/${f.slug}` } });
    }
    expect(mocks.getPublicEvent).not.toHaveBeenCalled();
  });

  it("the embed variant ends in /poklicite/<slug>/embed, not a doubled /embed", async () => {
    const embedded = withEmbedSsrAppDir(typeServerSideProps as never);
    for (const type of [f.olgaMirror.slug, f.olgaOrdinary.slug]) {
      await expect(
        embedded(ctx({ user: f.olga.username, type }, { embed: "ns", layout: "month_view" }))
      ).rejects.toThrow(`NEXT_REDIRECT /poklicite/${f.slug}/embed?layout=month_view&embed=ns`);
    }
  });
});

describe("/d/[link]/[slug]", () => {
  function linkFor(eventTypeId: number, userId: number | null) {
    return {
      link: "abc123",
      eventTypeId,
      eventType: { userId, team: null, users: [{ username: "x", profiles: [] }] },
    };
  }

  it("redirects a private link on a mirror and on an ordinary type of a worker or of the owner of a team", async () => {
    const dest = { redirect: { permanent: false, destination: `/poklicite/${f.slug}` } };
    mocks.hashedLink = linkFor(f.anaMirror.eventTypeId, f.ana.id);
    expect(await privateLinkServerSideProps(ctx({ link: "abc123", slug: "x" }))).toEqual(dest);
    mocks.hashedLink = linkFor(f.anaOrdinary.id, f.ana.id);
    expect(await privateLinkServerSideProps(ctx({ link: "abc123", slug: "x" }))).toEqual(dest);
    mocks.hashedLink = linkFor(f.olgaOrdinary.id, f.olga.id);
    expect(await privateLinkServerSideProps(ctx({ link: "abc123", slug: "x" }))).toEqual(dest);
    expect(mocks.getPublicEvent).not.toHaveBeenCalled();
  });

  it("leaves a private link on the ordinary type of an owner alone unchanged", async () => {
    mocks.hashedLink = linkFor(f.sonjaOrdinary.id, f.sonja.id);
    mocks.usersByName.x = mocks.usersByName[f.sonja.username];
    const result = await privateLinkServerSideProps(ctx({ link: "abc123", slug: "x" }));
    expect(result).toHaveProperty("props");
  });
});

describe("/reschedule/[uid]", () => {
  it("redirects a business booking to the call page before buildEventUrlFromBooking (which throws for a desk-only organizer)", async () => {
    mocks.buildEventUrlFromBooking.mockRejectedValue(new Error("desk-only organizer"));
    const result = await rescheduleServerSideProps(ctx({ uid: f.business.uid }, { uid: f.business.uid }));
    expect(result).toEqual({ redirect: { permanent: false, destination: `/poklicite/${f.slug}` } });
    expect(mocks.buildEventUrlFromBooking).not.toHaveBeenCalled();
  });

  it("redirects a visit from before the team, with or without its event type, and its embed", async () => {
    for (const { uid } of [f.oldVisit, f.oldVisitWithoutType]) {
      const result = await rescheduleServerSideProps(ctx({ uid }, { uid }));
      expect(result).toEqual({ redirect: { permanent: false, destination: `/poklicite/${f.slug}` } });
    }
    const embedded = withEmbedSsrAppDir(rescheduleServerSideProps as never);
    const { uid } = f.oldVisit;
    await expect(embedded(ctx({ uid }, { uid, embed: "ns" }))).rejects.toThrow(
      `NEXT_REDIRECT /poklicite/${f.slug}/embed`
    );
    expect(mocks.buildEventUrlFromBooking).not.toHaveBeenCalled();
  });

  it("the visit of an owner alone still builds the event URL", async () => {
    mocks.buildEventUrlFromBooking.mockResolvedValue("/sonja/ordinary");
    const result = await rescheduleServerSideProps(ctx({ uid: f.sonjaVisit.uid }, { uid: f.sonjaVisit.uid }));
    expect(mocks.buildEventUrlFromBooking).toHaveBeenCalled();
    expect(result).toHaveProperty("redirect.destination");
    expect((result as { redirect: { destination: string } }).redirect.destination).toContain(
      "/sonja/ordinary"
    );
  });
});

describe("EventRepository.getPublicEvent", () => {
  const input = (username: string, eventSlug: string) => ({
    username,
    eventSlug,
    org: null,
    fromRedirectOfNonOrgLink: false,
  });

  const ask = (person: { id: number; username: string }, type: { id: number; slug: string }) => {
    mocks.getPublicEvent.mockResolvedValueOnce({ id: type.id, title: type.slug, owner: { id: person.id } });
    return EventRepository.getPublicEvent(input(person.username, type.slug));
  };

  it("returns null, as for a missing one, for a mirror and for an event type of a worker or the owner of a team", async () => {
    mocks.getPublicEvent.mockResolvedValueOnce(null);
    expect(await EventRepository.getPublicEvent(input(f.sonja.username, "none"))).toBeNull();
    const { eventTypeId: id, slug } = f.sonjaMirror;
    expect(await ask(f.sonja, { id, slug })).toBeNull();
    expect(await ask(f.ana, f.anaOrdinary)).toBeNull();
    expect(await ask(f.olga, f.olgaOrdinary)).toBeNull();
  });

  it("returns the event type of an owner who works alone", async () => {
    expect(await ask(f.sonja, f.sonjaOrdinary)).toEqual({
      id: f.sonjaOrdinary.id,
      title: f.sonjaOrdinary.slug,
      owner: { id: f.sonja.id },
    });
  });
});
