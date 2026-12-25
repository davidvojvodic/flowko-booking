// @vitest-environment node
// Flowko U41: a customer books on the page, on a real Postgres: what is written, who gets the visit, what is refused
// and what happens when two requests arrive in the same moment. Google is a stub; mails are in rezervacija/termin/after.integration-test.ts.
// Runs only with VITEST_MODE=integration against the throwaway database.
import type { OnlineSaveAnswer, OnlineSaveInput } from "@calcom/lib/flowkoBusiness/onlineRequests";
import { createInMemoryRateLimiter, type InMemoryRateLimiter } from "@calcom/lib/rateLimit";
import prisma from "@calcom/prisma";
import type { Prisma } from "@calcom/prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { cancelBusinessBooking, moveBusinessBooking } from "./bookingChange";
import { correctBusinessCustomer } from "./bookingCorrect";
import { loadOnlineVisit } from "./bookingDay";
import { createBusinessBooking } from "./bookingWriter";
import { getDeskDay } from "./desk";
import { type OnlineSaveDeps, saveOnlineVisit } from "./onlineBooking";
import { type AskGoogle, keptGoogleBusyFor } from "./onlineGoogle";
import {
  addWorker,
  at,
  COLOUR,
  CUT,
  iso,
  makeSalon,
  nothingInGoogle,
  openPage,
  type Person,
  type Placed,
  place,
  type Salon,
  TZ,
} from "./onlineSalon.fixture";
import { lockOnlineTurn, lockWorkerAdvisory } from "./workerLock";

// The limiter that counts in this process, for the tests of the limits only (without it every test is let through).
const counter = vi.hoisted(() => ({ limiter: null as InMemoryRateLimiter | null }));
vi.mock("@calcom/lib/rateLimit", async (importOriginal) => {
  const original = await importOriginal<typeof import("@calcom/lib/rateLimit")>();
  return { ...original, rateLimiter: () => counter.limiter ?? original.rateLimiter() };
});

const NOW = new Date("2027-02-10T05:00:00Z"); // Wed 06:00 in Ljubljana
const THU = "2027-02-11";
const CUT_CENTS = 2500;

let count = 0;
let salon: Salon;
let ana: Person;
let bor: Person;

/** Ana and Bor work 08:00 to 16:00 every day; both do both services. Moško striženje takes 30 minutes. */
beforeEach(async () => {
  counter.limiter = null;
  count += 1;
  salon = await makeSalon(`Naroci${count}`);
  ana = await addWorker(salon, "Ana", [{ from: "08:00", to: "16:00" }]);
  bor = await addWorker(salon, "Bor", [{ from: "08:00", to: "16:00" }]);
  await openPage(salon);
  await prisma.flowkoService.update({ where: { id: salon.services.cut }, data: { priceCents: CUT_CENTS } });
});

let customers = 0;
/** A form of a new customer: a haircut with Ana on Thursday at 09:00. */
function form(over: Partial<OnlineSaveInput> = {}): OnlineSaveInput {
  customers += 1;
  return {
    slug: salon.slug,
    serviceIds: [salon.services.cut],
    workerId: ana.memberId,
    start: iso(THU, "09:00"),
    minutes: 30,
    priceCents: CUT_CENTS,
    formKey: crypto.randomUUID(),
    name: "Marija Novak",
    phone: `040 ${String(100_000 + customers)}`,
    email: `stranka${customers}@example.com`,
    website: "",
    ...over,
  };
}
const save = (input: OnlineSaveInput, deps: OnlineSaveDeps = {}) =>
  saveOnlineVisit(prisma, input, NOW, { googleBusy: nothingInGoogle, ...deps });
const answerTo = async (input: OnlineSaveInput, deps?: OnlineSaveDeps): Promise<OnlineSaveAnswer> =>
  (await save(input, deps)).answer;
/** Reception books a haircut for Ana or Bor, as on the desk. */
const byStaff = (person: Person, time: string, date = THU) =>
  createBusinessBooking(
    prisma,
    salon.ownerUserId,
    {
      workerMemberId: person.memberId,
      serviceIds: [salon.services.cut],
      start: new Date(at(date, time)),
      customer: { name: "Stranka salona", phone: "041 222 333" },
      confirmOverride: false,
    },
    NOW,
    { googleBusy: nothingInGoogle, sendMails: false, syncGoogle: async () => undefined }
  );
const codes = (answers: OnlineSaveAnswer[]) => answers.map((answer) => answer.code).sort();
const visits = () =>
  prisma.booking.findMany({
    where: { userId: { in: [ana.userId, bor.userId] } },
    select: { id: true, userId: true, startTime: true, status: true },
    orderBy: { id: "asc" },
  });

