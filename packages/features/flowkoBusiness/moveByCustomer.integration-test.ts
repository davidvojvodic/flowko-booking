// @vitest-environment node
// Flowko U42: a customer moves a visit by the link, on a real Postgres: what is written, what is refused, what a repeat
// hears, and what happens when somebody else changes the visit or takes the time in the same moment. When a visit may be
// moved at all is in visitMove.integration-test.ts, the mails are in prestavitev/termin/after.integration-test.ts. Google
// is a stub. Runs only with VITEST_MODE=integration against the throwaway database.
import type { MoveSaveAnswer } from "@calcom/lib/flowkoBusiness/moveRequests";
import prisma from "@calcom/prisma";
import type { Prisma } from "@calcom/prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { cancelBusinessBooking, cancelBusinessBookingAsCustomer, moveBusinessBooking } from "./bookingChange";
import { correctBusinessCustomer } from "./bookingCorrect";
import { createBusinessBooking } from "./bookingWriter";
import type { FlowkoDb } from "./db";
import { getDeskDay } from "./desk";
import { type CustomerMoveResult, saveCustomerMove } from "./moveByCustomer";
import { saveOnlineVisit } from "./onlineBooking";
import { type AskGoogle, keptGoogleBusyFor } from "./onlineGoogle";
import {
  addWorker,
  at,
  CUT,
  iso,
  makeSalon,
  nothingInGoogle,
  openPage,
  type Person,
  place,
  realUser,
  type Salon,
} from "./onlineSalon.fixture";
import { readVisitPage } from "./visitPage";
import { lockWorkerAdvisory } from "./workerLock";

const NOW = new Date("2027-02-10T05:00:00Z"); // Wed 06:00 in Ljubljana
const FRI = "2027-02-12";
const MON = "2027-02-15";
const SAVED = { code: "saved", date: MON, time: "10:00" };
const CUT_CENTS = 2500;

let count = 0;
let salon: Salon;
let ana: Person;

/** Ana works 08:00 to 16:00 every day. Moško striženje takes 30 minutes. The deadline is 24 hours. */
beforeEach(async () => {
  count += 1;
  salon = await makeSalon(`Premik${count}`);
  ana = await addWorker(salon, "Ana", [{ from: "08:00", to: "16:00" }]);
  await openPage(salon);
  await settings({ selfCancelHours: 24, onlineNoticeMinutes: 120, onlineHorizonDays: 60 });
  await prisma.flowkoService.update({ where: { id: salon.services.cut }, data: { priceCents: CUT_CENTS } });
});

type Visit = { bookingId: number; uid: string };
const settings = (data: Prisma.FlowkoBusinessUpdateInput) =>
  prisma.flowkoBusiness.update({ where: { id: salon.id }, data, select: { id: true } });

let customers = 0;
/** A customer books a haircut with Ana on the page, on Friday at 13:00 unless told otherwise. */
async function online(start = iso(FRI, "13:00")): Promise<Visit> {
  customers += 1;
  const input = {
    slug: salon.slug,
    serviceIds: [salon.services.cut],
    workerId: ana.memberId,
    start,
    minutes: 30,
    priceCents: CUT_CENTS,
    formKey: crypto.randomUUID(),
    name: "Marija Novak",
    phone: `040 ${String(100_000 + customers)}`,
    email: `stranka${customers}@example.com`,
    website: "",
  };
  const { answer, bookingId } = await saveOnlineVisit(prisma, input, NOW, { googleBusy: nothingInGoogle });
  if (bookingId === null) throw new Error(`fixture: ${answer.code}`);
  const { uid } = await prisma.booking.findUniqueOrThrow({
    where: { id: bookingId },
    select: { uid: true },
  });
  return { bookingId, uid };
}

type Move = { from?: string; to?: string; sessionUserId?: number | null; now?: Date; googleBusy?: AskGoogle };
/** The customer moves it from Friday at 13:00 to Monday at 10:00 unless told otherwise. */
const save = ({ uid }: Visit, over: Move = {}): Promise<CustomerMoveResult> => {
  const { now = NOW, googleBusy = nothingInGoogle, ...input } = over;
  const asked = { uid, from: iso(FRI, "13:00"), to: iso(MON, "10:00"), sessionUserId: null, ...input };
  return saveCustomerMove(prisma, asked, now, { googleBusy });
};
const move = async (visit: Visit, over?: Move): Promise<MoveSaveAnswer> => (await save(visit, over)).answer;

const stored = ({ bookingId }: Visit) =>
  prisma.booking.findUniqueOrThrow({
    where: { id: bookingId },
    select: {
      uid: true,
      userId: true,
      status: true,
      title: true,
      startTime: true,
      endTime: true,
      iCalUID: true,
      iCalSequence: true,
      flowkoBookingSteps: {
        select: {
          index: true,
          kind: true,
          serviceId: true,
          serviceName: true,
          startTime: true,
          endTime: true,
        },
        orderBy: { index: "asc" },
      },
      flowkoOnlineVisit: { select: { totalPriceCents: true, formKey: true } },
    },
  });
