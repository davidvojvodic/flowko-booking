// @vitest-environment node
// Flowko U42: the two public reads with which a customer looks for another time for a visit, on a real Postgres: the free
// days and the starts of one day. Every answer is read by a strict list of the allowed fields, so a field added later
// fails here first. Whether the visit may be moved at all is in visitMove.integration-test.ts. Google is a stub. Runs
// only with VITEST_MODE=integration against the throwaway database.
import prisma from "@calcom/prisma";
import { beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { moveBusinessBooking } from "./bookingChange";
import { createBusinessBooking } from "./bookingWriter";
import { answerMoveDay, answerMoveOverview } from "./moveAnswers";
import type { AskGoogle } from "./onlineGoogle";
import {
  addWorker,
  at,
  clock,
  iso,
  makeSalon,
  nothingInGoogle,
  openPage,
  type Person,
  place,
  realUser,
  type Salon,
  TZ,
} from "./onlineSalon.fixture";

const NOW = new Date("2027-02-10T05:00:00Z"); // Wed 06:00 in Ljubljana
const FRI = "2027-02-12";
const SAT = "2027-02-13";
/** All days that can be booked: today and 14 more. */
const DAYS = Array.from({ length: 15 }, (_, i) => `2027-02-${10 + i}`);
const LAST = "2027-02-24";

const refused = z.object({ code: z.enum(["changed", "failed"]) }).strict();
const overviewAllowed = z.union([
  refused,
  z
    .object({
      code: z.literal("ok"),
      timeZone: z.string(),
      firstDate: z.string(),
      lastDate: z.string(),
      dates: z.array(z.string()),
    })
    .strict(),
]);
const dayAllowed = z.union([
  refused,
  z.object({ code: z.literal("ok"), starts: z.array(z.string()) }).strict(),
]);

let count = 0;
let salon: Salon;
let ana: Person;
let visit: { bookingId: number; uid: string };

/** A visit with Ana, who works 08:00 to 12:00 every day, on Friday at 09:00 (colour: 30 + 40 waiting + 30 minutes). */
beforeEach(async () => {
  count += 1;
  salon = await makeSalon(`Izbira${count}`);
  ana = await addWorker(salon, "Ana", [{ from: "08:00", to: "12:00" }]);
  await openPage(salon);
  await prisma.flowkoBusiness.update({
    where: { id: salon.id },
    data: { selfCancelHours: 24, onlineNoticeMinutes: 120, onlineHorizonDays: 14 },
  });
  visit = await written(FRI, "09:00");
});

const quiet = { googleBusy: nothingInGoogle, sendMails: false, syncGoogle: async () => undefined };
async function written(date: string, time: string): Promise<{ bookingId: number; uid: string }> {
  const saved = await createBusinessBooking(
    prisma,
    salon.ownerUserId,
    {
      workerMemberId: ana.memberId,
      serviceIds: [salon.services.colour],
      start: new Date(at(date, time)),
      customer: { name: "Katja Zupan", email: "katja@example.com", phone: "041 222 333" },
      confirmOverride: false,
    },
    NOW,
    quiet
  );
  if (saved.status !== "created") throw new Error(saved.status);
  return saved;
}

type Asked = { uid?: string; from?: string; sessionUserId?: number | null };
const asking = (over: Asked) => ({ uid: visit.uid, from: iso(FRI, "09:00"), sessionUserId: null, ...over });
const overview = async (over: Asked = {}, googleBusy: AskGoogle = nothingInGoogle, now = NOW) =>
  overviewAllowed.parse(await answerMoveOverview(prisma, asking(over), now, { googleBusy }));
const day = async (
  date = FRI,
  over: Asked = {},
  googleBusy: AskGoogle = nothingInGoogle
): Promise<z.infer<typeof refused>["code"] | string[]> => {
  const answer = dayAllowed.parse(
    await answerMoveDay(prisma, { ...asking(over), date }, NOW, { googleBusy })
  );
  return answer.code === "ok" ? answer.starts.map(clock) : answer.code;
};
/** Ana is busy with something else on these days, from morning to noon. */
const fullOn = (...dates: string[]) =>
  place(
    dates.map((date) => ({
      person: ana,
      start: at(date, "08:00"),
      steps: [{ kind: "busy" as const, minutes: 240 }],
    }))
  );

describe("the days on which a visit could be (U42)", () => {
  it("the free days of its own worker, within the salon's notice and horizon", async () => {
    await addWorker(salon, "Bor", [{ from: "08:00", to: "12:00" }]);
    await fullOn(SAT);
    expect(await overview()).toEqual({
      code: "ok",
      timeZone: TZ,
      firstDate: "2027-02-10",
      lastDate: LAST,
      dates: DAYS.filter((date) => date !== SAT),
    });
    // The last start of a day is 10:15; two hours of notice before it Wednesday is over.
    const late = await overview({}, nothingInGoogle, new Date(at("2027-02-10", "08:16")));
    expect(late.code === "ok" && late.dates[0]).toBe("2027-02-11");
  });

  it("a visit beyond the horizon is offered the days before it", async () => {
    const far = await written("2027-03-10", "09:00");
    const answer = await overview({ uid: far.uid, from: iso("2027-03-10", "09:00") });
    expect(answer.code === "ok" && [answer.dates.at(-1), answer.lastDate]).toEqual([LAST, LAST]);
  });

  it("nothing free is an answer; times that could not be read are a failure", async () => {
    await fullOn(...DAYS.filter((date) => date !== FRI));
    await place([{ person: ana, start: at(FRI, "10:40"), steps: [{ kind: "busy", minutes: 80 }] }]);
    await place([{ person: ana, start: at(FRI, "08:00"), steps: [{ kind: "busy", minutes: 60 }] }]);
    expect(await overview()).toMatchObject({ code: "ok", dates: [] });
    expect(await day()).toEqual([]);

    const silent: AskGoogle = async () => {
      throw new Error("no answer");
    };
    const unread: AskGoogle = async () => ({ busy: [], unavailable: true });
    for (const google of [silent, unread]) {
      expect(await overview({}, google)).toEqual({ code: "failed" });
      expect(await day(FRI, {}, google)).toBe("failed");
    }
  });
});

describe("the times of a day for a visit (U42)", () => {
  it("its own length and its own place, not its present time", async () => {
    // The salon has made the service shorter since.
    await prisma.flowkoService.update({
      where: { id: salon.services.colour },
      data: { steps: [{ kind: "busy", minutes: 10 }] },
    });
    // 100 minutes that end by 12:00; 09:00 is where it is now.
    const all = ["08:00", "08:15", "08:30", "08:45", "09:00", "09:15", "09:30", "09:45", "10:00", "10:15"];
    expect(await day()).toEqual(all.filter((time) => time !== "09:00"));
    expect(await day(SAT)).toEqual(all);
  });

  it("its own events in Google are free as well, a private one is not", async () => {
    const own = [
      { start: at(FRI, "09:00"), end: at(FRI, "09:30") },
      { start: at(FRI, "10:10"), end: at(FRI, "10:40") },
    ];
    const google =
      (...busy: typeof own): AskGoogle =>
      async () => ({ busy, unavailable: false });
    expect(await day(FRI, {}, google(...own))).toEqual(await day());
    const dentist = { start: at(FRI, "10:40"), end: at(FRI, "12:00") };
    expect(await day(FRI, {}, google(...own, dentist))).toEqual(["08:00", "08:15", "08:30", "08:45"]);
  });
});

describe("who gets no times (U42)", () => {
  it("a visit that stands elsewhere than the customer saw has changed", async () => {
    const now = await moveBusinessBooking(
      prisma,
      salon.ownerUserId,
      { bookingId: visit.bookingId, start: new Date(at(SAT, "08:00")), confirmOverride: false },
      NOW,
      quiet
    );
    expect(now.status).toBe("moved");
    expect([await overview(), await day()]).toEqual([{ code: "changed" }, "changed"]);
    expect(await overview({ from: iso(SAT, "08:00") })).toMatchObject({ code: "ok" });
  });

  it("a signed-in member of the business, who has the calendar; somebody else's login does not matter", async () => {
    for (const sessionUserId of [ana.userId, salon.ownerUserId]) {
      expect(await overview({ sessionUserId })).toEqual({ code: "changed" });
      expect(await day(FRI, { sessionUserId })).toBe("changed");
    }
    expect(await overview({ sessionUserId: await realUser("Tujec") })).toMatchObject({ code: "ok" });
  });

  it("a link without a visit", async () => {
    expect(await overview({ uid: "no-such-visit" })).toEqual({ code: "changed" });
    expect(await day(FRI, { uid: "no-such-visit" })).toBe("changed");
  });
});