describe("a visit booked on the page", () => {
  it("stands on the calendar like any other, made by the customer", async () => {
    const input = form({ name: " Marija Novak ", email: "Marija@Example.com", phone: "040 111 222" });
    const { answer, bookingId } = await save(input);
    expect(answer).toEqual({
      code: "saved",
      timeZone: TZ,
      date: THU,
      start: iso(THU, "09:00"),
      end: iso(THU, "09:30"),
      services: ["Moško striženje"],
      worker: "Ana",
    });
    const booking = await prisma.booking.findUniqueOrThrow({
      where: { id: bookingId ?? 0 },
      select: {
        eventTypeId: true,
        userId: true,
        status: true,
        title: true,
        location: true,
        startTime: true,
        attendees: { select: { name: true, email: true, phoneNumber: true, locale: true, timeZone: true } },
        flowkoBookingSteps: { select: { kind: true, serviceId: true, startTime: true, endTime: true } },
        flowkoBookingActions: {
          select: { action: true, actorMemberId: true, actorName: true, userId: true, details: true },
        },
        flowkoOnlineVisit: {
          select: { businessId: true, formKey: true, totalPriceCents: true, createdAt: true },
        },
      },
    });
    expect(booking).toEqual({
      eventTypeId: ana.eventTypeId,
      userId: ana.userId,
      status: "ACCEPTED",
      title: expect.stringContaining("Moško striženje"),
      location: "Lipova ulica 8, Celje",
      startTime: new Date(at(THU, "09:00")),
      attendees: [
        {
          name: "Marija Novak",
          email: "marija@example.com",
          phoneNumber: "+38640111222",
          locale: "sl",
          timeZone: TZ,
        },
      ],
      flowkoBookingSteps: [
        {
          kind: "busy",
          serviceId: salon.services.cut,
          startTime: new Date(at(THU, "09:00")),
          endTime: new Date(at(THU, "09:30")),
        },
      ],
      flowkoBookingActions: [
        {
          action: "CREATED",
          actorMemberId: null,
          actorName: "Marija Novak",
          userId: null,
          details: { by: "customer" },
        },
      ],
      flowkoOnlineVisit: {
        businessId: salon.id,
        formKey: input.formKey,
        totalPriceCents: CUT_CENTS,
        createdAt: NOW,
      },
    });
  });
});

describe("the calendar's read", () => {
  it("says which visits were booked online, also after a move, and that the customer made them", async () => {
    const { bookingId } = await save(form());
    await byStaff(ana, "11:00");
    const google = { googleBusy: nothingInGoogle };
    const rows = async () => {
      const view = await getDeskDay(prisma, salon.ownerUserId, { date: THU }, NOW, google);
      return view.days[0].bookings.map(({ online, start, actions }) => ({
        online,
        start,
        history: actions.map(({ kind, byCustomer }) => ({ kind, byCustomer })),
      }));
    };
    const staff = {
      online: false,
      start: iso(THU, "11:00"),
      history: [{ kind: "CREATED", byCustomer: false }],
    };
    const made = { kind: "CREATED", byCustomer: true };
    expect(await rows()).toEqual([{ online: true, start: iso(THU, "09:00"), history: [made] }, staff]);
    await moveBusinessBooking(
      prisma,
      salon.ownerUserId,
      { bookingId: bookingId ?? 0, start: new Date(at(THU, "10:00")), confirmOverride: false },
      NOW,
      { ...google, sendMails: false, syncGoogle: async () => undefined }
    );
    expect(await rows()).toEqual([
      {
        online: true,
        start: iso(THU, "10:00"),
        history: [made, { kind: "RESCHEDULED", byCustomer: false }],
      },
      staff,
    ]);
  });
});

describe("what reception does with a visit booked on the page", () => {
  const google = { googleBusy: nothingInGoogle };
  const quiet = { sendMails: false, syncGoogle: async () => undefined };
  const day = async () =>
    (await getDeskDay(prisma, salon.ownerUserId, { date: THU }, NOW, google)).days[0].bookings;

  it("stays marked when the customer's details are corrected", async () => {
    const { bookingId } = await save(form());
    const customer = { name: "Marija Novak Kos", phone: "040 111 222", email: "marija.kos@example.com" };
    await correctBusinessCustomer(prisma, salon.ownerUserId, { bookingId: bookingId ?? 0, customer }, quiet);
    const [visit] = await day();
    expect(visit).toMatchObject({ online: true, customer: { name: "Marija Novak Kos" } });
  });

  it("handed to another worker it is a new visit made by staff, without the mark", async () => {
    const { bookingId } = await save(form());
    const handed = await byStaff(bor, "09:00");
    expect(handed.status).toBe("created");
    await cancelBusinessBooking(
      prisma,
      salon.ownerUserId,
      { bookingId: bookingId ?? 0, reason: null, handoverToMemberId: bor.memberId },
      NOW,
      quiet
    );
    expect(await day()).toMatchObject([{ memberId: bor.memberId, online: false, cancelled: null }]);
  });
});

