// @vitest-environment node
// Flowko U40: an owner sets up Cal's own screens while working alone, takes a second worker and is alone again. Real
// routes on a real Postgres: as a team every change is refused and nothing is deleted or altered; alone again, it is all
// there and can be changed. Runs only with VITEST_MODE=integration against the throwaway database.
import { createBusiness } from "@calcom/features/flowkoBusiness/business";
import { lockMember } from "@calcom/features/flowkoBusiness/lock";
import { addDeskWorker } from "@calcom/features/flowkoBusiness/workers";
import prisma from "@calcom/prisma";
import { beforeAll, describe, expect, it } from "vitest";
import { createCallerFactory } from "../../../trpc";
import { scheduleRouter } from "../availability/schedule/_router";
import { eventTypesRouter as eventTypesLightRouter } from "../eventTypes/_router";
import { eventTypesRouter as eventTypesHeavyRouter } from "../eventTypes/heavy/_router";
import { holidaysRouter } from "../holidays/_router";
import { oooRouter } from "../ooo/_router";

const RUN = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const NOW = new Date("2026-12-28T08:00:00Z");
const REFUSED = { code: "FORBIDDEN", message: "flowko_cal_screen" };
const weekdays = (from: string, to: string) => [
  [],
  ...Array.from({ length: 5 }, () => [
    { start: new Date(`1970-01-01T${from}:00Z`), end: new Date(`1970-01-01T${to}:00Z`) },
  ]),
  [],
];

let olga: number;
let eventTypeId: number;
let scheduleId: number;
let absence: string;
let reasonId: number;

const createSchedule = createCallerFactory(scheduleRouter);
const createEventTypes = createCallerFactory(eventTypesLightRouter);
const createEventTypesHeavy = createCallerFactory(eventTypesHeavyRouter);
const createOoo = createCallerFactory(oooRouter);
const createHolidays = createCallerFactory(holidaysRouter);

function as(userId: number) {
  const ctx = {
    prisma,
    session: { user: { id: userId }, upId: `usr-${userId}` },
  } as unknown as Parameters<typeof createSchedule>[0];
  return {
    schedule: createSchedule(ctx),
    eventTypes: createEventTypes(ctx),
    eventTypesHeavy: createEventTypesHeavy(ctx),
    ooo: createOoo(ctx),
    holidays: createHolidays(ctx),
  };
}

const absenceIn = (day: string) => ({
  dateRange: { startDate: new Date(`${day}T00:00:00Z`), endDate: new Date(`${day}T00:00:00Z`) },
  startDateOffset: 0,
  endDateOffset: 0,
  toTeamUserId: null,
  reasonId,
});

/** Everything the closed screens show of Olga, as the database has it. */
async function everythingOfOlga() {
  return {
    eventTypes: await prisma.eventType.findMany({ where: { userId: olga }, orderBy: { id: "asc" } }),
    schedules: await prisma.schedule.findMany({
      where: { userId: olga },
      include: { availability: { orderBy: { id: "asc" } } },
      orderBy: { id: "asc" },
    }),
    absences: await prisma.outOfOfficeEntry.findMany({ where: { userId: olga }, orderBy: { id: "asc" } }),
    holidays: await prisma.userHolidaySettings.findUnique({ where: { userId: olga } }),
    defaultSchedule: await prisma.user.findUnique({
      where: { id: olga },
      select: { defaultScheduleId: true, timeZone: true },
    }),
  };
}

beforeAll(async () => {
  const user = await prisma.user.create({
    data: {
      email: `olga-${RUN}@example.com`,
      username: `olga-${RUN}`,
      name: "Olga",
      completedOnboarding: true,
      timeZone: "Europe/Ljubljana",
    },
    select: { id: true },
  });
  olga = user.id;
  await createBusiness(prisma, {
    ownerUserId: olga,
    name: "Salon Olga",
    slug: `salon-olga-${RUN}`,
    templateId: "hair-salon",
  });
  const reason = await prisma.outOfOfficeReason.create({
    data: { emoji: "x", reason: `reason-${RUN}` },
    select: { id: true },
  });
  reasonId = reason.id;
});

describe("the owner's own screens, before, during and after a team (U40)", () => {
  it("alone: the event type, the hours, the absence and the holidays are the owner's to set", async () => {
    const me = as(olga);
    const { schedule } = await me.schedule.create({
      name: "Delovni čas",
      schedule: weekdays("09:00", "17:00"),
    });
    scheduleId = schedule.id;
    const { eventType } = await me.eventTypesHeavy.create({ title: "Posvet", slug: "posvet", length: 30 });
    eventTypeId = eventType.id;
    await me.eventTypesHeavy.update({ id: eventTypeId, title: "Posvet v živo", schedule: scheduleId });
    await me.ooo.outOfOfficeCreateOrUpdate(absenceIn("2027-02-08"));
    absence = (await prisma.outOfOfficeEntry.findFirstOrThrow({ where: { userId: olga } })).uuid;
    await prisma.userHolidaySettings.create({ data: { userId: olga, countryCode: "SI", disabledIds: [] } });

    const now = await everythingOfOlga();
    expect(now.eventTypes.map((e) => [e.title, e.scheduleId])).toEqual([["Posvet v živo", scheduleId]]);
    expect(now.absences).toHaveLength(1);
  });

  it("as a team every change is refused and nothing is touched; alone again it is all there and can be changed", async () => {
    const before = await everythingOfOlga();
    const { memberId } = await addDeskWorker(prisma, olga, { displayName: "Cene" });
    const me = as(olga);

    const changes: [string, () => Promise<unknown>][] = [
      ["a new event type", () => me.eventTypesHeavy.create({ title: "Drugo", slug: "drugo", length: 30 })],
      ["the event type", () => me.eventTypesHeavy.update({ id: eventTypeId, title: "Drugo" })],
      ["deleting it", () => me.eventTypes.delete({ id: eventTypeId })],
      ["the hours", () => me.schedule.update({ scheduleId, schedule: weekdays("10:00", "12:00") })],
      ["deleting the hours", () => me.schedule.delete({ scheduleId })],
      ["new hours", () => me.schedule.create({ name: "Drugo" })],
      ["a new absence", () => me.ooo.outOfOfficeCreateOrUpdate(absenceIn("2027-03-08"))],
      ["deleting the absence", () => me.ooo.outOfOfficeEntryDelete({ outOfOfficeUid: absence })],
      ["the holidays' country", () => me.holidays.updateSettings({ countryCode: null })],
      ["one holiday", () => me.holidays.toggleHoliday({ holidayId: "christmas", enabled: false })],
    ];
    for (const [name, change] of changes) {
      await expect(change(), name).rejects.toMatchObject(REFUSED);
    }
    expect(await everythingOfOlga()).toEqual(before);

    await lockMember({ db: prisma, disconnectGoogle: async () => "none" }, olga, memberId, NOW);
    expect(await everythingOfOlga()).toEqual(before);

    await me.eventTypesHeavy.update({ id: eventTypeId, title: "Posvet" });
    await me.schedule.update({ scheduleId, name: "Nov delovni čas" });
    await me.ooo.outOfOfficeEntryDelete({ outOfOfficeUid: absence });
    const after = await everythingOfOlga();
    expect(after.eventTypes.map((e) => e.title)).toEqual(["Posvet"]);
    expect(after.schedules.map((s) => s.name)).toContain("Nov delovni čas");
    expect(after.absences).toEqual([]);
  });
});