const history = ({ bookingId }: Visit) =>
  prisma.flowkoBookingAction.findMany({
    where: { bookingId },
    select: {
      action: true,
      actorMemberId: true,
      actorName: true,
      userId: true,
      details: true,
      createdAt: true,
    },
    orderBy: { id: "asc" },
  });

const quiet = { googleBusy: nothingInGoogle, sendMails: false, syncGoogle: async () => undefined };
/** Reception, on the calendar. */
const byStaff = {
  book: (date: string, time: string, serviceIds = [salon.services.cut]) =>
    createBusinessBooking(
      prisma,
      salon.ownerUserId,
      {
        workerMemberId: ana.memberId,
        serviceIds,
        start: new Date(at(date, time)),
        customer: { name: "Katja Zupan", email: "katja@example.com", phone: "041 222 333" },
        confirmOverride: false,
      },
      NOW,
      quiet
    ),
  move: ({ bookingId }: Visit, start: string, db: FlowkoDb = prisma) =>
    moveBusinessBooking(
      db,
      salon.ownerUserId,
      { bookingId, start: new Date(start), confirmOverride: false },
      NOW,
      quiet
    ),
  cancel: ({ bookingId }: Visit, db: FlowkoDb = prisma) =>
    cancelBusinessBooking(db, salon.ownerUserId, { bookingId }, NOW, quiet),
  correct: ({ bookingId }: Visit, db: FlowkoDb = prisma) =>
    correctBusinessCustomer(
      db,
      salon.ownerUserId,
      { bookingId, customer: { email: "prava@example.com" } },
      quiet
    ),
};
/** Where it stands, whether it stands, and how often it was moved. */
const now = async (visit: Visit) => {
  const { startTime, status } = await stored(visit);
  const moves = (await history(visit)).filter(({ action }) => action === "RESCHEDULED").length;
  return { start: startTime.toISOString(), status, moves };
};
const atHome = { start: iso(FRI, "13:00"), status: "ACCEPTED", moves: 0 };
const moved = { start: iso(MON, "10:00"), status: "ACCEPTED", moves: 1 };

describe("a customer moves a visit (U42)", () => {
  it("it is the same visit at its new time, and the history knows who moved it from when to when", async () => {
    const visit = await online();
    const before = await stored(visit);
    const result = await save(visit);
    expect(result).toEqual({
      answer: { code: "saved", date: MON, time: "10:00" },
      moved: {
        bookingId: visit.bookingId,
        workerUserId: ana.userId,
        from: new Date(at(FRI, "13:00")),
        to: new Date(at(MON, "10:00")),
      },
    });
    const start = new Date(at(MON, "10:00"));
    const end = new Date(at(MON, "10:30"));
    expect(await stored(visit)).toEqual({
      ...before,
      startTime: start,
      endTime: end,
      iCalSequence: 1,
      flowkoBookingSteps: [{ ...before.flowkoBookingSteps[0], startTime: start, endTime: end }],
    });
    expect((await history(visit))[1]).toEqual({
      action: "RESCHEDULED",
      actorMemberId: null,
      actorName: "Marija Novak",
      userId: null,
      details: { fromStart: iso(FRI, "13:00"), toStart: iso(MON, "10:00"), by: "customer" },
      createdAt: NOW,
    });
  });
});