describe("the same form twice", () => {
  it("gives the answer of the first time, no second visit and nothing to send", async () => {
    const input = form();
    const first = await save(input);
    expect(first.bookingId).not.toBeNull();
    // Also when the salon has closed the page and changed the price since.
    await prisma.flowkoBusiness.update({ where: { id: salon.id }, data: { onlinePageOn: false } });
    await prisma.flowkoService.update({ where: { id: salon.services.cut }, data: { priceCents: 9900 } });
    expect(await save(input)).toEqual({ answer: first.answer, bookingId: null });
    expect(await visits()).toHaveLength(1);
  });

  it.each([
    ["by name", () => ana.memberId],
    ["by „Kdorkoli“", () => null],
  ])("a double tap at the same second %s: one visit, both read the same", async (_name, workerId) => {
    const input = form({ workerId: workerId() });
    const results = await Promise.all([save(input), save(input), save(input)]);
    expect(await visits()).toHaveLength(1);
    expect(results.filter((result) => result.bookingId !== null)).toHaveLength(1);
    expect(results[0].answer.code).toBe("saved");
    expect(results[1].answer).toEqual(results[0].answer);
    expect(results[2].answer).toEqual(results[0].answer);
  });

  it("with another time, person, service or contact it is no repeat: back to the choice, nothing saved", async () => {
    const input = form();
    expect((await answerTo(input)).code).toBe("saved");
    for (const over of [
      { start: iso(THU, "11:00") },
      { workerId: bor.memberId },
      { serviceIds: [salon.services.colour], minutes: 100, priceCents: null },
      { email: "nekdo@example.com" },
      { phone: "041 999 888" },
    ]) {
      expect(await answerTo({ ...input, ...over })).toEqual({ code: "changed" });
    }
    expect(await visits()).toHaveLength(1);
  });

  it("a key used in another salon says nothing about it, also in the same moment", async () => {
    const other = await makeSalon(`Drugje${count}`);
    const cene = await addWorker(other, "Cene", [{ from: "08:00", to: "16:00" }]);
    await openPage(other);
    const here = form();
    const there = {
      ...here,
      slug: other.slug,
      serviceIds: [other.services.cut],
      workerId: cene.memberId,
      priceCents: null,
    };
    const answers = await Promise.all([answerTo(here), answerTo(there)]);
    expect(codes(answers)).toEqual(["changed", "saved"]);
    expect(await answerTo(answers[0].code === "saved" ? there : here)).toEqual({ code: "changed" });
    expect(await prisma.flowkoOnlineVisit.count({ where: { formKey: here.formKey } })).toBe(1);
  });

  it("after the visit was cancelled it leads back to the choice", async () => {
    const input = form();
    const { bookingId } = await save(input);
    await prisma.booking.update({ where: { id: bookingId ?? 0 }, data: { status: "CANCELLED" } });
    expect(await answerTo(input)).toEqual({ code: "changed" });
  });
});

