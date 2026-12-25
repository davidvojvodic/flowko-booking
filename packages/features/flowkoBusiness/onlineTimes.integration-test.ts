// @vitest-environment node
// Flowko U41: the free times of the booking page on a real Postgres. The main proof: over 91 days, once with each
// change of the clock, the read of the whole range gives the same starts as the calendar's own search by day
// (getFreeStarts), apart from the starts off the grid that only staff are offered. Google is a stub that knows the
// private events of the fixture. Runs only with VITEST_MODE=integration against the throwaway DB.
import { addDays, type ShiftEntry, type WeekHours, weekdayOf } from "@calcom/lib/flowkoBusiness/roster";
import { type Interval, type Ms, placeSteps, type ServiceStep, wallClockToMs } from "@calcom/lib/flowkoSalon";
import prisma from "@calcom/prisma";
import { BookingStatus, FlowkoBusinessRole } from "@calcom/prisma/enums";
import { beforeAll, describe, expect, it } from "vitest";
import { type GoogleBusy, getFreeStarts } from "./bookingDay";
import { addLoginMember, createBusiness, createDeskOnlyWorker } from "./business";
import type { FlowkoDb } from "./db";
import { ensureWorkerMirror } from "./mirror";
import { type AskGoogle, keepingGoogle } from "./onlineGoogle";
import { findOnlineTimes, getOnlineDay, getOnlineOverview, type OnlineRequest } from "./onlineTimes";

const RUN = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const TZ = "Europe/Ljubljana";
const at = (date: string, time: string): Ms => wallClockToMs(date, time, TZ);
const iso = (date: string, time: string): string => new Date(at(date, time)).toISOString();
const wallClock = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
const clock = (ms: Ms | string): string => wallClock.format(new Date(ms));

const CUT: ServiceStep[] = [{ kind: "busy", minutes: 30 }];
const COLOUR: ServiceStep[] = [
  { kind: "busy", minutes: 30 },
  { kind: "processing", minutes: 40 },
  { kind: "busy", minutes: 30 },
];

const everyDay = (hours: ShiftEntry[]): WeekHours => ({
  mon: hours,
  tue: hours,
  wed: hours,
  thu: hours,
  fri: hours,
  sat: hours,
  sun: hours,
});

let seq = 0;
async function realUser(name: string): Promise<number> {
  seq += 1;
  const username = `${name.toLowerCase()}-${seq}-${RUN}`;
  const user = await prisma.user.create({
    data: { email: `${username}@example.com`, username, name, timeZone: TZ, completedOnboarding: true },
    select: { id: true },
  });
  return user.id;
}

type Person = { memberId: number; userId: number; eventTypeId: number };
type Salon = { id: number; ownerUserId: number; services: { cut: number; colour: number } };

/** A salon with the template's 15-minute grid, open every day 07:00 to 20:00; its owner has no hours. */
async function makeSalon(name: string, openHolidays: string[] = []): Promise<Salon> {
  const ownerUserId = await realUser("Olga");
  const { businessId } = await createBusiness(prisma, {
    ownerUserId,
    name: `${name} ${RUN}`,
    slug: `${name.toLowerCase()}-${RUN}`,
    templateId: "hair-salon",
    openingHours: everyDay([{ from: "07:00", to: "20:00" }]),
  });
  await prisma.flowkoBusiness.update({ where: { id: businessId }, data: { openHolidays } });
  const services = await prisma.flowkoService.findMany({
    where: { businessId },
    select: { id: true, name: true },
  });
  const idOf = (service: string) => {
    const found = services.find((s) => s.name === service);
    if (!found) throw new Error(`fixture: service ${service} missing`);
    return found.id;
  };
  return {
    id: businessId,
    ownerUserId,
    services: { cut: idOf("Moško striženje"), colour: idOf("Barvanje") },
  };
}