describe("after a move by the customer (U42)", () => {
  const google = { googleBusy: nothingInGoogle };
  const calendar = async (date: string) =>
    (await getDeskDay(prisma, salon.ownerUserId, { date }, NOW, google)).days[0].bookings;

  it("the calendar shows it at its new time with its mark, and the old time is free there at once", async () => {
    const visit = await online();
    expect(await calendar(FRI)).toHaveLength(1);
    await move(visit);
    expect(await calendar(FRI)).toEqual([]);
    expect(await calendar(MON)).toMatchObject([
      {
        bookingId: visit.bookingId,
        start: iso(MON, "10:00"),
        end: iso(MON, "10:30"),
        online: true,
        actions: [
          { kind: "CREATED", byCustomer: true },
          {
            kind: "RESCHEDULED",
            byCustomer: true,
            details: { fromStart: iso(FRI, "13:00"), toStart: iso(MON, "10:00") },
          },
        ],
      },
    ]);
    expect(await byStaff.book(FRI, "13:00")).toMatchObject({ status: "created" });
  });

  it("reception moves, corrects and cancels it like any other", async () => {
    const visit = await online();
    await move(visit);
    expect(await byStaff.move(visit, iso(MON, "11:00"))).toMatchObject({ status: "moved" });
    await byStaff.correct(visit);
    await byStaff.cancel(visit);
    expect((await history(visit)).map(({ action }) => action)).toEqual([
      "CREATED",
      "RESCHEDULED",
      "RESCHEDULED",
      "GUESTS_ADDED",
      "CANCELLED",
    ]);
  });

  it("the customer moves it again and cancels it by the same link; the page behind it shows the new time", async () => {
    const visit = await online();
    await move(visit);
    const page = await readVisitPage(prisma, { uid: visit.uid, sessionUserId: null }, NOW);
    expect(page).toMatchObject({
      date: MON,
      time: "10:00",
      minutes: 30,
      priceCents: CUT_CENTS,
      moveFrom: iso(MON, "10:00"),
    });
    expect(await move(visit, { from: iso(MON, "10:00"), to: iso(MON, "11:00") })).toMatchObject({
      code: "saved",
      time: "11:00",
    });
    await cancelBusinessBookingAsCustomer(prisma, { uid: visit.uid, sessionUserId: null }, NOW, quiet);
    expect(await now(visit)).toEqual({ start: iso(MON, "11:00"), status: "CANCELLED", moves: 2 });
  });

  it("a visit the salon entered is moved the same way and gets no mark", async () => {
    const visit = await byStaff.book(FRI, "13:00");
    if (visit.status !== "created") throw new Error("fixture: not created");
    expect(await move(visit)).toEqual(SAVED);
    expect(await calendar(MON)).toMatchObject([{ online: false, bookingId: visit.bookingId }]);
    expect((await history(visit))[1]).toMatchObject({ actorName: "Katja Zupan", actorMemberId: null });
  });
});

describe("the same request again (U42)", () => {
  it("hears the same and writes nothing more, also when the salon has closed the page since", async () => {
    const visit = await online();
    expect(await move(visit)).toEqual(SAVED);
    await settings({ onlinePageOn: false });
    expect(await save(visit)).toEqual({ answer: SAVED, moved: null });
    expect(await now(visit)).toEqual(moved);
  });

  it("also when the new time is inside the deadline", async () => {
    const visit = await online();
    const to = iso("2027-02-10", "15:00");
    const saved = { code: "saved", date: "2027-02-10", time: "15:00" };
    expect(await move(visit, { to })).toEqual(saved);
    expect(await save(visit, { to })).toEqual({ answer: saved, moved: null });
    expect(await now(visit)).toEqual({ ...moved, start: to });
  });

  it("twice at the same second: one move, both hear the same", async () => {
    const visit = await online();
    const results = await Promise.all([save(visit), save(visit), save(visit)]);
    expect(results.map(({ answer }) => answer)).toEqual([SAVED, SAVED, SAVED]);
    expect(results.filter((result) => result.moved !== null)).toHaveLength(1);
    expect(await now(visit)).toEqual(moved);
  });

  it("after the salon has cancelled the visit it has changed, never saved", async () => {
    const visit = await online();
    expect(await move(visit)).toEqual(SAVED);
    await byStaff.cancel(visit);
    expect(await save(visit)).toEqual({ answer: { code: "changed" }, moved: null });
  });

  it("after the salon has moved it on it has changed, and stays where the salon put it", async () => {
    const visit = await online();
    await move(visit);
    await byStaff.move(visit, iso(MON, "14:00"));
    expect(await move(visit)).toEqual({ code: "changed" });
    expect((await now(visit)).start).toBe(iso(MON, "14:00"));
  });
});

/** While Google is being asked, so between the first reading and the lock, something else happens. */
const meanwhile =
  (change: () => Promise<unknown>): AskGoogle =>
  async () => {
    await change();
    return { busy: [], unavailable: false };
  };