describe("in the same moment", () => {
  it("two customers for the same time: one gets it, for the other it is taken", async () => {
    const answers = await Promise.all([answerTo(form()), answerTo(form())]);
    expect(codes(answers)).toEqual(["saved", "taken"]);
    expect(await visits()).toHaveLength(1);
  });

  it("a customer and reception: one of them gets it", async () => {
    for (const time of ["09:00", "10:00", "11:00", "12:00"]) {
      const [customer, staff] = await Promise.all([
        answerTo(form({ start: iso(THU, time) })),
        byStaff(ana, time),
      ]);
      expect([customer.code, staff.status]).toEqual(
        customer.code === "saved" ? ["saved", "needs_confirm"] : ["taken", "created"]
      );
    }
    expect(await visits()).toHaveLength(4);
  });

  /** Runs `first` in a transaction and leaves it open until `end` is called; resolves once `first` is done. */
  async function openTransaction(first: (tx: Prisma.TransactionClient) => Promise<void>) {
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

  it.each([
    ["by name", () => ana.memberId],
    ["by „Kdorkoli“", () => null],
  ])("%s: waits for whoever is writing on that worker's day, and then sees it", async (_name, workerId) => {
    await prisma.flowkoBusinessMember.update({ where: { id: bor.memberId }, data: { online: false } });
    // Reception is entering 08:45 to 09:15: it overlaps 09:00 but is another time.
    const staff = await openTransaction(async (tx) => {
      await lockWorkerAdvisory(tx, ana.userId);
      await tx.booking.create({
        data: {
          uid: `v-teku-${ana.userId}`,
          title: "Termin",
          startTime: new Date(at(THU, "08:45")),
          endTime: new Date(at(THU, "09:15")),
          status: "ACCEPTED",
          user: { connect: { id: ana.userId } },
          eventType: { connect: { id: ana.eventTypeId } },
        },
      });
    });
    const customer = answerTo(form({ workerId: workerId() }));
    const first = await Promise.race([
      customer.then(() => "answered"),
      new Promise((resolve) => setTimeout(() => resolve("waiting"), 400)),
    ]);
    staff.end();
    await staff.done;
    expect(first).toBe("waiting");
    expect(await customer).toEqual({ code: "taken" });
  });

  it("staff do not wait for the online turn of the business", async () => {
    const turn = await openTransaction((tx) => lockOnlineTurn(tx, salon.id));
    const customer = answerTo(form());
    expect((await byStaff(ana, "09:00")).status).toBe("created");
    turn.end();
    await turn.done;
    expect(await customer).toEqual({ code: "taken" });
  });
});

describe("at most 3 upcoming online visits of a customer", () => {
  const times = ["09:00", "10:00", "11:00", "12:00", "13:00"].map((time) => iso(THU, time));

  it("by the same e-mail or the same phone, however they are typed", async () => {
    const mail = "Stalna@Example.com";
    const phone = "040 555 666";
    expect((await answerTo(form({ start: times[0], email: mail }))).code).toBe("saved");
    expect((await answerTo(form({ start: times[1], phone }))).code).toBe("saved");
    // One visit under each: together with this one there are three, one of them under both.
    expect((await answerTo(form({ start: times[2], email: mail, phone }))).code).toBe("saved");
    const both = { email: " stalna@example.com", phone: "+386 40 555 666" };
    expect(await answerTo(form({ start: times[3], ...both }))).toEqual({ code: "limit" });
    // Under the e-mail alone there are only two.
    expect((await answerTo(form({ start: times[3], email: mail }))).code).toBe("saved");
    expect(await answerTo(form({ start: times[4], email: mail }))).toEqual({ code: "limit" });
    expect(await visits()).toHaveLength(4);
  });

  it("two forms in the same moment with two visits already: one is saved", async () => {
    const same = { email: "dvakrat@example.com", phone: "040 777 888" };
    for (const start of times.slice(0, 2)) await answerTo(form({ start, ...same }));
    const answers = await Promise.all([
      answerTo(form({ start: times[2], ...same })),
      answerTo(form({ start: times[3], ...same, workerId: bor.memberId })),
    ]);
    expect(codes(answers)).toEqual(["limit", "saved"]);
    expect(await visits()).toHaveLength(3);
  });

  it("visits entered by staff, cancelled ones, past ones and those in another salon do not count", async () => {
    const same = { email: "stalna@example.com", phone: "041 222 333" }; // the phone reception enters in byStaff
    await byStaff(ana, "08:00");
    const cancelled = await save(form({ start: times[0], ...same }));
    await prisma.booking.update({ where: { id: cancelled.bookingId ?? 0 }, data: { status: "CANCELLED" } });
    const past = await save(form({ start: times[0], ...same }));
    await prisma.booking.update({
      where: { id: past.bookingId ?? 0 },
      data: { startTime: new Date(at("2027-02-09", "09:00")), endTime: new Date(at("2027-02-09", "09:30")) },
    });
    const other = await makeSalon(`Limit${count}`);
    const cene = await addWorker(other, "Cene", [{ from: "08:00", to: "16:00" }]);
    await openPage(other);
    const there = {
      slug: other.slug,
      serviceIds: [other.services.cut],
      workerId: cene.memberId,
      priceCents: null,
    };
    expect((await answerTo(form({ ...there, ...same }))).code).toBe("saved");

    for (const start of times.slice(1, 4)) {
      expect((await answerTo(form({ start, ...same }))).code).toBe("saved");
    }
    expect(await answerTo(form({ start: times[4], ...same }))).toEqual({ code: "limit" });
  });
});

describe("„Kdorkoli“", () => {
  const anyone = (over: Partial<OnlineSaveInput> = {}) => form({ workerId: null, ...over });
  const chosenFor = async (over: Partial<OnlineSaveInput> = {}, deps?: OnlineSaveDeps) => {
    const answer = await answerTo(anyone(over), deps);
    return answer.code === "saved" ? answer.worker : answer.code;
  };
  const MON = "2027-02-08";
  const SUN = "2027-02-14";
  const NEXT_MON = "2027-02-15";
  const cut = (person: Person, date: string, time: string, notOnCalendar = false): Placed => ({
    person,
    start: at(date, time),
    steps: CUT,
    notOnCalendar,
  });

  it("goes to whoever is free and has the fewest visits that day; all visits on the calendar count, past ones too", async () => {
    await place([cut(ana, THU, "08:00"), cut(ana, THU, "13:00"), cut(bor, THU, "08:00")]);
    expect(await chosenFor()).toBe("Bor");
    // Now both have two: equal in the week too, so the first in calendar order.
    expect(await chosenFor({ start: iso(THU, "10:00") })).toBe("Ana");
    expect(await chosenFor({ start: iso(THU, "11:00") })).toBe("Bor");
  });

  it("if equal, to the fewest from Monday to Sunday; the week before and after do not count", async () => {
    await place([cut(ana, MON, "09:00"), cut(bor, "2027-02-07", "09:00"), cut(bor, NEXT_MON, "09:00")]);
    expect(await chosenFor()).toBe("Bor");
    await place([cut(bor, SUN, "15:30"), cut(bor, SUN, "15:00")]);
    // Ana 1, Bor 3 in the week; Bor 1, Ana 0 on the day.
    expect(await chosenFor({ start: iso(THU, "10:00") })).toBe("Ana");
  });

  it("if equal in the week too, to the first in the order of the calendar, as the owner has set it", async () => {
    await prisma.flowkoBusinessMember.update({ where: { id: ana.memberId }, data: { position: 90 } });
    expect(await chosenFor()).toBe("Bor");
  });

  it("cancelled visits and private bookings do not count, but a private booking holds its time", async () => {
    await place([cut(ana, THU, "13:00")]);
    await prisma.booking.updateMany({ where: { userId: ana.userId }, data: { status: "CANCELLED" } });
    await place([cut(ana, THU, "14:00", true), cut(ana, THU, "15:00", true)]);
    expect(await chosenFor({ start: iso(THU, "15:00") })).toBe("Bor");
    expect(await chosenFor({ start: iso(THU, "09:00") })).toBe("Ana");
  });

  it("two in the same moment: both are saved, each with another person, a third reads taken", async () => {
    const answers = await Promise.all([answerTo(anyone()), answerTo(anyone()), answerTo(anyone())]);
    expect(codes(answers)).toEqual(["saved", "saved", "taken"]);
    expect((await visits()).map((visit) => visit.userId).sort()).toEqual([ana.userId, bor.userId].sort());
  });

  it("taken by reception a moment ago: the next one gets the visit", async () => {
    const takesAna: AskGoogle = async (userId, range) => {
      if (userId === ana.userId) await byStaff(ana, "09:00");
      return nothingInGoogle(userId, range);
    };
    expect(await chosenFor({}, { googleBusy: takesAna })).toBe("Bor");
    expect(await visits()).toHaveLength(2);
  });

  it("only among those who are online and do every service", async () => {
    await prisma.flowkoBusinessMember.update({ where: { id: ana.memberId }, data: { online: false } });
    expect(await chosenFor()).toBe("Bor");
    expect(await chosenFor()).toBe("taken");
  });

  it("does not stand in the way of a change to the whole team's hours in the same moment", async () => {
    // The saver of hours takes the workers' locks in the order of their users, whatever the calendar's order is.
    await prisma.flowkoBusinessMember.update({ where: { id: ana.memberId }, data: { position: 90 } });
    const inOrder = [ana.userId, bor.userId].sort((a, b) => a - b);
    const hours = Array.from({ length: 8 }, () =>
      prisma.$transaction(async (tx) => {
        for (const userId of inOrder) {
          await lockWorkerAdvisory(tx, userId);
          await tx.$executeRaw`SELECT pg_sleep(0.02)::text`;
        }
      })
    );
    const answers = await Promise.all(times().map((start) => answerTo(anyone({ start }))));
    await Promise.all(hours);
    expect(codes(answers)).toEqual(times().map(() => "saved"));
  });
  const times = () => ["09:00", "10:00", "11:00", "12:00", "13:00"].map((time) => iso(THU, time));
});

describe("the offer the customer saw", () => {
  const cutService = (data: { priceCents?: number | null; openOnline?: boolean }) =>
    prisma.flowkoService.update({ where: { id: salon.services.cut }, data, select: { id: true } });
  const changes: Array<[string, () => Promise<unknown>, "changed" | "off"]> = [
    ["another price", () => cutService({ priceCents: 2600 }), "changed"],
    ["no price any more", () => cutService({ priceCents: null }), "changed"],
    ["a service that is not open any more", () => cutService({ openOnline: false }), "changed"],
    [
      "another length",
      () =>
        prisma.flowkoService.update({
          where: { id: salon.services.cut },
          data: { steps: [{ kind: "busy", minutes: 45 }] },
        }),
      "changed",
    ],
    [
      "a worker taken offline",
      () => prisma.flowkoBusinessMember.update({ where: { id: ana.memberId }, data: { online: false } }),
      "changed",
    ],
    [
      "a worker who does not do it any more",
      () => prisma.flowkoServiceWorker.deleteMany({ where: { memberId: ana.memberId } }),
      "changed",
    ],
    [
      "the page switched off",
      () => prisma.flowkoBusiness.update({ where: { id: salon.id }, data: { onlinePageOn: false } }),
      "off",
    ],
  ];

  it.each(changes)("%s, before the form is sent: nothing is saved", async (_name, change, code) => {
    await change();
    expect(await answerTo(form())).toEqual({ code });
    expect(await visits()).toHaveLength(0);
  });

  it.each(changes)("%s, while the form is being saved: nothing is saved", async (_name, change, code) => {
    const meanwhile: AskGoogle = async (userId, range) => {
      await change();
      return nothingInGoogle(userId, range);
    };
    expect(await answerTo(form(), { googleBusy: meanwhile })).toEqual({ code });
    expect(await visits()).toHaveLength(0);
  });

  it("a total that was not shown is not the same as nothing to pay", async () => {
    expect(await answerTo(form({ priceCents: null }))).toEqual({ code: "changed" });
    expect(await answerTo(form({ priceCents: 0 }))).toEqual({ code: "changed" });
  });

  it("several services in one visit, in the order of the salon's list", async () => {
    await prisma.flowkoService.update({ where: { id: salon.services.colour }, data: { priceCents: 6000 } });
    const { answer, bookingId } = await save(
      form({
        serviceIds: [salon.services.colour, salon.services.cut],
        minutes: 130,
        priceCents: 6000 + CUT_CENTS,
      })
    );
    const steps = await prisma.flowkoBookingStep.findMany({
      where: { bookingId: bookingId ?? 0 },
      select: { serviceName: true },
      orderBy: { index: "asc" },
    });
    const inListOrder = Array.from(new Set(steps.map((step) => step.serviceName)));
    expect(answer).toMatchObject({ code: "saved", end: iso(THU, "11:10"), services: inListOrder });
    const { services } = await loadOnlineVisit(prisma, salon.id, [salon.services.colour, salon.services.cut]);
    expect(inListOrder).toEqual(services.map((service) => service.name));
  });
});

describe("a booking outside the rules is never saved", () => {
  const limits = (data: { onlineNoticeMinutes?: number; onlineHorizonDays?: number }) =>
    prisma.flowkoBusiness.update({ where: { id: salon.id }, data, select: { id: true } });

  it("too late, too far ahead, in the past", async () => {
    await limits({ onlineNoticeMinutes: 240, onlineHorizonDays: 14 });
    // 06:00 and four hours of notice.
    expect(await answerTo(form({ start: iso("2027-02-10", "09:45") }))).toEqual({ code: "taken" });
    expect((await answerTo(form({ start: iso("2027-02-10", "10:00") }))).code).toBe("saved");
    expect(await answerTo(form({ start: iso("2027-02-25", "09:00") }))).toEqual({ code: "taken" });
    expect((await answerTo(form({ start: iso("2027-02-24", "09:00") }))).code).toBe("saved");
    expect(await answerTo(form({ start: iso("2027-02-03", "09:00") }))).toEqual({ code: "taken" });
  });

  it("Google is not asked about a day that cannot be booked", async () => {
    let asked = 0;
    const counts: AskGoogle = async (userId, range) => {
      asked += 1;
      return nothingInGoogle(userId, range);
    };
    expect(await answerTo(form({ start: "9999-01-01T08:00:00.000Z" }), { googleBusy: counts })).toEqual({
      code: "taken",
    });
    expect(asked).toBe(0);
  });

  it("outside the hours, over the end of the shift, off the grid", async () => {
    for (const time of ["07:30", "15:45", "09:07", "03:00"]) {
      expect(await answerTo(form({ start: iso(THU, time) }))).toEqual({ code: "taken" });
    }
    expect((await answerTo(form({ start: iso(THU, "15:30") }))).code).toBe("saved");
  });

  it("over an absence, a private booking or a Google event", async () => {
    await prisma.flowkoAbsence.create({
      data: { memberId: ana.memberId, startDate: new Date(THU), endDate: new Date(THU) },
    });
    expect(await answerTo(form())).toEqual({ code: "taken" });
    await place([{ person: bor, start: at(THU, "09:00"), steps: CUT, notOnCalendar: true }]);
    expect(await answerTo(form({ workerId: bor.memberId }))).toEqual({ code: "taken" });
    const event: AskGoogle = async () => ({
      busy: [{ start: at(THU, "10:10"), end: at(THU, "10:20") }],
      unavailable: false,
    });
    const over = form({ workerId: bor.memberId, start: iso(THU, "10:00") });
    expect(await answerTo(over, { googleBusy: event })).toEqual({ code: "taken" });
    // 10:20 is free, but the page never offers it: it would tell when the private event ends.
    const after = form({ workerId: bor.memberId, start: iso(THU, "10:20") });
    expect(await answerTo(after, { googleBusy: event })).toEqual({ code: "taken" });
    expect(await visits()).toHaveLength(1);
  });

  it("after „taken“ the calendars are asked anew, so the page does not offer the same time again", async () => {
    const forget = vi.spyOn(keptGoogleBusyFor, "forget");
    const event: AskGoogle = async () => ({
      busy: [{ start: at(THU, "10:10"), end: at(THU, "10:20") }],
      unavailable: false,
    });
    const over = form({ workerId: bor.memberId, start: iso(THU, "10:00") });
    expect(await answerTo(over, { googleBusy: event })).toEqual({ code: "taken" });
    expect(forget.mock.calls).toEqual([[bor.userId]]);
    forget.mockRestore();
  });

  it("the moment a visit ends or its waiting begins can be booked, as offered", async () => {
    await place([
      { person: ana, start: at(THU, "09:05"), steps: CUT },
      { person: ana, start: at(THU, "12:10"), steps: COLOUR },
    ]);
    expect((await answerTo(form({ start: iso(THU, "09:35") }))).code).toBe("saved");
    expect((await answerTo(form({ start: iso(THU, "12:40") }))).code).toBe("saved");
  });

  it("a worker locked at that moment does not get it", async () => {
    const locksAna: AskGoogle = async (userId, range) => {
      await prisma.flowkoBusinessMember.update({
        where: { id: ana.memberId },
        data: { status: "LOCKED", lockedAt: NOW },
      });
      return nothingInGoogle(userId, range);
    };
    expect(await answerTo(form(), { googleBusy: locksAna })).toEqual({ code: "changed" });
  });
});

describe("Google at the save", () => {
  const silentFor = (...people: Person[]): AskGoogle => {
    const userIds = people.map((person) => person.userId);
    return async (userId) => ({ busy: [], unavailable: userIds.includes(userId) });
  };

  it("is asked anew about that day, for everyone who may be chosen", async () => {
    const asked: Array<{ userId: number; from: string; to: string }> = [];
    const google: AskGoogle = async (userId, range) => {
      const clock = (ms: number) => new Date(ms).toISOString();
      asked.push({ userId, from: clock(range.start), to: clock(range.end) });
      return { busy: [], unavailable: false };
    };
    const thursday = { from: iso(THU, "00:00"), to: iso("2027-02-12", "00:00") };
    await answerTo(form({ workerId: null }), { googleBusy: google });
    expect(asked).toEqual([
      { userId: ana.userId, ...thursday },
      { userId: bor.userId, ...thursday },
    ]);
    asked.length = 0;
    await answerTo(form({ start: iso(THU, "11:00") }), { googleBusy: google });
    expect(asked).toEqual([{ userId: ana.userId, ...thursday }]);
  });

  it("no answer: it did not work, never taken, also when the time is taken", async () => {
    const throws: AskGoogle = async () => {
      throw new Error("no answer");
    };
    expect(await answerTo(form(), { googleBusy: silentFor(ana) })).toEqual({ code: "failed" });
    expect(await answerTo(form({ workerId: null }), { googleBusy: throws })).toEqual({ code: "failed" });
    await byStaff(ana, "09:00");
    expect(await answerTo(form(), { googleBusy: silentFor(ana) })).toEqual({ code: "failed" });
    expect(await visits()).toHaveLength(1);
  });

  it("is waited for 3 seconds", async () => {
    const before = Date.now();
    const answer = await answerTo(form(), { googleBusy: () => new Promise(() => undefined) });
    const waited = Date.now() - before;
    expect(answer).toEqual({ code: "failed" });
    expect(waited).toBeGreaterThan(2900);
    expect(waited).toBeLessThan(4000);
  });

  it("„Kdorkoli“: who cannot be read is not chosen; taken only when nobody could be free", async () => {
    const answer = await answerTo(form({ workerId: null }), { googleBusy: silentFor(ana) });
    expect(answer.code === "saved" && answer.worker).toBe("Bor");
    // Bor is taken now and Ana, free by the calendar, cannot be read.
    expect(await answerTo(form({ workerId: null }), { googleBusy: silentFor(ana) })).toEqual({
      code: "failed",
    });
    await byStaff(ana, "09:00");
    expect(await answerTo(form({ workerId: null }), { googleBusy: silentFor(ana) })).toEqual({
      code: "taken",
    });
  });
});

describe("the limits", () => {
  const later = (hour: number) => iso(THU, `${String(hour).padStart(2, "0")}:00`);

  it.each([
    ["e-mail", { email: "ista@example.com" }],
    ["phone", { phone: "040 123 123" }],
  ])("5 tries an hour with the same %s, then not possible right now", async (_name, same) => {
    counter.limiter = createInMemoryRateLimiter();
    await byStaff(ana, "09:00");
    for (let i = 0; i < 5; i++) expect(await answerTo(form(same))).toEqual({ code: "taken" });
    expect(await answerTo(form({ ...same, start: later(10) }))).toEqual({ code: "notNow" });
    // Another customer is not in the way.
    expect((await answerTo(form({ start: later(10) }))).code).toBe("saved");
  });

  it("a repeat of a saved form does not count as a try", async () => {
    counter.limiter = createInMemoryRateLimiter();
    const input = form();
    const first = await answerTo(input);
    for (let i = 0; i < 8; i++) expect(await answerTo(input)).toEqual(first);
  });

  it("the counters hold neither the e-mail nor the phone in clear text", async () => {
    const seen: string[] = [];
    const real = createInMemoryRateLimiter();
    counter.limiter = async (helper) => {
      seen.push(helper.identifier);
      return real(helper);
    };
    await answerTo(form({ email: "berljiva@example.com", phone: "040 321 321" }));
    expect(seen).toHaveLength(2);
    expect(seen.join(" ")).not.toMatch(/berljiva|example\.com|321/);
  });

  it("60 online visits a day in one business; the day before does not count", async () => {
    const booked = async (howMany: number, createdAt: Date) => {
      const start = at("2027-02-20", "08:00");
      await place(
        Array.from({ length: howMany }, (_v, i) => ({
          person: bor,
          start: start + i * 1_800_000,
          steps: CUT,
        }))
      );
      const rows = await prisma.booking.findMany({
        where: { userId: bor.userId, flowkoOnlineVisit: null },
        select: { id: true },
      });
      await prisma.flowkoOnlineVisit.createMany({
        data: rows.map(({ id }) => ({
          bookingId: id,
          businessId: salon.id,
          formKey: crypto.randomUUID(),
          createdAt,
        })),
      });
    };
    const hoursAgo = (hours: number) => new Date(NOW.getTime() - hours * 3_600_000);
    await booked(5, hoursAgo(25));
    await booked(59, hoursAgo(23));
    const input = form();
    expect((await answerTo(input)).code).toBe("saved");
    expect(await answerTo(form({ start: later(10) }))).toEqual({ code: "notNow" });
    expect((await answerTo(input)).code).toBe("saved");
    expect((await byStaff(ana, "10:00")).status).toBe("created");
  });

  it("the hidden field filled in: not possible right now, and nothing is asked", async () => {
    let asked = false;
    const google: AskGoogle = async (userId, range) => {
      asked = true;
      return nothingInGoogle(userId, range);
    };
    expect(await answerTo(form({ website: "https://example.com" }), { googleBusy: google })).toEqual({
      code: "notNow",
    });
    expect(asked).toBe(false);
    expect(await visits()).toHaveLength(0);
  });

  it("a phone or an e-mail the app does not accept anywhere, and one of them missing", async () => {
    for (const over of [
      { phone: "123" },
      { phone: "abc" },
      { email: "x@sms.cal.com" },
      { phone: "" },
      { email: "" },
    ]) {
      await expect(save(form(over))).rejects.toMatchObject({ code: "bad_customer" });
    }
  });
});
