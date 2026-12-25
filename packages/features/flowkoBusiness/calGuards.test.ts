// Flowko U27: the guards Cal's booking paths call (G1, G2), on prismock through the global client. Business A
// (owner Olga, worker Ana, staff Rok, locked worker Dan); Ana's mirror carries one business booking, Olga's own
// event type a visit from before the team. Flowko U40: Olga has a team, so her event types follow the workers'; Sonja
// owns a business and works alone.
import prismock from "@calcom/testing/lib/__mocks__/prisma";
import "@calcom/prisma";
import { HttpError } from "@calcom/lib/http-error";
import { FlowkoBusinessRole, FlowkoMemberStatus } from "@calcom/prisma/enums";
import type { Prisma } from "@calcom/prisma/client";
import { TRPCError } from "@trpc/server";
import { beforeEach, describe, expect, it } from "vitest";
import { addLoginMember, createBusiness } from "./business";
import {
  assertNotBusinessBooking,
  assertNotBusinessBookingTrpc,
  assertOpenForCalBooking,
  assertOpenForCalMoving,
  assertOpenForCalMovingTrpc,
  FLOWKO_BUSINESS_BOOKING,
} from "./calGuards";
import type { FlowkoDb } from "./db";
import { ensureWorkerMirror } from "./mirror";

const db = prismock as unknown as FlowkoDb;
const tx = prismock as unknown as Prisma.TransactionClient;
let seq = 0;

async function makeUser(name: string): Promise<number> {
  seq += 1;
  const user = await prismock.user.create({
    data: { email: `${name.toLowerCase()}${seq}@example.com`, username: `${name.toLowerCase()}${seq}`, name },
    select: { id: true },
  });
  return user.id;
}

