// Flowko U35: the calendar's customer search with its visits, called as a logged-in user, on prismock. Business A:
// owner Olga, workers Ana, Bor and Dan (LOCKED), staff Rok; business B: owner Zala. Every appointment is written
// directly, so a test says exactly who, when and in which state. The letters č ć š ž đ (and c s z d, which they equal)
// become an open letter in the database question, which prismock reads literally: queries here avoid them, and the
// folding is proven in customerVisits.integration-test.ts.
import prismock from "@calcom/testing/lib/__mocks__/prisma";
// The prismock factory runs when @calcom/prisma is first imported.
import "@calcom/prisma";
import { wallClockToMs } from "@calcom/lib/flowkoSalon";
import { BookingStatus, FlowkoBusinessRole, FlowkoMemberStatus } from "@calcom/prisma/enums";
import { beforeEach, describe, expect, it } from "vitest";
import { addLoginMember, createBusiness } from "./business";
import { findCustomerVisits, findPastVisits, type PastVisitsCursor } from "./customerVisits";
import type { FlowkoDb } from "./db";
import { ensureWorkerMirror } from "./mirror";

const db = prismock as unknown as FlowkoDb;
const TZ = "Europe/Ljubljana";
const NOW = new Date("2026-11-16T07:07:00Z"); // Mon 08:07 in Ljubljana
const TODAY = "2026-11-16";
const iso = (time: string, date = TODAY) => new Date(wallClockToMs(date, time, TZ)).toISOString();
let seq = 0;

type Worker = { memberId: number; userId: number; eventTypeId: number };
type Fixture = {
  users: { olga: number; rok: number; ana: number; zala: number; stranger: number };
  ana: Worker;
  bor: Worker;
  dan: Worker;
  zala: Worker;
};
let f: Fixture;

async function makeUser(name: string): Promise<number> {
  seq += 1;
  const username = `${name.toLowerCase()}${seq}`;
  const user = await prismock.user.create({
    data: { email: `${username}@example.com`, username, name },
    select: { id: true },
  });
  return user.id;
}

async function workerOf(memberId: number, userId: number): Promise<Worker> {
  const { eventTypeId } = await ensureWorkerMirror(db as never, memberId);
  return { memberId, userId, eventTypeId };
}

async function setUp(): Promise<Fixture> {
  const [olga, rok, ana, bor, dan, zala, stranger] = [
    await makeUser("Olga"),
    await makeUser("Rok"),
    await makeUser("Ana"),
    await makeUser("Bor"),
    await makeUser("Dan"),
    await makeUser("Zala"),
    await makeUser("Stranger"),
  ];
  const business = (ownerUserId: number, letter: string) =>
    createBusiness(db, {
      ownerUserId,
      name: `Salon ${letter}`,
      slug: `visits-${letter.toLowerCase()}-${seq}`,
      templateId: "hair-salon",
    });
  const a = await business(olga, "A");
  const b = await business(zala, "B");
  const add = async (userId: number, role: FlowkoBusinessRole) =>
    (await addLoginMember(db, a.businessId, userId, role)).memberId;
  await add(rok, FlowkoBusinessRole.STAFF);
  const workers = {
    ana: await workerOf(await add(ana, FlowkoBusinessRole.WORKER), ana),
    bor: await workerOf(await add(bor, FlowkoBusinessRole.WORKER), bor),
    dan: await workerOf(await add(dan, FlowkoBusinessRole.WORKER), dan),
    zala: await workerOf(b.ownerMemberId, zala),
  };
  await prismock.flowkoBusinessMember.update({
    where: { id: workers.dan.memberId },
    data: { status: FlowkoMemberStatus.LOCKED },
  });
  return { users: { olga, rok, ana, zala, stranger }, ...workers };
}

type VisitInput = {
  name: string;
  phone?: string;
  email?: string;
  worker?: Worker;
  date?: string;
  from?: string;
  to?: string;
  services?: string[];
  status?: BookingStatus;
  noShow?: boolean;
  createdAt?: Date;
};