describe("the visit is not what the customer saw any more (U42)", () => {
  const service = (data: Prisma.FlowkoServiceUpdateInput) =>
    prisma.flowkoService.update({ where: { id: salon.services.cut }, data, select: { id: true } });
  const member = (data: Prisma.FlowkoBusinessMemberUncheckedUpdateInput) =>
    prisma.flowkoBusinessMember.update({ where: { id: ana.memberId }, data, select: { id: true } });
  const changes: Array<[string, (visit: Visit) => Promise<unknown>, Partial<typeof atHome>]> = [
    [
      "moved by the salon",
      (visit) => byStaff.move(visit, iso(MON, "14:00")),
      { start: iso(MON, "14:00"), moves: 1 },
    ],
    ["cancelled by the salon", (visit) => byStaff.cancel(visit), { status: "CANCELLED" }],
    ["given another link, because the e-mail was corrected", (visit) => byStaff.correct(visit), {}],
    ["past a new deadline", () => settings({ selfCancelHours: 72 }), {}],
    ["while the page is off", () => settings({ onlinePageOn: false }), {}],
    ["with a service that is closed online", () => service({ openOnline: false }), {}],
    [
      "with a service that is gone",
      () => prisma.flowkoService.delete({ where: { id: salon.services.cut } }),
      {},
    ],
    ["with a worker who is not online", () => member({ online: false }), {}],
    ["with a locked worker", () => member({ status: "LOCKED", lockedAt: NOW }), {}],
  ];

  it.each(
    changes
  )("%s, before the button is tapped: changed, nothing is moved", async (_name, change, over) => {
    const visit = await online();
    await change(visit);
    expect(await save(visit)).toEqual({ answer: { code: "changed" }, moved: null });
    expect(await now(visit)).toEqual({ ...atHome, ...over });
  });

  it.each(changes)("%s, while it is being saved: changed, nothing is moved", async (_name, change, over) => {
    const visit = await online();
    const googleBusy = meanwhile(() => change(visit));
    expect(await save(visit, { googleBusy })).toEqual({ answer: { code: "changed" }, moved: null });
    expect(await now(visit)).toEqual({ ...atHome, ...over });
  });

  it("started, or a link without a visit", async () => {
    const visit = await online();
    expect(await move(visit, { now: new Date(at(FRI, "13:01")) })).toEqual({ code: "changed" });
    expect(await move({ ...visit, uid: "no-such-visit" })).toEqual({ code: "changed" });
    expect(await now(visit)).toEqual(atHome);
  });

  it("a signed-in member of the business hears the same, also about a visit that stands there already", async () => {
    const visit = await online();
    for (const sessionUserId of [ana.userId, salon.ownerUserId]) {
      expect(await move(visit, { sessionUserId })).toEqual({ code: "changed" });
      expect(await move(visit, { sessionUserId, to: iso(FRI, "13:00") })).toEqual({ code: "changed" });
    }
    expect(await now(visit)).toEqual(atHome);
    // Somebody else's login is a customer; the history keeps which one.
    const stranger = await realUser("Tujec");
    expect(await move(visit, { sessionUserId: stranger })).toEqual(SAVED);
    expect((await history(visit))[1]).toMatchObject({ userId: stranger, actorName: "Marija Novak" });
  });

  it("a booking that is not on a business's calendar says nothing about its time", async () => {
    const start = at(MON, "10:00");
    const [id] = await place([{ person: ana, start, steps: CUT, notOnCalendar: true }]);
    const { uid } = await prisma.booking.findUniqueOrThrow({ where: { id }, select: { uid: true } });
    expect(await move({ bookingId: id, uid })).toEqual({ code: "changed" });
  });
});

const busyAt =
  (...times: Array<[from: string, to: string]>): AskGoogle =>
  async () => ({
    busy: times.map(([from, to]) => ({ start: Date.parse(from), end: Date.parse(to) })),
    unavailable: false,
  });