async function bookingOn(eventTypeId: number, userId: number): Promise<{ id: number; uid: string }> {
  seq += 1;
  return prismock.booking.create({
    data: {
      uid: `u27-guard-booking-${seq}`,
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
  users: { olga: number; ana: number; rok: number; dan: number; stranger: number; sonja: number };
  mirrorEventTypeId: number;
  ownEventTypeId: number;
  sonjaEventTypeId: number;
  business: { id: number; uid: string };
  oldVisit: { id: number; uid: string };
  sonjaVisit: { id: number; uid: string };
};

async function setUp(): Promise<Fixture> {
  const olga = await makeUser("Olga");
  const created = await createBusiness(db, {
    ownerUserId: olga,
    name: "Salon A",
    slug: `salon-a-${seq}`,
    templateId: "hair-salon",
  });
  // Prismock does not apply @default([]) to scalar lists (test-only).
  await prismock.flowkoBusiness.update({ where: { id: created.businessId }, data: { openHolidays: [] } });
  const ana = await makeUser("Ana");
  const rok = await makeUser("Rok");
  const dan = await makeUser("Dan");
  const stranger = await makeUser("Stranger");
  const anaMember = await addLoginMember(db, created.businessId, ana, FlowkoBusinessRole.WORKER);
  await addLoginMember(db, created.businessId, rok, FlowkoBusinessRole.STAFF);
  const danMember = await addLoginMember(db, created.businessId, dan, FlowkoBusinessRole.WORKER);
  await prismock.flowkoBusinessMember.update({
    where: { id: danMember.memberId },
    data: { status: FlowkoMemberStatus.LOCKED, lockedAt: new Date() },
  });

  const mirror = await ensureWorkerMirror(tx, anaMember.memberId);
  const own = await prismock.eventType.create({
    data: { title: "Posvet", slug: `posvet-${seq}`, length: 30, userId: olga },
    select: { id: true },
  });

  const sonja = await makeUser("Sonja");
  const alone = await createBusiness(db, {
    ownerUserId: sonja,
    name: "Salon Sonja",
    slug: `salon-sonja-${seq}`,
    templateId: "hair-salon",
  });
  await prismock.flowkoBusiness.update({ where: { id: alone.businessId }, data: { openHolidays: [] } });
  const sonjas = await prismock.eventType.create({
    data: { title: "Posvet", slug: `posvet-${seq}`, length: 30, userId: sonja },
    select: { id: true },
  });
  return {
    users: { olga, ana, rok, dan, stranger, sonja },
    mirrorEventTypeId: mirror.eventTypeId,
    ownEventTypeId: own.id,
    sonjaEventTypeId: sonjas.id,
    business: await bookingOn(mirror.eventTypeId, ana),
    oldVisit: await bookingOn(own.id, olga),
    sonjaVisit: await bookingOn(sonjas.id, sonja),
  };
}

/** "ok", "http:<status>:<message>" or "trpc:<code>:<message>"; any other error fails the test. */
async function outcome(promise: Promise<void>): Promise<string> {
  try {
    await promise;
    return "ok";
  } catch (e) {
    if (e instanceof HttpError) return `http:${e.statusCode}:${e.message}`;
    if (e instanceof TRPCError) return `trpc:${e.code}:${e.message}`;
    throw e;
  }
}

let f: Fixture;

beforeEach(async () => {
  f = await setUp();
});

describe("calGuards", () => {
  it("names the refusal flowko_business_booking", () => {
    expect(FLOWKO_BUSINESS_BOOKING).toBe("flowko_business_booking");
  });

  it("assertOpenForCalBooking refuses a mirror, whoever owns it, with HttpError 400", async () => {
    const refused = "http:400:flowko_business_booking";
    const mirror = { id: f.mirrorEventTypeId };
    expect(await outcome(assertOpenForCalBooking({ ...mirror, userId: f.users.ana }))).toBe(refused);
    expect(await outcome(assertOpenForCalBooking({ ...mirror, userId: f.users.sonja }))).toBe(refused);
    expect(await outcome(assertOpenForCalBooking({ ...mirror, userId: null }))).toBe(refused);
  });

  it("assertOpenForCalBooking refuses an event type of a worker, reception (locked too) and the owner of a team, not of an owner alone", async () => {
    const refused = "http:400:flowko_business_booking";
    const ofUser = (userId: number | null) =>
      outcome(assertOpenForCalBooking({ id: f.sonjaEventTypeId, userId }));
    expect(await ofUser(f.users.ana)).toBe(refused);
    expect(await ofUser(f.users.rok)).toBe(refused);
    expect(await ofUser(f.users.dan)).toBe(refused);
    expect(await ofUser(f.users.olga)).toBe(refused);
    expect(await ofUser(f.users.sonja)).toBe("ok");
    expect(await ofUser(f.users.stranger)).toBe("ok");
    expect(await ofUser(null)).toBe("ok");
  });

  it("moving is refused for a business booking and for a visit from before the team, not for an owner alone", async () => {
    for (const { uid } of [f.business, f.oldVisit]) {
      expect(await outcome(assertOpenForCalMoving(uid))).toBe("http:400:flowko_business_booking");
      expect(await outcome(assertOpenForCalMovingTrpc(uid))).toBe("trpc:FORBIDDEN:flowko_business_booking");
    }
    for (const uid of [f.sonjaVisit.uid, "no-such-uid"]) {
      expect(await outcome(assertOpenForCalMoving(uid))).toBe("ok");
      expect(await outcome(assertOpenForCalMovingTrpc(uid))).toBe("ok");
    }
  });

  it("assertNotBusinessBooking refuses a business booking by id or uid with HttpError 400", async () => {
    const refused = "http:400:flowko_business_booking";
    expect(await outcome(assertNotBusinessBooking({ id: f.business.id }))).toBe(refused);
    expect(await outcome(assertNotBusinessBooking({ uid: f.business.uid }))).toBe(refused);
    expect(await outcome(assertNotBusinessBooking({ id: f.oldVisit.id, uid: f.business.uid }))).toBe(refused);
    expect(await outcome(assertNotBusinessBooking({ id: f.oldVisit.id }))).toBe("ok");
    expect(await outcome(assertNotBusinessBooking({ uid: f.oldVisit.uid }))).toBe("ok");
    expect(await outcome(assertNotBusinessBooking({ uid: "no-such-uid" }))).toBe("ok");
    expect(await outcome(assertNotBusinessBooking({ id: 987654 }))).toBe("ok");
    expect(await outcome(assertNotBusinessBooking({}))).toBe("ok");
  });

  it("assertNotBusinessBookingTrpc refuses a business booking with TRPCError FORBIDDEN", async () => {
    const refused = "trpc:FORBIDDEN:flowko_business_booking";
    expect(await outcome(assertNotBusinessBookingTrpc({ id: f.business.id }))).toBe(refused);
    expect(await outcome(assertNotBusinessBookingTrpc({ uid: f.business.uid }))).toBe(refused);
    expect(await outcome(assertNotBusinessBookingTrpc({ id: f.oldVisit.id }))).toBe("ok");
    expect(await outcome(assertNotBusinessBookingTrpc({ uid: f.oldVisit.uid }))).toBe("ok");
    expect(await outcome(assertNotBusinessBookingTrpc({}))).toBe("ok");
  });
});