/** One appointment, by default Ana's on Tuesday 17 November, 10:00–10:30. */
async function visit(input: VisitInput): Promise<number> {
  seq += 1;
  const worker = input.worker ?? f.ana;
  const date = input.date ?? "2026-11-17";
  const start = new Date(iso(input.from ?? "10:00", date));
  const end = new Date(iso(input.to ?? "10:30", date));
  const booking = await prismock.booking.create({
    data: {
      uid: `visituid${seq}x${Math.random().toString(36).slice(2, 10)}`,
      title: "Termin",
      startTime: start,
      endTime: end,
      status: input.status ?? BookingStatus.ACCEPTED,
      userId: worker.userId,
      eventTypeId: worker.eventTypeId,
      ...(input.createdAt && { createdAt: input.createdAt }),
    },
    select: { id: true },
  });
  await prismock.attendee.create({
    data: {
      bookingId: booking.id,
      name: input.name,
      // The writer's own placeholder for a customer without an e-mail.
      email: input.email ?? `visit-${seq}@sms.cal.com`,
      phoneNumber: input.phone ?? null,
      noShow: input.noShow ?? false,
      timeZone: TZ,
    },
  });
  const services = input.services ?? ["Moško striženje"];
  for (let index = 0; index < services.length; index += 1) {
    await prismock.flowkoBookingStep.create({
      data: {
        bookingId: booking.id,
        index,
        kind: "busy",
        startTime: start,
        endTime: end,
        serviceName: services[index],
      },
    });
  }
  return booking.id;
}

const MARIJA = { name: "Marija Novak", phone: "+38641123456" };

beforeEach(async () => {
  f = await setUp();
});

const find = (query: string, userId = f.users.olga, now = NOW) =>
  findCustomerVisits(db, userId, { query }, now);
const namesOf = async (query: string) => (await find(query)).customers.map((c) => c.name);

describe("finding a customer", () => {
  it("answers with the customer and the upcoming visit, the server's clock and the business's time zone", async () => {
    const id = await visit({ ...MARIJA, worker: f.bor, services: ["Barvanje", "Barvanje", "Fen"] });
    expect(await find("marija")).toEqual({
      timeZone: TZ,
      now: NOW.toISOString(),
      customers: [
        {
          bookingId: id,
          name: "Marija Novak",
          phone: "+38641123456",
          email: null,
          upcoming: [
            {
              bookingId: id,
              start: iso("10:00", "2026-11-17"),
              end: iso("10:30", "2026-11-17"),
              memberId: f.bor.memberId,
              workerName: "Bor",
              serviceNames: ["Barvanje", "Fen"],
            },
          ],
          pastCount: 0,
        },
      ],
      hasMore: false,
    });
  });

  it("needs every typed word somewhere in the name, in any order and whatever the case", async () => {
    await visit(MARIJA);
    await visit({ name: "Marija Knap", phone: "+38640222333" });
    expect(await namesOf("novak marija")).toEqual(["Marija Novak"]);
    expect(await namesOf("  NOV   mar ")).toEqual(["Marija Novak"]);
    expect(await namesOf("marija hribar")).toEqual([]);
  });

  it.each([
    "041 123",
    "+386 41 123",
    "00386 41 123",
    "41/123-456",
  ])("finds the phone from „%s“", async (q) => {
    await visit(MARIJA);
    await visit({ name: "Marija Knap", phone: "+38640222333" });
    await visit({ name: "Marija Brez" });
    expect(await namesOf(q)).toEqual(["Marija Novak"]);
  });

  it("3 typed digits are enough, the leading 0 included", async () => {
    await visit({ name: "Marija Knap", phone: "+38640222333" });
    await visit(MARIJA);
    expect(await namesOf("040")).toEqual(["Marija Knap"]);
    expect(await namesOf("0")).toEqual([]);
  });

  it("answers with nobody below 2 letters or 3 digits and above 80 characters", async () => {
    await visit({ name: `A${"n".repeat(90)}`, phone: "+38641123456" });
    for (const q of ["", "  ", "a", "a 1", "04", "+ ()", "n".repeat(81)]) {
      expect(await find(q)).toMatchObject({ customers: [], hasMore: false });
    }
    expect((await find("an")).customers).toHaveLength(1);
    expect((await find("n".repeat(80))).customers).toHaveLength(1);
  });

  it("does not look into the e-mail: the field asks for a name or a phone", async () => {
    await visit({ name: "Marija Novak", email: "gorenje@example.com" });
    expect(await namesOf("gorenje")).toEqual([]);
  });
});