describe("a new time outside the rules is never saved (U42)", () => {
  it("too soon, too far ahead, in the past, no time at all", async () => {
    const visit = await online();
    await settings({ onlineNoticeMinutes: 240, onlineHorizonDays: 14 });
    // 06:00 and four hours of notice.
    for (const to of [
      iso("2027-02-10", "09:45"),
      iso("2027-02-25", "09:00"),
      iso("2027-02-03", "09:00"),
      "9999-01-01T08:00:00.000Z",
      "2027-02-31T08:00:00.000Z",
      "2027-13-01T08:00:00.000Z",
    ]) {
      expect(await move(visit, { to })).toEqual({ code: "taken" });
    }
    expect(await now(visit)).toEqual(atHome);
    expect(await move(visit, { to: iso("2027-02-10", "10:00") })).toMatchObject({ code: "saved" });
  });

  it("the last day of the horizon counts in full", async () => {
    const visit = await online();
    await settings({ onlineHorizonDays: 14 });
    const to = iso("2027-02-24", "15:30");
    expect(await move(visit, { to })).toEqual({ code: "saved", date: "2027-02-24", time: "15:30" });
  });

  it("Google is not asked about a day that cannot be booked, nor for a visit that has changed", async () => {
    const visit = await online();
    let asked = 0;
    const googleBusy = meanwhile(async () => {
      asked += 1;
    });
    await move(visit, { to: "9999-01-01T08:00:00.000Z", googleBusy });
    await move(visit, { from: iso(FRI, "12:00"), googleBusy });
    expect(asked).toBe(0);
  });

  it("outside the hours, over the end of the shift, off the grid", async () => {
    const visit = await online();
    for (const time of ["07:30", "15:45", "09:07", "03:00"]) {
      expect(await move(visit, { to: iso(MON, time) })).toEqual({ code: "taken" });
    }
    expect(await now(visit)).toEqual(atHome);
    expect(await move(visit, { to: iso(MON, "15:30") })).toMatchObject({ code: "saved" });
  });

  it("over an absence, another visit, a private booking or a Google event", async () => {
    const visit = await online();
    await prisma.flowkoAbsence.create({
      data: { memberId: ana.memberId, startDate: new Date(MON), endDate: new Date(MON) },
    });
    expect(await move(visit)).toEqual({ code: "taken" });
    const TUE = "2027-02-16";
    await byStaff.book(TUE, "09:00");
    await place([{ person: ana, start: at(TUE, "11:00"), steps: CUT, notOnCalendar: true }]);
    const googleBusy = busyAt([iso(TUE, "13:10"), iso(TUE, "13:20")]);
    // 13:20 is free, but the page never offers it: it would tell when the private event ends.
    for (const time of ["08:45", "11:15", "13:00", "13:20"]) {
      expect(await move(visit, { to: iso(TUE, time), googleBusy })).toEqual({ code: "taken" });
    }
    expect(await now(visit)).toEqual(atHome);
    expect(await move(visit, { to: iso(TUE, "13:30"), googleBusy })).toMatchObject({ code: "saved" });
  });

  it("its own place is free on the calendar and in Google, so half an hour later is possible; a private event is not", async () => {
    const colour = await byStaff.book(FRI, "09:00", [salon.services.colour]); // 09:00–09:30, waiting, 10:10–10:40
    if (colour.status !== "created") throw new Error("fixture: not created");
    const own: Array<[string, string]> = [
      [iso(FRI, "09:00"), iso(FRI, "09:30")],
      [iso(FRI, "10:10"), iso(FRI, "10:40")],
    ];
    const over = { from: iso(FRI, "09:00"), to: iso(FRI, "09:15") };
    const dentist: [string, string] = [iso(FRI, "10:40"), iso(FRI, "11:00")];
    expect(await move(colour, { ...over, googleBusy: busyAt(...own, dentist) })).toEqual({ code: "taken" });
    expect(await move(colour, { ...over, googleBusy: busyAt(...own) })).toEqual({
      code: "saved",
      date: FRI,
      time: "09:15",
    });
  });

  it("it keeps its own length and steps, also if the salon has changed the service since", async () => {
    const colour = await byStaff.book(FRI, "09:00", [salon.services.colour]);
    if (colour.status !== "created") throw new Error("fixture: not created");
    await prisma.flowkoService.update({
      where: { id: salon.services.colour },
      data: { name: "Barvanje las", steps: [{ kind: "busy", minutes: 10 }] },
    });
    const from = iso(FRI, "09:00");
    // 100 minutes, so 14:30 is over the end of the shift.
    expect(await move(colour, { from, to: iso(MON, "14:30") })).toEqual({ code: "taken" });
    expect(await move(colour, { from, to: iso(MON, "14:15") })).toMatchObject({ code: "saved" });
    const { endTime, flowkoBookingSteps } = await stored(colour);
    expect(endTime.toISOString()).toBe(iso(MON, "15:55"));
    expect(flowkoBookingSteps.map((s) => [s.kind, s.serviceName, s.startTime.toISOString()])).toEqual([
      ["busy", "Barvanje", iso(MON, "14:15")],
      ["processing", "Barvanje", iso(MON, "14:45")],
      ["busy", "Barvanje", iso(MON, "15:25")],
    ]);
  });

  it("after „taken“ the calendar is asked anew, so the page does not offer the same time again", async () => {
    const forget = vi.spyOn(keptGoogleBusyFor, "forget");
    const visit = await online();
    const googleBusy = busyAt([iso(MON, "10:00"), iso(MON, "10:10")]);
    expect(await move(visit, { googleBusy })).toEqual({ code: "taken" });
    expect(forget.mock.calls).toEqual([[ana.userId]]);
    forget.mockRestore();
  });
});

describe("Google at the save of a move (U42)", () => {
  const silent: AskGoogle = async () => ({ busy: [], unavailable: true });

  it("is asked anew about the new day", async () => {
    const asked: string[] = [];
    const googleBusy: AskGoogle = async (userId, range) => {
      asked.push(`${userId} ${new Date(range.start).toISOString()} ${new Date(range.end).toISOString()}`);
      return { busy: [], unavailable: false };
    };
    expect(await move(await online(), { googleBusy })).toEqual(SAVED);
    expect(asked).toEqual([`${ana.userId} ${iso(MON, "00:00")} ${iso("2027-02-16", "00:00")}`]);
  });

  it("silent and free by the calendar: it did not work, never taken", async () => {
    const visit = await online();
    const throws: AskGoogle = async () => {
      throw new Error("no answer");
    };
    for (const googleBusy of [silent, throws]) {
      expect(await save(visit, { googleBusy })).toEqual({ answer: { code: "failed" }, moved: null });
    }
    expect(await now(visit)).toEqual(atHome);
  });

  it("silent and occupied on the calendar: taken", async () => {
    const visit = await online();
    await byStaff.book(MON, "10:00");
    expect(await move(visit, { googleBusy: silent })).toEqual({ code: "taken" });
  });

  it("is waited for 3 seconds", async () => {
    const visit = await online();
    const before = Date.now();
    expect(await move(visit, { googleBusy: () => new Promise(() => undefined) })).toEqual({ code: "failed" });
    expect(Date.now() - before).toBeGreaterThan(2900);
    expect(Date.now() - before).toBeLessThan(4000);
  });
});

