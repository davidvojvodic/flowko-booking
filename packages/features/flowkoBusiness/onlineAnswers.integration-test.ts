// @vitest-environment node
// Flowko U41: the two public reads of the step „Čas“ on a real Postgres: the overview after the services and the starts
// of a day. Every answer is read by a strict list of the allowed fields, so a field added later fails here first.
// Google is a stub. Runs only with VITEST_MODE=integration against the throwaway database.
import prisma from "@calcom/prisma";
import { beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { answerOnlineDay, answerOnlineOverview } from "./onlineAnswers";
import type { AskGoogle } from "./onlineGoogle";
import {
  addWorker,
  at,
  iso,
  makeSalon,
  nothingInGoogle,
  openPage,
  type Person,
  place,
  type Salon,
  TZ,
} from "./onlineSalon.fixture";

const NOW = new Date("2027-02-10T05:00:00Z"); // Wed 06:00 in Ljubljana
const THU = "2027-02-11";

const refused = z.object({ code: z.enum(["off", "changed", "failed"]) }).strict();
const overviewAllowed = z.union([
  refused,
  z
    .object({
      code: z.literal("ok"),
      timeZone: z.string(),
      horizonDays: z.number(),
      firstDate: z.string(),
      lastDate: z.string(),
      workers: z.array(
        z
          .object({
            id: z.number(),
            name: z.string(),
            firstStart: z.string().nullable(),
            dates: z.array(z.string()),
          })
          .strict()
      ),
    })
    .strict(),
]);
const dayAllowed = z.union([
  refused,
  z.object({ code: z.literal("ok"), timeZone: z.string(), starts: z.array(z.string()) }).strict(),
]);

let count = 0;
let salon: Salon;
let ana: Person;
let bor: Person;

/** Ana 08:00 to 10:00 and Bor 09:00 to 11:00, every day; both do both services. */
beforeEach(async () => {
  count += 1;
  salon = await makeSalon(`Odgovori${count}`);
  ana = await addWorker(salon, "Ana", [{ from: "08:00", to: "10:00" }]);
  bor = await addWorker(salon, "Bor", [{ from: "09:00", to: "11:00" }]);
  await openPage(salon);
});

const settings = (data: {
  onlinePageOn?: boolean;
  onlineNoticeMinutes?: number;
  onlineHorizonDays?: number;
}) => prisma.flowkoBusiness.update({ where: { id: salon.id }, data, select: { id: true } });
const overview = async (serviceIds = [salon.services.cut], googleBusy: AskGoogle = nothingInGoogle) =>
  overviewAllowed.parse(
    await answerOnlineOverview(prisma, { slug: salon.slug, serviceIds }, NOW, { googleBusy })
  );
const day = async (
  over: { serviceIds?: number[]; workerId?: number | null; date?: string } = {},
  googleBusy: AskGoogle = nothingInGoogle
) =>
  dayAllowed.parse(
    await answerOnlineDay(
      prisma,
      { slug: salon.slug, serviceIds: [salon.services.cut], workerId: null, date: THU, ...over },
      NOW,
      { googleBusy }
    )
  );
const on = (...times: string[]) => times.map((time) => iso(THU, time));

describe("the overview", () => {
  it("each worker by name with the first free time and the free days, within the salon's own limits", async () => {
    await settings({ onlineHorizonDays: 14, onlineNoticeMinutes: 240 });
    await place([{ person: ana, start: at(THU, "08:00"), steps: [{ kind: "busy", minutes: 120 }] }]);
    const answer = await overview();
    if (answer.code !== "ok") throw new Error(answer.code);
    expect(answer).toMatchObject({
      timeZone: TZ,
      horizonDays: 14,
      firstDate: "2027-02-10",
      lastDate: "2027-02-24",
    });
    // 06:00 and four hours of notice: Ana's day is over by then, Bor still has 10:00 and later.
    expect(answer.workers.map(({ id, name, firstStart }) => ({ id, name, firstStart }))).toEqual([
      { id: ana.memberId, name: "Ana", firstStart: iso("2027-02-12", "08:00") },
      { id: bor.memberId, name: "Bor", firstStart: iso("2027-02-10", "10:00") },
    ]);
    expect(answer.workers.map((worker) => worker.dates.length)).toEqual([13, 15]);
  });

  const silentForAna: AskGoogle = async (userId) => {
    if (userId === ana.userId) throw new Error("no answer");
    return { busy: [], unavailable: false };
  };
  const withoutHours = (memberId: number) =>
    prisma.flowkoBusinessMember.update({ where: { id: memberId }, data: { usualWeek: {} } });

  it("a worker without a free time is in the list with no days", async () => {
    await withoutHours(bor.memberId);
    const answer = await overview();
    if (answer.code !== "ok") throw new Error(answer.code);
    expect(answer.workers.map((worker) => worker.name)).toEqual(["Ana", "Bor"]);
    expect(answer.workers[1]).toEqual({ id: bor.memberId, name: "Bor", firstStart: null, dates: [] });
  });

  it("one whose Google does not answer is not in the list while somebody else has a free time", async () => {
    const answer = await overview(undefined, silentForAna);
    expect(answer.code === "ok" && answer.workers.map((worker) => worker.name)).toEqual(["Bor"]);
  });

  it("nobody read has a free time and somebody could not be read: the times did not load", async () => {
    await withoutHours(bor.memberId);
    expect(await overview(undefined, silentForAna)).toEqual({ code: "failed" });
    // everybody read, nobody has a time: that is an answer
    await withoutHours(ana.memberId);
    const full = await overview();
    expect(full.code === "ok" && full.workers.map((worker) => worker.firstStart)).toEqual([null, null]);
  });

  it("nobody could be read: the times did not load, which is not the same as nothing free", async () => {
    const silent: AskGoogle = async () => ({ busy: [], unavailable: true });
    expect(await overview(undefined, silent)).toEqual({ code: "failed" });
  });

  it("only who does every chosen service and is online", async () => {
    await prisma.flowkoServiceWorker.deleteMany({
      where: { memberId: bor.memberId, serviceId: salon.services.colour },
    });
    const both = [salon.services.colour, salon.services.cut];
    const ids = async (serviceIds: number[]) => {
      const answer = await overview(serviceIds);
      return answer.code === "ok" ? answer.workers.map((worker) => worker.id) : answer.code;
    };
    expect(await ids(both)).toEqual([ana.memberId]);
    expect(await ids([salon.services.cut])).toEqual([ana.memberId, bor.memberId]);
    await prisma.flowkoBusinessMember.update({ where: { id: ana.memberId }, data: { online: false } });
    expect(await ids([salon.services.cut])).toEqual([bor.memberId]);
    expect(await ids(both)).toBe("changed");
  });

  it("a page that is off, a salon that does not exist and a service that is not open", async () => {
    const other = await makeSalon(`Drugi${count}`);
    await openPage(other);
    expect(await overview([other.services.cut])).toEqual({ code: "changed" });
    await prisma.flowkoService.update({ where: { id: salon.services.cut }, data: { openOnline: false } });
    expect(await overview()).toEqual({ code: "changed" });
    await settings({ onlinePageOn: false });
    expect(await overview([salon.services.colour])).toEqual({ code: "off" });
    expect(
      await answerOnlineOverview(prisma, { slug: "ni-ga", serviceIds: [1] }, NOW, {
        googleBusy: nothingInGoogle,
      })
    ).toEqual({ code: "off" });
  });
});

describe("the starts of a day", () => {
  it("of one worker, and of anyone with each time once", async () => {
    expect(await day({ workerId: ana.memberId })).toEqual({
      code: "ok",
      timeZone: TZ,
      starts: on("08:00", "08:15", "08:30", "08:45", "09:00", "09:15", "09:30"),
    });
    expect(await day()).toEqual({
      code: "ok",
      timeZone: TZ,
      starts: on(
        ...["08:00", "08:15", "08:30", "08:45", "09:00", "09:15", "09:30", "09:45"],
        ...["10:00", "10:15", "10:30"]
      ),
    });
  });

  it("a full day has no starts; a day that could not be read did not load", async () => {
    await place([{ person: ana, start: at(THU, "08:00"), steps: [{ kind: "busy", minutes: 120 }] }]);
    expect(await day({ workerId: ana.memberId })).toEqual({ code: "ok", timeZone: TZ, starts: [] });
    const silentForAna: AskGoogle = async (userId) => ({ busy: [], unavailable: userId === ana.userId });
    expect(await day({ workerId: ana.memberId }, silentForAna)).toEqual({ code: "failed" });
    // Anyone: Bor's times are still right, so they are shown.
    const anyone = await day({}, silentForAna);
    expect(anyone.code === "ok" && anyone.starts[0]).toBe(iso(THU, "09:00"));
    // Bor is full that day and Ana could not be read: it is not known that nothing is free.
    await place([{ person: bor, start: at(THU, "09:00"), steps: [{ kind: "busy", minutes: 120 }] }]);
    expect(await day({}, silentForAna)).toEqual({ code: "failed" });
    expect(await day()).toEqual({ code: "ok", timeZone: TZ, starts: [] });
  });

  it("a day beyond the horizon has no starts", async () => {
    await settings({ onlineHorizonDays: 14 });
    const last = await day({ date: "2027-02-24" });
    expect(last.code === "ok" && last.starts.length).toBe(11);
    expect(await day({ date: "2027-02-25" })).toEqual({ code: "ok", timeZone: TZ, starts: [] });
  });

  it("a worker who is offline, does not do the service or works in another salon is not offered any more", async () => {
    const other = await makeSalon(`Tretji${count}`);
    const cene = await addWorker(other, "Cene", [{ from: "08:00", to: "10:00" }]);
    await openPage(other);
    expect(await day({ workerId: cene.memberId })).toEqual({ code: "changed" });
    await prisma.flowkoServiceWorker.deleteMany({
      where: { memberId: bor.memberId, serviceId: salon.services.colour },
    });
    expect(await day({ workerId: bor.memberId, serviceIds: [salon.services.colour] })).toEqual({
      code: "changed",
    });
    await prisma.flowkoBusinessMember.update({ where: { id: bor.memberId }, data: { online: false } });
    expect(await day({ workerId: bor.memberId })).toEqual({ code: "changed" });
    await settings({ onlinePageOn: false });
    expect(await day()).toEqual({ code: "off" });
  });
});