/** A worker of the salon who does both services, with these hours every day. */
async function addWorker(
  salon: Salon,
  name: string,
  hours: ShiftEntry[],
  opts: { login?: boolean } = {}
): Promise<Person> {
  let userId: number;
  let memberId: number;
  if (opts.login === false) {
    ({ userId, memberId } = await createDeskOnlyWorker(prisma, salon.id, name));
  } else {
    userId = await realUser(name);
    ({ memberId } = await addLoginMember(prisma, salon.id, userId, FlowkoBusinessRole.WORKER));
  }
  await prisma.flowkoBusinessMember.update({
    where: { id: memberId },
    data: { usualWeek: everyDay(hours) },
  });
  await prisma.flowkoServiceWorker.createMany({
    data: [salon.services.cut, salon.services.colour].map((serviceId) => ({ serviceId, memberId })),
  });
  const mirror = await prisma.$transaction((tx) => ensureWorkerMirror(tx, memberId));
  return { memberId, userId, eventTypeId: mirror.eventTypeId };
}

type Placed = { person: Person; start: Ms; steps: ServiceStep[]; notOnCalendar?: boolean };

/** Bookings as the writer stores them, many at once; `notOnCalendar` = Cal's own booking of that person. */
async function place(visits: Placed[]): Promise<void> {
  const rows = visits.map((visit) => {
    seq += 1;
    const placed = placeSteps(visit.start, visit.steps);
    return { visit, placed, uid: `online-${seq}-${RUN}`, end: placed[placed.length - 1].end };
  });
  await prisma.booking.createMany({
    data: rows.map(({ visit, uid, end }) => ({
      uid,
      title: "Termin",
      startTime: new Date(visit.start),
      endTime: new Date(end),
      status: BookingStatus.ACCEPTED,
      userId: visit.person.userId,
      eventTypeId: visit.notOnCalendar ? null : visit.person.eventTypeId,
    })),
  });
  const saved = await prisma.booking.findMany({
    where: { uid: { in: rows.map((row) => row.uid) } },
    select: { id: true, uid: true },
  });
  const idByUid = new Map(saved.map((booking) => [booking.uid, booking.id]));
  await prisma.flowkoBookingStep.createMany({
    data: rows
      .filter(({ visit }) => !visit.notOnCalendar)
      .flatMap(({ placed, uid }) =>
        placed.map((step) => ({
          bookingId: idByUid.get(uid) ?? 0,
          index: step.index,
          kind: step.kind,
          startTime: new Date(step.start),
          endTime: new Date(step.end),
          serviceName: "Storitev",
        }))
      ),
  });
}

const nothingInGoogle = async (): Promise<GoogleBusy> => ({ busy: [], unavailable: false });