describe("in the same moment (U42)", () => {
  /** Runs `first` in a transaction and leaves it open until `end` is called; resolves once `first` is done. */
  async function openTransaction(first: (tx: Prisma.TransactionClient) => Promise<unknown>) {
    let end = () => {};
    const held = new Promise<void>((resolve) => {
      end = resolve;
    });
    let begun = () => {};
    const started = new Promise<void>((resolve) => {
      begun = resolve;
    });
    const done = prisma.$transaction(async (tx) => {
      await first(tx);
      begun();
      await held;
    });
    // A failure in `first` shows as that failure, not as a wait without end.
    await Promise.race([started, done]);
    return { end, done };
  }
  /** `second` starts while `first` is written but not committed, has to wait for it, and then answers. */
  async function onTopOf<T>(
    first: (tx: Prisma.TransactionClient) => Promise<unknown>,
    second: () => Promise<T>
  ): Promise<T> {
    const open = await openTransaction(first);
    const answer = second();
    const state = await Promise.race([
      answer.then(
        () => "answered",
        () => "refused"
      ),
      new Promise((resolve) => setTimeout(() => resolve("waiting"), 400)),
    ]);
    open.end();
    await open.done;
    expect(state).toBe("waiting");
    return answer;
  }
  const inTx =
    (visit: Visit, over: Move = {}) =>
    (tx: Prisma.TransactionClient) =>
      saveCustomerMove(
        tx,
        { uid: visit.uid, from: iso(FRI, "13:00"), to: iso(MON, "10:00"), sessionUserId: null, ...over },
        NOW,
        { googleBusy: nothingInGoogle }
      );

  it("the first try is saved between the two readings of its repeat: the repeat hears that it is moved", async () => {
    const visit = await online();
    let reads = 0;
    const db = prisma.$extends({
      query: {
        booking: {
          async findUnique({ args, query }) {
            const found = await query(args);
            reads += 1;
            if (reads === 1) expect(await move(visit)).toEqual(SAVED);
            return found;
          },
        },
      },
    });
    const asked = { uid: visit.uid, from: iso(FRI, "13:00"), to: iso(MON, "10:00"), sessionUserId: null };
    const { answer, moved } = await saveCustomerMove(db as unknown as FlowkoDb, asked, NOW, {
      googleBusy: nothingInGoogle,
    });
    expect({ answer, moved }).toEqual({ answer: SAVED, moved: null });
    expect(await history(visit)).toHaveLength(2);
  });

  it("two windows of one customer with two times: one move, the other window reads that it has changed", async () => {
    const visit = await online();
    const [one, other] = await Promise.all([move(visit), move(visit, { to: iso(MON, "11:00") })]);
    expect([one.code, other.code].sort()).toEqual(["changed", "saved"]);
    const start = iso(MON, one.code === "saved" ? "10:00" : "11:00");
    expect(await now(visit)).toEqual({ ...moved, start });
  });

  it("two customers for one time: one gets it, for the other it is taken and her visit stays", async () => {
    const visits = [await online(), await online(iso(FRI, "14:00"))];
    const answers = await Promise.all([move(visits[0]), move(visits[1], { from: iso(FRI, "14:00") })]);
    expect(answers.map(({ code }) => code).sort()).toEqual(["saved", "taken"]);
    const starts = (await Promise.all(visits.map(now))).map(({ start }) => start);
    const [lost] = answers[0].code === "taken" ? ["13:00"] : ["14:00"];
    expect(starts.sort()).toEqual([iso(FRI, lost), iso(MON, "10:00")].sort());
  });

  it("a customer who moves and one who books that time: one of them gets it", async () => {
    for (const time of ["09:00", "10:00", "11:00", "12:00"]) {
      const visit = await online(iso(FRI, time));
      const booking = online(iso(MON, time)).then(
        () => "saved",
        (error: Error) => error.message
      );
      const [mover, booker] = await Promise.all([
        move(visit, { from: iso(FRI, time), to: iso(MON, time) }),
        booking,
      ]);
      expect([mover.code, booker]).toEqual(
        mover.code === "saved" ? ["saved", "fixture: taken"] : ["taken", "saved"]
      );
    }
  });

  it("reception books that time: whoever is first has it", async () => {
    const visit = await online();
    const answer = await onTopOf(
      (tx) =>
        lockWorkerAdvisory(tx, ana.userId).then(() =>
          tx.booking.create({
            data: {
              uid: `v-teku-${ana.userId}`,
              title: "Termin",
              startTime: new Date(at(MON, "09:45")),
              endTime: new Date(at(MON, "10:15")),
              status: "ACCEPTED",
              user: { connect: { id: ana.userId } },
              eventType: { connect: { id: ana.eventTypeId } },
            },
          })
        ),
      () => move(visit)
    );
    expect(answer).toEqual({ code: "taken" });
    expect(await now(visit)).toEqual(atHome);
  });

  it("reception moves the visit first: changed, and it stands where reception put it", async () => {
    const visit = await online();
    const answer = await onTopOf(
      (tx) => byStaff.move(visit, iso(MON, "14:00"), tx),
      () => move(visit)
    );
    expect(answer).toEqual({ code: "changed" });
    expect(await now(visit)).toEqual({ ...moved, start: iso(MON, "14:00") });
  });

  it("the customer moves it first: reception moves it from its new time", async () => {
    const visit = await online();
    const staff = await onTopOf(inTx(visit), () => byStaff.move(visit, iso(MON, "14:00")));
    expect(staff.status).toBe("moved");
    expect(await now(visit)).toEqual({ ...moved, start: iso(MON, "14:00"), moves: 2 });
    expect((await history(visit))[2].details).toEqual({
      fromStart: iso(MON, "10:00"),
      toStart: iso(MON, "14:00"),
    });
  });

  it("the visit is cancelled between the reading and the write: changed, it stays cancelled at its old time", async () => {
    const visit = await online();
    expect(
      await onTopOf(
        (tx) => byStaff.cancel(visit, tx),
        () => save(visit)
      )
    ).toEqual({
      answer: { code: "changed" },
      moved: null,
    });
    expect(await now(visit)).toEqual({ ...atHome, status: "CANCELLED" });
  });

  it("the customer cancels in another window between the reading and the write: the same", async () => {
    const visit = await online();
    const answer = await onTopOf(
      (tx) => cancelBusinessBookingAsCustomer(tx, { uid: visit.uid, sessionUserId: null }, NOW, quiet),
      () => move(visit)
    );
    expect(answer).toEqual({ code: "changed" });
    expect(await now(visit)).toEqual({ ...atHome, status: "CANCELLED" });
  });

  it("the link is renewed between the reading and the write: changed, the old link moves nothing", async () => {
    const visit = await online();
    expect(
      await onTopOf(
        (tx) => byStaff.correct(visit, tx),
        () => move(visit)
      )
    ).toEqual({ code: "changed" });
    expect((await stored(visit)).uid).not.toBe(visit.uid);
    expect(await now(visit)).toEqual(atHome);
  });

  it("a service is removed between the reading and the write: changed, and the visit keeps its time", async () => {
    const visit = await online();
    const answer = await onTopOf(
      (tx) => tx.flowkoService.delete({ where: { id: salon.services.cut } }),
      () => move(visit)
    );
    expect(answer).toEqual({ code: "changed" });
    expect(await now(visit)).toEqual(atHome);
  });

  it("another booking of the worker for exactly this time, written past her calendar: taken", async () => {
    const visit = await online();
    const answer = await onTopOf(
      (tx) =>
        tx.booking.create({
          data: {
            uid: `mimo-${ana.userId}`,
            title: "Termin",
            startTime: new Date(at(MON, "10:00")),
            endTime: new Date(at(MON, "10:30")),
            status: "ACCEPTED",
            user: { connect: { id: ana.userId } },
          },
        }),
      () => move(visit)
    );
    expect(answer).toEqual({ code: "taken" });
    expect(await now(visit)).toEqual(atHome);
  });

  it("cancelled or corrected a moment after the move: both count, at the new time", async () => {
    const [one, other] = [await online(), await online(iso(FRI, "14:00"))];
    await onTopOf(inTx(one), () => byStaff.cancel(one));
    expect(await now(one)).toEqual({ ...moved, status: "CANCELLED" });
    const to = iso(MON, "11:00");
    await onTopOf(inTx(other, { from: iso(FRI, "14:00"), to }), () => byStaff.correct(other));
    expect(await now(other)).toEqual({ ...moved, start: to });
    expect((await stored(other)).uid).not.toBe(other.uid);
  });

  it("the worker's day is held too long: it did not work, nothing is written", async () => {
    const visit = await online();
    const staff = await openTransaction((tx) => lockWorkerAdvisory(tx, ana.userId));
    const answer = await save(visit);
    staff.end();
    await staff.done.catch(() => undefined);
    expect(answer).toEqual({ answer: { code: "failed" }, moved: null });
    expect(await now(visit)).toEqual(atHome);
    expect(await move(visit)).toEqual(SAVED);
  }, 20_000);

  it("the worker's day is held by this very request, sent before and slow: the second try hears that it is moved", async () => {
    const visit = await online();
    const slow = prisma.$transaction(
      async (tx) => {
        await inTx(visit)(tx);
        await new Promise((resolve) => setTimeout(resolve, 5_600));
      },
      { timeout: 15_000 }
    );
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(await save(visit)).toEqual({ answer: SAVED, moved: null });
    await slow;
    expect(await now(visit)).toEqual(moved);
  }, 20_000);
});

