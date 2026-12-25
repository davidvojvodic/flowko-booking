// Flowko U40: the public requests for free times (getSchedule, isAvailable) answer for an event type of a person who is
// booked only by the business (a worker, reception, the owner of a team) and for a worker mirror exactly as for one that
// does not exist: same code, same message. The event type of an owner who works alone gives times as before.
import prismock from "@calcom/testing/lib/__mocks__/prisma";
import { addLoginMember, createBusiness } from "@calcom/features/flowkoBusiness/business";
import type { FlowkoDb } from "@calcom/features/flowkoBusiness/db";
import { ensureWorkerMirror } from "@calcom/features/flowkoBusiness/mirror";
import type { Prisma } from "@calcom/prisma/client";
import { FlowkoBusinessRole } from "@calcom/prisma/enums";
import {
  createBookingScenario,
  getDate,
  TestData,
  Timezones,
} from "@calcom/testing/lib/bookingScenario/bookingScenario";
import { beforeEach, describe, expect, it } from "vitest";
import { createCallerFactory } from "../../../trpc";
import { slotsRouter } from "./_router";

const OLGA = 101; // owner of a team
const ANA = 102; // worker
const ROK = 103; // reception
const SONJA = 104; // owner who works alone
const PEOPLE = [
  { id: OLGA, username: "olga" },
  { id: ANA, username: "ana" },
  { id: ROK, username: "rok" },
  { id: SONJA, username: "sonja" },
];
const MISSING = 987654;

const { dateString: day } = getDate({ dateIncrement: 1 });
const window = {
  startTime: `${day}T00:00:00.000Z`,
  endTime: `${day}T23:59:59.999Z`,
  timeZone: Timezones["+0:00"],
};

// An anonymous public booker: no session, only a request
const anonymous = () => createCallerFactory(slotsRouter)({ prisma: prismock, req: { cookies: {} } } as never);
const timesById = (eventTypeId: number) => anonymous().getSchedule({ ...window, eventTypeId });
const timesBySlug = (usernameList: string[], eventTypeSlug: string) =>
  anonymous().getSchedule({ ...window, usernameList, eventTypeSlug });
const quickCheck = (eventTypeId: number) =>
  anonymous().isAvailable({
    eventTypeId,
    slots: [{ utcStartIso: `${day}T09:00:00.000Z`, utcEndIso: `${day}T09:30:00.000Z` }],
  });

/** What a stranger gets back: the answer, or the refusal's code, status and message. */
async function answer(request: Promise<unknown>) {
  try {
    return await request;
  } catch (error) {
    const { code, message, cause } = error as {
      code: string;
      message: string;
      cause?: { statusCode?: number };
    };
    return { code, message, status: cause?.statusCode };
  }
}

const mirrors: Record<string, number> = {};

async function mirrorOf(userId: number): Promise<number> {
  const member = await prismock.flowkoBusinessMember.findUniqueOrThrow({
    where: { userId },
    select: { id: true },
  });
  const mirror = await ensureWorkerMirror(prismock as unknown as Prisma.TransactionClient, member.id);
  return mirror.eventTypeId;
}

beforeEach(async () => {
  await prismock.eventType.deleteMany();
  await prismock.user.deleteMany();
  await prismock.schedule.deleteMany();
  await prismock.flowkoWorkerMirror.deleteMany();
  await prismock.flowkoBusinessMember.deleteMany();
  await prismock.flowkoBusiness.deleteMany();
  await createBookingScenario({
    eventTypes: PEOPLE.map(({ id, username }) => ({
      id,
      slug: `posvet-${username}`,
      userId: id,
      slotInterval: 30,
      length: 30,
      users: [{ id }],
    })),
    users: PEOPLE.map(({ id, username }) => ({
      ...TestData.users.example,
      id,
      username,
      email: `${username}@example.com`,
      schedules: [TestData.schedules.IstWorkHours],
    })),
  });
  const db = prismock as unknown as FlowkoDb;
  const team = await createBusiness(db, {
    ownerUserId: OLGA,
    name: "Salon Olga",
    slug: "salon-olga",
    templateId: "hair-salon",
  });
  const alone = await createBusiness(db, {
    ownerUserId: SONJA,
    name: "Salon Sonja",
    slug: "salon-sonja",
    templateId: "hair-salon",
  });
  // Prismock does not apply @default([]) to scalar lists (test-only).
  for (const id of [team.businessId, alone.businessId])
    await prismock.flowkoBusiness.update({ where: { id }, data: { openHolidays: [] } });
  await addLoginMember(db, team.businessId, ANA, FlowkoBusinessRole.WORKER);
  await addLoginMember(db, team.businessId, ROK, FlowkoBusinessRole.STAFF);
  mirrors.ana = await mirrorOf(ANA);
  mirrors.sonja = await mirrorOf(SONJA);
});

describe("free times of a person who is booked only by the business (Flowko U40)", () => {
  it("getSchedule by id: as for a missing event type", async () => {
    const missing = await answer(timesById(MISSING));
    expect(missing).toMatchObject({ code: "NOT_FOUND" });
    for (const id of [OLGA, ANA, ROK, mirrors.ana, mirrors.sonja])
      expect(await answer(timesById(id)), `event type ${id}`).toEqual(missing);
  });

  it("getSchedule by username and slug: as for a missing slug of the same person", async () => {
    for (const username of ["olga", "ana", "rok"]) {
      const missing = await answer(timesBySlug([username], "ni-ga"));
      expect(missing).toMatchObject({ code: "NOT_FOUND" });
      expect(await answer(timesBySlug([username], `posvet-${username}`)), username).toEqual(missing);
    }
  });

  it("getSchedule for several people at once: as for people who do not exist", async () => {
    const missing = await answer(timesBySlug(["nihce", "nikogar"], "30"));
    expect(missing).toHaveProperty("code");
    expect(await answer(timesBySlug(["sonja", "olga"], "30"))).toEqual(missing);
    expect(await answer(timesBySlug(["ana", "sonja"], "30"))).toEqual(missing);
  });

  it("isAvailable: as for a missing event type", async () => {
    const missing = await answer(quickCheck(MISSING));
    expect(missing).toMatchObject({ message: "Event type not found", status: 404 });
    for (const id of [OLGA, ANA, ROK, mirrors.ana, mirrors.sonja])
      expect(await answer(quickCheck(id)), `event type ${id}`).toEqual(missing);
  });

  it("an owner who works alone gives times as before, by id and by slug", async () => {
    const byId = await timesById(SONJA);
    expect(byId.slots[day]?.length).toBeGreaterThan(0);
    expect(await timesBySlug(["sonja"], "posvet-sonja")).toEqual(byId);
    expect((await quickCheck(SONJA)).slots[0].status).toBe("available");
  });
});