describe("the days and starts of a salon", () => {
  const NOW = new Date("2027-02-10T07:07:30Z"); // Wed 08:07 in Ljubljana
  let salon: Salon;
  let ana: Person;
  let bor: Person;
  let request: OnlineRequest;

  beforeAll(async () => {
    salon = await makeSalon("Dnevi");
    ana = await addWorker(salon, "Ana", [{ from: "08:00", to: "10:00" }]);
    bor = await addWorker(salon, "Bor", [{ from: "12:00", to: "13:00" }]);
    request = {
      businessId: salon.id,
      memberIds: [ana.memberId, bor.memberId],
      serviceIds: [salon.services.cut],
      limits: { noticeMinutes: 60, horizonDays: 2 },
    };
    // Ana is full on Thursday; on Friday a visit ends off the grid.
    await place([
      { person: ana, start: at("2027-02-11", "08:00"), steps: [{ kind: "busy", minutes: 120 }] },
      { person: ana, start: at("2027-02-12", "08:00"), steps: [{ kind: "busy", minutes: 65 }] },
    ]);
  });

  it("gives each person's first free time and the days with at least one", async () => {
    const overview = await getOnlineOverview(prisma, request, NOW, { googleBusy: nothingInGoogle });
    expect(overview).toEqual({
      timeZone: TZ,
      firstDate: "2027-02-10",
      lastDate: "2027-02-12",
      people: [
        {
          memberId: ana.memberId,
          firstStart: iso("2027-02-10", "09:15"), // 08:07 and an hour of notice
          dates: ["2027-02-10", "2027-02-12"],
        },
        {
          memberId: bor.memberId,
          firstStart: iso("2027-02-10", "12:00"),
          dates: ["2027-02-10", "2027-02-11", "2027-02-12"],
        },
      ],
      unreadMemberIds: [],
    });
  });

  it("gives the starts of one day per person, a moment off the grid only where a visit ends", async () => {
    const day = await getOnlineDay(prisma, { ...request, date: "2027-02-12" }, NOW, {
      googleBusy: nothingInGoogle,
    });
    expect(day).toEqual({
      timeZone: TZ,
      date: "2027-02-12",
      people: [
        {
          memberId: ana.memberId,
          starts: [iso("2027-02-12", "09:05"), iso("2027-02-12", "09:15"), iso("2027-02-12", "09:30")],
        },
        {
          memberId: bor.memberId,
          starts: [iso("2027-02-12", "12:00"), iso("2027-02-12", "12:15"), iso("2027-02-12", "12:30")],
        },
      ],
      unreadMemberIds: [],
    });
  });

  it("offers nothing before today or after the furthest day; a date that does not exist is refused", async () => {
    const startsOn = async (date: string) =>
      (await getOnlineDay(prisma, { ...request, date }, NOW, { googleBusy: nothingInGoogle })).people.map(
        (person) => person.starts.length
      );
    expect(await startsOn("2027-02-09")).toEqual([0, 0]);
    expect(await startsOn("2027-02-13")).toEqual([0, 0]);
    await expect(startsOn("2027-02-30")).rejects.toMatchObject({ code: "bad_booking" });
  });

  it("the notice is exact to the minute", async () => {
    const anasFirst = async (utc: string) => {
      const now = new Date(`2027-02-10T${utc}Z`);
      return (await getOnlineOverview(prisma, request, now, { googleBusy: nothingInGoogle })).people[0]
        .firstStart;
    };
    expect(await anasFirst("07:15:59")).toBe(iso("2027-02-10", "09:15")); // asked at 08:15:59
    expect(await anasFirst("07:16:00")).toBe(iso("2027-02-10", "09:30"));
    expect(await anasFirst("07:31:00")).toBe(iso("2027-02-12", "09:05"));
  });

  it("several services follow the salon's own list, whatever order they were tapped in", async () => {
    // Cut 30, colour 30, wait 40, colour 30 fits Cene's day once: his break is the waiting time.
    const cene = await addWorker(salon, "Cene", [
      { from: "12:00", to: "13:00" },
      { from: "13:40", to: "14:10" },
    ]);
    const { cut, colour } = salon.services;
    const startsFor = async (serviceIds: number[]) =>
      (
        await getOnlineDay(
          prisma,
          { ...request, memberIds: [cene.memberId], serviceIds, date: "2027-02-11" },
          NOW,
          { googleBusy: nothingInGoogle }
        )
      ).people[0].starts;
    // Colour first would need Cene from 12:00 to 12:30 and from 13:10, when he is away.
    expect(await startsFor([cut, colour])).toEqual([iso("2027-02-11", "12:00")]);
    expect(await startsFor([colour, cut])).toEqual([iso("2027-02-11", "12:00")]);

    // The owner drags the colour to the top of the list.
    await prisma.flowkoService.update({ where: { id: cut }, data: { position: 99 } });
    expect(await startsFor([cut, colour])).toEqual([]);
    await prisma.flowkoService.update({ where: { id: cut }, data: { position: 0 } });
  });

  it("only the people asked for who perform every service; an unknown service is refused", async () => {
    const people = async (over: Partial<OnlineRequest>) =>
      (
        await getOnlineOverview(prisma, { ...request, ...over }, NOW, { googleBusy: nothingInGoogle })
      ).people.map((person) => person.memberId);
    const { cut, colour } = salon.services;
    await prisma.flowkoServiceWorker.delete({
      where: { serviceId_memberId: { serviceId: colour, memberId: bor.memberId } },
    });
    expect(await people({ serviceIds: [cut, colour] })).toEqual([ana.memberId]);
    expect(await people({ memberIds: [bor.memberId] })).toEqual([bor.memberId]);
    expect(await people({ memberIds: [] })).toEqual([]);

    const locked = await addWorker(salon, "Dan", [{ from: "08:00", to: "10:00" }]);
    await prisma.flowkoBusinessMember.update({
      where: { id: locked.memberId },
      data: { status: "LOCKED", lockedAt: NOW },
    });
    const other = await makeSalon("Drugi");
    const stranger = await addWorker(other, "Bea", [{ from: "08:00", to: "10:00" }]);
    expect(await people({ memberIds: [locked.memberId, stranger.memberId, ana.memberId] })).toEqual([
      ana.memberId,
    ]);
    await expect(people({ serviceIds: [other.services.cut] })).rejects.toMatchObject({ code: "bad_booking" });
    await expect(people({ serviceIds: [] })).rejects.toMatchObject({ code: "bad_booking" });
  });
});