describe("at most 5 moves by the customer in 24 hours (U42)", () => {
  const hour = 3_600_000;
  /** Back and forth between Friday at 13:00 and Monday at 10:00, so many times. */
  const moveTimes = async (visit: Visit, times: number) => {
    const [home, away] = [iso(FRI, "13:00"), iso(MON, "10:00")];
    for (let i = 0; i < times; i++) {
      const [from, to] = i % 2 === 0 ? [home, away] : [away, home];
      expect(await move(visit, { from, to })).toMatchObject({ code: "saved" });
    }
  };

  it("the sixth is refused, and is possible again a day after the first", async () => {
    const visit = await online();
    await moveTimes(visit, 5);
    const back = { from: iso(MON, "10:00"), to: iso(MON, "12:00") };
    expect(await move(visit, back)).toEqual({ code: "changed" });
    expect(await now(visit)).toEqual({ ...moved, moves: 5 });
    // The repeat of the fifth is no sixth.
    expect(await move(visit)).toEqual(SAVED);
    expect(await move(visit, { ...back, now: new Date(NOW.getTime() + 24 * hour) })).toMatchObject({
      code: "saved",
    });
  });

  it("two requests at once with one move left: one is saved", async () => {
    const visit = await online();
    await moveTimes(visit, 4);
    const answers = await Promise.all([move(visit), move(visit, { to: iso(MON, "12:00") })]);
    expect(answers.map(({ code }) => code).sort()).toEqual(["changed", "saved"]);
    expect((await now(visit)).moves).toBe(5);
  });

  it("the last move is used up while this one is being saved, and the visit stands there again: refused", async () => {
    const visit = await online();
    await moveTimes(visit, 4);
    const googleBusy = meanwhile(async () => {
      expect(await move(visit, { to: iso(MON, "12:00") })).toMatchObject({ code: "saved" });
      await byStaff.move(visit, iso(FRI, "13:00"));
    });
    expect(await move(visit, { googleBusy })).toEqual({ code: "changed" });
    expect((await now(visit)).start).toBe(iso(FRI, "13:00"));
  });
});