describe("who is one customer", () => {
  it("the same name and phone, whatever the case and the outer spaces; named as on the newest appointment", async () => {
    await visit(MARIJA);
    await visit({ ...MARIJA, name: " marija NOVAK ", email: "marija@example.com", date: "2026-11-20" });
    const { customers } = await find("marija");
    expect(customers.map((c) => [c.name, c.phone, c.email, c.upcoming.length])).toEqual([
      ["marija NOVAK", "+38641123456", null, 2],
    ]);
  });

  it("another phone or another order of the words is another customer", async () => {
    await visit(MARIJA);
    await visit({ ...MARIJA, phone: "+38640222333", from: "11:00", to: "11:30" });
    await visit({ ...MARIJA, name: "Novak Marija", from: "12:00", to: "12:30" });
    expect((await find("novak")).customers.map((c) => [c.name, c.phone])).toEqual([
      ["Marija Novak", "+38641123456"],
      ["Marija Novak", "+38640222333"],
      ["Novak Marija", "+38641123456"],
    ]);
  });

  it("without a phone the e-mail decides, and without both the name; a placeholder address is never shown", async () => {
    await visit({ name: "Marija Novak", email: "marija@example.com" });
    await visit({ name: "Marija Novak", email: "Marija@Example.com", from: "11:00", to: "11:30" });
    await visit({ name: "Marija Novak", email: "druga@example.com", from: "12:00", to: "12:30" });
    await visit({ name: "Marija Novak", from: "13:00", to: "13:30" });
    await visit({ name: "Marija Novak", from: "14:00", to: "14:30" });
    const { customers } = await find("marija");
    expect(customers.map((c) => [c.phone, c.email, c.upcoming.length])).toEqual([
      [null, "Marija@Example.com", 2],
      [null, "druga@example.com", 1],
      [null, null, 2],
    ]);
  });
});