describe("Google", () => {
  const NOW = new Date("2027-02-10T05:00:00Z");
  let salon: Salon;
  let ana: Person;
  let bor: Person;
  let request: OnlineRequest;

  beforeAll(async () => {
    salon = await makeSalon("Google");
    ana = await addWorker(salon, "Ana", [{ from: "08:00", to: "10:00" }]);
    bor = await addWorker(salon, "Bor", [{ from: "08:00", to: "10:00" }]);
    request = {
      businessId: salon.id,
      memberIds: [ana.memberId, bor.memberId],
      serviceIds: [salon.services.cut],
      limits: { noticeMinutes: 0, horizonDays: 90 },
    };
  });

  const seen = (answer: { people: Array<{ memberId: number }>; unreadMemberIds: number[] }) => ({
    people: answer.people.map((person) => person.memberId),
    unread: answer.unreadMemberIds,
  });

  it("someone whose Google fails is left out and named to the server, the others stay", async () => {
    const googleBusy: AskGoogle = async (userId, range) => {
      if (userId === bor.userId) return { busy: [range], unavailable: true };
      return { busy: [], unavailable: false };
    };
    expect(seen(await getOnlineOverview(prisma, request, NOW, { googleBusy }))).toEqual({
      people: [ana.memberId],
      unread: [bor.memberId],
    });
    const failing: AskGoogle = async () => {
      throw new Error("no connection");
    };
    expect(
      seen(await getOnlineDay(prisma, { ...request, date: "2027-02-11" }, NOW, { googleBusy: failing }))
    ).toEqual({ people: [], unread: [ana.memberId, bor.memberId] });
  });

  it("someone without a connected calendar is offered like anyone else", async () => {
    expect(seen(await getOnlineOverview(prisma, request, NOW))).toEqual({
      people: [ana.memberId, bor.memberId],
      unread: [],
    });
  });

  it("nobody waits longer than 3 seconds, also when two calendars are silent", async () => {
    const silent: AskGoogle = () => new Promise(() => undefined);
    const started = Date.now();
    const overview = await getOnlineOverview(prisma, request, NOW, { googleBusy: silent });
    const waited = Date.now() - started;
    expect(seen(overview)).toEqual({ people: [], unread: [ana.memberId, bor.memberId] });
    expect(waited).toBeGreaterThanOrEqual(2_990);
    expect(waited).toBeLessThan(4_500);
  }, 10_000);

  it("one question per person covers every day that can be booked, and the days tapped after it", async () => {
    const asked: Array<{ userId: number; range: Interval }> = [];
    const googleBusy = keepingGoogle(async (userId, range) => {
      asked.push({ userId, range });
      return {
        busy: [{ start: at("2027-02-11", "08:00"), end: at("2027-02-11", "09:05") }],
        unavailable: false,
      };
    });
    await getOnlineOverview(prisma, request, NOW, { googleBusy });
    for (const date of ["2027-02-10", "2027-03-28", "2027-05-11"]) {
      await getOnlineDay(prisma, { ...request, date }, NOW, { googleBusy });
    }
    const day = await getOnlineDay(prisma, { ...request, date: "2027-02-11" }, NOW, { googleBusy });
    expect(day.people[0].starts).toEqual([iso("2027-02-11", "09:15"), iso("2027-02-11", "09:30")]);

    expect(asked.map(({ userId }) => userId)).toEqual([ana.userId, bor.userId]);
    for (const { range } of asked) {
      expect(range.start).toBe(at("2027-02-10", "00:00"));
      expect(range.end).toBeGreaterThanOrEqual(at("2027-05-11", "24:00"));
      // Whole days of 24 hours: Google takes at most 90 of them in one question, the calendar service splits by them.
      expect((range.end - range.start) % 86_400_000).toBe(0);
    }
  });

  it("a day opened first asks for all days at once, so the next days need no question", async () => {
    let questions = 0;
    const googleBusy = keepingGoogle(async () => {
      questions += 1;
      return { busy: [], unavailable: false };
    });
    await getOnlineDay(prisma, { ...request, date: "2027-02-11" }, NOW, { googleBusy });
    await getOnlineDay(prisma, { ...request, date: "2027-04-20" }, NOW, { googleBusy });
    await getOnlineOverview(prisma, request, NOW, { googleBusy });
    expect(questions).toBe(2);
  });
});