describe("the change of clocks, on the last Sunday of March (U42)", () => {
  const SAT = "2027-03-27";
  const SUN = "2027-03-28";
  const week = new Date("2027-03-20T05:00:00Z");
  // It is Easter Sunday too; the salon works.
  beforeEach(() => settings({ openHolidays: [SUN] }));

  it("from Saturday to Sunday and back: the hours of the clock, and the length stays", async () => {
    const visit = await online(iso(SAT, "09:00"));
    expect([iso(SAT, "09:00"), iso(SUN, "09:00")]).toEqual([
      "2027-03-27T08:00:00.000Z",
      "2027-03-28T07:00:00.000Z",
    ]);
    const there = { from: iso(SAT, "09:00"), to: "2027-03-28T07:00:00.000Z", now: week };
    const saved = { code: "saved", date: SUN, time: "09:00" };
    expect(await move(visit, there)).toEqual(saved);
    expect(await move(visit, there)).toEqual(saved);
    expect((await stored(visit)).endTime.toISOString()).toBe("2027-03-28T07:30:00.000Z");
    // The first and the last start of that day; an hour earlier or later is outside the hours.
    for (const [to, code] of [
      ["2027-03-28T05:45:00.000Z", "taken"],
      ["2027-03-28T13:45:00.000Z", "taken"],
      ["2027-03-28T13:30:00.000Z", "saved"],
    ]) {
      expect((await move(visit, { from: iso(SUN, "09:00"), to, now: week })).code).toBe(code);
    }
    const home = { from: iso(SUN, "15:30"), to: "2027-03-27T08:00:00.000Z", now: week };
    expect(await move(visit, home)).toEqual({ code: "saved", date: SAT, time: "09:00" });
  });

  it("the deadline counts hours that pass: 24 of them are 25 on the clock", async () => {
    const visit = await online(iso(SUN, "13:00"));
    const to = iso("2027-03-30", "10:00");
    const asked = { from: iso(SUN, "13:00"), to };
    expect(await move(visit, { ...asked, now: new Date(at(SAT, "12:01")) })).toEqual({ code: "changed" });
    expect(await move(visit, { ...asked, now: new Date(at(SAT, "12:00")) })).toMatchObject({ code: "saved" });
  });
});