describe("which visits, and in which order", () => {
  it("a visit counts as upcoming until it ends; upcoming ones nearest first, past ones only counted", async () => {
    // NOW is 08:07: one visit is running, one ended this minute.
    await visit({ ...MARIJA, date: TODAY, from: "07:30", to: "08:07" });
    const running = await visit({ ...MARIJA, date: TODAY, from: "07:45", to: "08:08", worker: f.bor });
    await visit({ ...MARIJA, date: "2026-10-05" });
    const later = await visit({ ...MARIJA, date: "2027-01-19" });
    const sooner = await visit({ ...MARIJA, date: "2026-11-18", status: BookingStatus.PENDING });
    const [marija] = (await find("marija")).customers;
    expect(marija.upcoming.map((v) => v.bookingId)).toEqual([running, sooner, later]);
    expect(marija.pastCount).toBe(2);
  });

  it("cancelled, refused and missed visits never appear, and the customer is still found", async () => {
    await visit({ ...MARIJA, status: BookingStatus.CANCELLED });
    await visit({ ...MARIJA, status: BookingStatus.REJECTED });
    await visit({ ...MARIJA, date: TODAY, from: "07:30", to: "08:30", noShow: true });
    await visit({ ...MARIJA, date: "2026-10-05", noShow: true });
    await visit({ ...MARIJA, date: "2026-10-06", status: BookingStatus.CANCELLED });
    expect((await find("marija")).customers).toMatchObject([
      { name: "Marija Novak", phone: "+38641123456", email: null, upcoming: [], pastCount: 0 },
    ]);
  });

  it("a visit handed over to another worker shows once, with the new worker", async () => {
    await visit({ ...MARIJA, status: BookingStatus.CANCELLED });
    const handedOver = await visit({ ...MARIJA, worker: f.bor });
    const [marija] = (await find("marija")).customers;
    expect(marija.upcoming.map((v) => [v.bookingId, v.workerName])).toEqual([[handedOver, "Bor"]]);
    expect(marija.pastCount).toBe(0);
  });

  it("customers: the nearest visit first, then the latest past visit, then those with only cancelled ones", async () => {
    await visit({ name: "Ana Preklic", date: "2026-12-24", status: BookingStatus.CANCELLED });
    await visit({ name: "Ana Davno", date: "2026-01-12" });
    await visit({ name: "Ana Nedavno", date: "2026-11-13" });
    await visit({ name: "Ana Januar", date: "2027-01-12" });
    await visit({ name: "Ana Jutri", date: "2026-11-17" });
    // An old visit and a cancelled one tomorrow: her latest real visit decides.
    await visit({ name: "Ana Davno", date: "2026-11-17", status: BookingStatus.CANCELLED });
    expect(await namesOf("ana")).toEqual([
      "Ana Jutri",
      "Ana Januar",
      "Ana Nedavno",
      "Ana Davno",
      "Ana Preklic",
    ]);
  });

  it("at most 8 customers, and it says when there are more", async () => {
    for (let i = 1; i <= 8; i += 1) await visit({ name: `Nova ${i}`, date: `2026-12-0${i}` });
    const eight = await find("nova");
    expect(eight.customers).toHaveLength(8);
    expect(eight.hasMore).toBe(false);
    await visit({ name: "Nova 9", date: "2026-11-30" });
    const nine = await find("nova");
    expect(nine.customers.map((c) => c.name)).toEqual([
      "Nova 9",
      ...[1, 2, 3, 4, 5, 6, 7].map((i) => `Nova ${i}`),
    ]);
    expect(nine.hasMore).toBe(true);
  });

  it("among many customers each one still has all visits, the number of past ones and the newest spelling", async () => {
    for (let i = 1; i <= 9; i += 1) await visit({ name: `Nova ${i}`, date: `2026-12-0${i}` });
    await visit({ name: "nova 1", date: "2026-10-05" });
    await visit({ name: "nova 1", date: "2026-10-06" });
    await visit({ name: "nova 1", date: "2026-10-07", noShow: true });
    await visit({ name: "NOVA 1", date: "2027-01-12", status: BookingStatus.CANCELLED });
    const second = await visit({ name: "Nova 1", date: "2026-12-24" });
    const { customers, hasMore } = await find("nova");
    expect(hasMore).toBe(true);
    expect(customers[0]).toMatchObject({ name: "NOVA 1", pastCount: 2 });
    expect(customers[0].upcoming.map((v) => v.start)).toEqual([
      iso("10:00", "2026-12-01"),
      iso("10:00", "2026-12-24"),
    ]);
    expect(customers[0].upcoming[1].bookingId).toBe(second);
  });

  it("fewer than 8 with an upcoming visit: the others follow, and the count of all decides", async () => {
    for (let i = 1; i <= 7; i += 1) await visit({ name: `Nova ${i}`, date: `2026-12-0${i}` });
    await visit({ name: "Nova Lani", date: "2025-12-01" });
    expect(await find("nova")).toMatchObject({ hasMore: false });
    await visit({ name: "Nova Letos", date: "2026-10-05" });
    const { customers, hasMore } = await find("nova");
    expect(customers[7]).toMatchObject({ name: "Nova Letos", upcoming: [], pastCount: 1 });
    expect(hasMore).toBe(true);
  });

  it("a regular with hundreds of visits never pushes another customer out", async () => {
    await visit({ name: "Marija Tiha", date: "2025-03-03" });
    for (let i = 0; i < 210; i += 1) await visit({ ...MARIJA, date: i % 2 ? "2026-10-05" : "2026-12-07" });
    const { customers } = await find("marija");
    expect(customers.map((c) => [c.name, c.upcoming.length, c.pastCount])).toEqual([
      ["Marija Novak", 105, 105],
      ["Marija Tiha", 0, 1],
    ]);
  });
});