describe.each([
  {
    clock: "forward on 28 March 2027",
    now: new Date("2027-02-10T03:00:00Z"),
    first: "2027-02-10",
    last: "2027-05-11",
    changeDay: "2027-03-28",
    // Easter Sunday and 27 April are open; Easter Monday, 1 and 2 May are closed.
    openHolidays: ["2027-03-28", "2027-04-27"],
    closedHoliday: "2027-03-29",
  },
  {
    clock: "back on 31 October 2027",
    now: new Date("2027-09-20T02:00:00Z"),
    first: "2027-09-20",
    last: "2027-12-19",
    changeDay: "2027-10-31",
    openHolidays: ["2027-10-31"],
    closedHoliday: "2027-11-01",
  },
])("91 days, the clock goes $clock", ({ now, first, last, changeDay, openHolidays, closedHoliday }) => {
  const dates = Array.from({ length: 91 }, (_, i) => addDays(first, i));
  const google = new Map<number, Interval[]>();
  /** Per person every moment off the grid that customers may see: a visit ends or its waiting time begins. */
  const moments = new Map<number, Set<Ms>>();
  let salon: Salon;
  let team: { ana: Person; bor: Person; cene: Person };

  const askGoogle = async (userId: number, range: Interval): Promise<GoogleBusy> => ({
    busy: (google.get(userId) ?? []).filter((i) => i.start < range.end && i.end > range.start),
    unavailable: false,
  });

  beforeAll(async () => {
    salon = await makeSalon(`Ura${first.slice(5, 7)}`, openHolidays);
    const ana = await addWorker(salon, "Ana", [{ from: "08:10", to: "15:00" }]);
    const bor = await addWorker(salon, "Bor", [{ from: "12:00", to: "20:00" }]);
    const split = [
      { from: "07:00", to: "11:00" },
      { from: "12:00", to: "20:00" },
    ];
    const cene = await addWorker(salon, "Cene", split, { login: false });
    team = { ana, bor, cene };
    for (const person of [ana, bor, cene]) {
      google.set(person.userId, []);
      moments.set(person.memberId, new Set());
    }

    const visits: Placed[] = [];
    const visit = (person: Person, date: string, time: string, steps: ServiceStep[]) => {
      visits.push({ person, start: at(date, time), steps });
      for (const step of placeSteps(at(date, time), steps)) {
        if (step.kind !== "busy") continue;
        moments.get(person.memberId)?.add(step.end);
        // A visit's busy time also stands in the worker's own Google calendar.
        google.get(person.userId)?.push({ start: step.start, end: step.end });
      }
    };
    const privateEvent = (person: Person, start: Ms, end: Ms) =>
      google.get(person.userId)?.push({ start, end });
    const planned: Array<{ memberId: number; date: Date; shifts: ShiftEntry[] }> = [];

    dates.forEach((date, i) => {
      if (i % 2 === 0) visit(ana, date, "09:20", COLOUR);
      if (i % 3 === 0) visit(ana, date, "12:05", CUT);
      if (i % 5 === 0)
        visits.push({ person: ana, start: at(date, "13:00"), steps: CUT, notOnCalendar: true });
      if (i % 5 === 1) {
        const short: ServiceStep[] = [{ kind: "busy", minutes: 20 }];
        visits.push({ person: ana, start: at(date, "13:00"), steps: short, notOnCalendar: true });
      }
      if (i % 3 === 1) privateEvent(bor, at(date, "14:00"), at(date, "15:05"));
      if (i % 4 === 0) visit(bor, date, "16:10", COLOUR);
      if (i % 2 === 1) visit(cene, date, "09:35", COLOUR);
      const dayOfCene = { memberId: cene.memberId, date: new Date(`${date}T00:00:00Z`) };
      if (i % 7 === 3) planned.push({ ...dayOfCene, shifts: [{ from: "09:05", to: "13:00" }] });
      if (i % 7 === 5) planned.push({ ...dayOfCene, shifts: [] });
    });
    // Two nights away, back at ten past one.
    privateEvent(bor, at(dates[31], "22:00"), at(dates[33], "13:10"));
    await place(visits);
    await prisma.flowkoRosterDay.createMany({ data: planned });
    await prisma.flowkoAbsence.createMany({
      data: [
        { memberId: bor.memberId, startDate: new Date(dates[20]), endDate: new Date(dates[24]) },
        { memberId: ana.memberId, startDate: new Date(dates[88]), endDate: new Date(addDays(last, 30)) },
      ],
    });
  }, 30_000);

  it("every day has the starts of the calendar's own search, without those only staff are offered", async () => {
    const visits: Array<Array<keyof Salon["services"]>> = [["cut"], ["cut", "colour"]];
    for (const services of visits) {
      const serviceIds = services.map((name) => salon.services[name]);
      const times = await findOnlineTimes(
        prisma,
        {
          businessId: salon.id,
          memberIds: [team.ana.memberId, team.bor.memberId, team.cene.memberId],
          serviceIds,
          limits: { noticeMinutes: 0, horizonDays: 90 },
        },
        now,
        null,
        { googleBusy: askGoogle }
      );
      expect([times.firstDate, times.lastDate]).toEqual([first, last]);
      expect(times.unreadMemberIds).toEqual([]);

      const onlyForStaff = new Set<string>();
      const momentsOffered = new Set<string>();
      for (const date of dates) {
        const day = await getFreeStarts(prisma, salon.ownerUserId, { date, serviceIds }, now, {
          googleBusy: askGoogle,
        });
        const expected = [team.ana, team.bor, team.cene].map(({ memberId }) => {
          const starts = day.workers.find((w) => w.memberId === memberId)?.starts ?? [];
          const offered = starts.filter((start) => {
            const onGrid = Number(clock(start).slice(3)) % 15 === 0;
            const moment = moments.get(memberId)?.has(new Date(start).getTime()) ?? false;
            if (!onGrid) (moment ? momentsOffered : onlyForStaff).add(clock(start));
            return onGrid || moment;
          });
          return { memberId, starts: offered };
        });
        const found = times.people.map(({ memberId, days }) => ({
          memberId,
          starts: (days.find((d) => d.date === date)?.starts ?? []).map((ms) => new Date(ms).toISOString()),
        }));
        expect({ date, people: found }).toEqual({ date, people: expected });
      }

      // The fixture really has what the comparison is about.
      const freeOn = (date: string) =>
        times.people.map(({ days }) => (days.find((d) => d.date === date)?.starts.length ?? 0) > 0);
      expect(freeOn(changeDay)).toContain(true);
      expect(freeOn(closedHoliday)).toEqual([false, false, false]);
      if (services.length === 1) {
        // Ana's shift, Cal's own booking, Bor's private events, Cene's changed shift.
        expect(Array.from(onlyForStaff).sort()).toEqual(["08:10", "09:05", "13:10", "13:20", "15:05"]);
        // The visits of Ana, Bor and Cene.
        expect(Array.from(momentsOffered).sort()).toEqual(["09:50", "10:05", "12:35", "16:40", "17:50"]);
      }
    }
  }, 60_000);
});

describe("a full salon: 5 workers, 60 days", () => {
  const NOW = new Date("2027-02-10T05:00:00Z");
  let request: OnlineRequest;

  beforeAll(async () => {
    const salon = await makeSalon("Poln");
    const people: Person[] = [];
    for (const name of ["Ana", "Bor", "Cene", "Dan", "Eva"]) {
      people.push(await addWorker(salon, name, [{ from: "07:00", to: "20:00" }]));
    }
    // From 07:10 to 18:50 colour after colour, with a cut in every waiting time: 14 visits a day each.
    const visits: Placed[] = [];
    for (let i = 0; i <= 60; i++) {
      const opening = at(addDays("2027-02-10", i), "07:10");
      for (const person of people) {
        for (let n = 0; n < 7; n++) {
          const start = opening + n * 100 * 60_000;
          visits.push({ person, start, steps: COLOUR });
          visits.push({ person, start: start + 35 * 60_000, steps: CUT });
        }
      }
    }
    for (let i = 0; i < visits.length; i += 1_000) await place(visits.slice(i, i + 1_000));
    request = {
      businessId: salon.id,
      memberIds: people.map((person) => person.memberId),
      serviceIds: [salon.services.cut, salon.services.colour],
      limits: { noticeMinutes: 120, horizonDays: 60 },
    };
  }, 60_000);

  it("reads as often for 60 days and 5 workers as for one day and one worker", async () => {
    let reads = 0;
    const counted = prisma.$extends({
      query: {
        $allOperations({ args, query }) {
          reads += 1;
          return query(args);
        },
      },
    }) as unknown as FlowkoDb;
    const one = { ...request, memberIds: request.memberIds.slice(0, 1), date: "2027-02-10" };
    await getOnlineDay(counted, one, NOW, { googleBusy: nothingInGoogle });
    const forOne = reads;
    reads = 0;
    await getOnlineOverview(counted, request, NOW, { googleBusy: nothingInGoogle });
    expect(forOne).toBeGreaterThan(0);
    expect(reads).toBe(forOne);
  });

  it("the overview takes at most a second without Google", async () => {
    const measured: number[] = [];
    for (let run = 0; run < 5; run++) {
      const started = performance.now();
      const overview = await getOnlineOverview(prisma, request, NOW, { googleBusy: nothingInGoogle });
      measured.push(Math.round(performance.now() - started));
      expect(overview.people).toHaveLength(5);
    }
    // The middle run counts, so that one hiccup of the computer does not fail it.
    const middle = [...measured].sort((a, b) => a - b)[2];
    expect(middle, `milliseconds of the runs: ${measured.join(", ")}`).toBeLessThan(1_000);
  }, 30_000);
});