const past = (bookingId: number, userId = f.users.olga, after?: PastVisitsCursor, now = NOW) =>
  findPastVisits(db, userId, { bookingId, after }, now);
/** The past visits of the only customer a text finds, page by page; `between` runs before each „Pokaži starejše“. */
async function pagesOf(query: string, between: () => Promise<unknown> = async () => undefined, later = NOW) {
  const { customers } = await find(query);
  expect(customers).toHaveLength(1);
  const pages = [await past(customers[0].bookingId)];
  let { next } = pages[0];
  while (next) {
    await between();
    const page = await past(customers[0].bookingId, f.users.olga, next, later);
    pages.push(page);
    next = page.next;
  }
  return pages.map((page) => ({ ids: page.visits.map((v) => v.bookingId), older: page.olderCount }));
}
/** `count` past visits on as many days, the newest on 13 October first in the answer. */
async function pastVisits(count: number, of: Omit<VisitInput, "date"> = MARIJA): Promise<number[]> {
  const ids: number[] = [];
  for (let day = 14 - count; day <= 13; day += 1) {
    ids.unshift(await visit({ ...of, date: `2026-10-${String(day).padStart(2, "0")}` }));
  }
  return ids;
}

describe("past visits", () => {
  it("newest first, 5 at a time, with how many older ones there are", async () => {
    const ids = await pastVisits(12);
    await visit(MARIJA);
    expect(await pagesOf("marija")).toEqual([
      { ids: ids.slice(0, 5), older: 7 },
      { ids: ids.slice(5, 10), older: 2 },
      { ids: ids.slice(10), older: 0 },
    ]);
  });

  it("a visit says the same as an upcoming one, and nothing else is in the answer", async () => {
    const id = await visit({ ...MARIJA, date: "2026-10-05", worker: f.bor, services: ["Barvanje", "Fen"] });
    expect(await past(id)).toEqual({
      visits: [
        {
          bookingId: id,
          start: iso("10:00", "2026-10-05"),
          end: iso("10:30", "2026-10-05"),
          memberId: f.bor.memberId,
          workerName: "Bor",
          serviceNames: ["Barvanje", "Fen"],
        },
      ],
      olderCount: 0,
      next: null,
    });
  });

  it("by the rules of the search: only booked ones that were not missed and are over", async () => {
    const running = await visit({ ...MARIJA, date: TODAY, from: "07:45", to: "08:08" });
    const over = await visit({ ...MARIJA, date: TODAY, from: "07:30", to: "08:07" });
    const old = await visit({ ...MARIJA, date: "2026-10-05" });
    await visit({ ...MARIJA, date: "2026-10-06", noShow: true });
    await visit({ ...MARIJA, date: "2026-10-07", status: BookingStatus.CANCELLED });
    await visit({ ...MARIJA, date: "2026-10-08", status: BookingStatus.REJECTED });
    expect((await past(running)).visits.map((v) => v.bookingId)).toEqual([over, old]);
    expect((await find("marija")).customers[0].pastCount).toBe(2);
  });

  it("a locked worker's visits are in, those from before the worker joined are out", async () => {
    const locked = await visit({ ...MARIJA, date: "2026-10-05", worker: f.dan });
    await visit({ ...MARIJA, date: "2026-10-06", createdAt: new Date("2020-01-01T08:00:00Z") });
    expect((await past(locked)).visits.map((v) => [v.bookingId, v.workerName])).toEqual([[locked, "Dan"]]);
  });

  it("several visits that start at the same time: none is skipped and none comes twice", async () => {
    const ids: number[] = [];
    for (let i = 0; i < 12; i += 1) ids.unshift(await visit({ ...MARIJA, date: "2026-10-05" }));
    expect((await pagesOf("marija")).flatMap((page) => page.ids)).toEqual(ids);
  });

  it("a visit that ends between two taps changes neither the order nor the number", async () => {
    const ids = await pastVisits(7);
    await visit({ ...MARIJA, date: "2026-10-01" });
    // Runs when the list is opened and is over before the second tap; by its start it belongs on the second page.
    const long = await visit({ ...MARIJA, date: "2026-10-02" });
    await prismock.booking.update({
      where: { id: long },
      data: { endTime: new Date("2026-11-16T07:10:00Z") },
    });
    const pages = await pagesOf("marija", undefined, new Date("2026-11-16T07:12:00Z"));
    expect(pages.map((page) => [page.ids.length, page.older])).toEqual([
      [5, 3],
      [3, 0],
    ]);
    expect(pages[0].ids).toEqual(ids.slice(0, 5));
    expect(pages[1].ids).not.toContain(long);
  });

  it("the last visit shown is cancelled between two taps: the list goes on after it all the same", async () => {
    const ids = await pastVisits(7);
    const cancel = () =>
      prismock.booking.update({ where: { id: ids[4] }, data: { status: BookingStatus.CANCELLED } });
    expect(await pagesOf("marija", cancel)).toEqual([
      { ids: ids.slice(0, 5), older: 2 },
      { ids: ids.slice(5), older: 0 },
    ]);
  });

  it("a visit still ahead is never past, whatever time the request names", async () => {
    const [id] = await pastVisits(1);
    await visit(MARIJA);
    const after = { start: iso("10:00", "2027-01-01"), bookingId: 1, endedBy: iso("10:00", "2027-01-01") };
    expect((await past(id, f.users.olga, after)).visits.map((v) => v.bookingId)).toEqual([id]);
  });
});

describe("whose past visits", () => {
  const D = { date: "2026-10-05" };
  const idsOf = async (id: number) => (await past(id)).visits.map((v) => v.bookingId).sort((a, b) => a - b);

  it("the same name and phone, whatever the case and the outer spaces; never a namesake's", async () => {
    const a = await visit({ ...MARIJA, ...D });
    const b = await visit({ ...MARIJA, ...D, name: " marija NOVAK ", email: "marija@example.com" });
    const other = await visit({ ...MARIJA, ...D, phone: "+38640222333" });
    const bare = await visit({ ...D, name: "Marija Novak" });
    await visit({ ...MARIJA, ...D, name: "Novak Marija" });
    await visit({ ...MARIJA, ...D, name: "Marija Novakova" });
    for (const id of [a, b]) expect(await idsOf(id)).toEqual([a, b]);
    expect(await idsOf(other)).toEqual([other]);
    expect(await idsOf(bare)).toEqual([bare]);
  });

  it("without a phone the e-mail decides, and without both the name", async () => {
    const mail = await visit({ ...D, name: "Marija Novak", email: "marija@example.com" });
    const same = await visit({ ...D, name: "marija novak", email: "Marija@Example.com" });
    const other = await visit({ ...D, name: "Marija Novak", email: "druga@example.com" });
    const bare = await visit({ ...D, name: "Marija Novak" });
    const again = await visit({ ...D, name: "Marija Novak " });
    expect(await idsOf(mail)).toEqual([mail, same]);
    expect(await idsOf(other)).toEqual([other]);
    expect(await idsOf(bare)).toEqual([bare, again]);
  });

  it("each customer found has an own appointment to ask with, the same one after a new booking", async () => {
    const mine = await pastVisits(2);
    await visit({ ...MARIJA, phone: "+38640222333", status: BookingStatus.CANCELLED });
    await pastVisits(1, { name: "Marija Novak" });
    const idByPhone = async () =>
      new Map((await find("marija")).customers.map((c) => [c.phone, [c.bookingId, c.pastCount]]));
    const before = await idByPhone();
    expect(before.size).toBe(3);
    await visit(MARIJA);
    expect(await idByPhone()).toEqual(before);
    for (const [, [bookingId, pastCount]] of Array.from(before)) {
      expect((await past(bookingId)).visits).toHaveLength(pastCount);
    }
    expect(await idsOf(before.get(MARIJA.phone)?.[0] ?? 0)).toEqual(mine.reverse());
  });

  it("every login of the business may ask; a stranger and a locked worker may not", async () => {
    const id = await visit({ ...MARIJA, ...D, worker: f.bor });
    for (const userId of [f.users.olga, f.users.rok, f.users.ana]) {
      expect((await past(id, userId)).visits).toHaveLength(1);
    }
    for (const userId of [f.users.stranger, f.dan.userId]) {
      await expect(past(id, userId)).rejects.toMatchObject({ code: "forbidden" });
    }
  });

  it("an appointment of another business, or one not shown on the calendar, answers like a missing one", async () => {
    await visit({ ...MARIJA, ...D });
    const foreign = await visit({ ...MARIJA, ...D, worker: f.zala });
    const early = await visit({ ...MARIJA, ...D, createdAt: new Date("2020-01-01T08:00:00Z") });
    for (const id of [foreign, early, 99_999_999]) {
      await expect(past(id)).rejects.toMatchObject({ code: "forbidden" });
    }
    // The same name and phone in the other business stay there.
    expect((await past(foreign, f.users.zala)).visits.map((v) => v.bookingId)).toEqual([foreign]);
  });
});

describe("who sees what", () => {
  it("every login searches the whole business; a stranger is refused, also below the minimum", async () => {
    const id = await visit({ ...MARIJA, worker: f.bor });
    for (const userId of [f.users.olga, f.users.rok, f.users.ana]) {
      const { customers } = await find("marija", userId);
      expect(customers.map((c) => c.upcoming.map((v) => v.bookingId))).toEqual([[id]]);
    }
    for (const query of ["marija", "m"]) {
      await expect(find(query, f.users.stranger)).rejects.toMatchObject({ code: "forbidden" });
      await expect(find(query, f.dan.userId)).rejects.toMatchObject({ code: "forbidden" });
    }
  });

  it("another business's customers never appear, in either direction", async () => {
    await visit(MARIJA);
    await visit({ name: "Marija Tuja", phone: "+38641999888", worker: f.zala });
    expect(await namesOf("marija")).toEqual(["Marija Novak"]);
    expect(await namesOf("041 999")).toEqual([]);
    expect((await find("marija", f.users.zala)).customers.map((c) => c.name)).toEqual(["Marija Tuja"]);
  });

  it("follows the calendar's own rule: a locked worker's visits stay, those from before joining stay out", async () => {
    const locked = await visit({ ...MARIJA, worker: f.dan });
    await visit({ ...MARIJA, createdAt: new Date("2020-01-01T08:00:00Z") });
    await visit({ name: "Marija Prejšnja", createdAt: new Date("2020-01-01T08:00:00Z") });
    // Ana's mirror, but organised by somebody else.
    await visit({ name: "Marija Druga", worker: { ...f.ana, userId: f.bor.userId } });
    const { customers } = await find("marija");
    expect(customers.map((c) => [c.name, c.upcoming.map((v) => v.bookingId)])).toEqual([
      ["Marija Novak", [locked]],
    ]);
  });
});
