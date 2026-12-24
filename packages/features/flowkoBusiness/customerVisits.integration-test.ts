// @vitest-environment node
// Flowko U35: the calendar's customer search on a real Postgres. Shown here and not on prismock: č ć š ž đ and
// c c s z d are the same letter in both directions (the database gets an open letter, the exact rule comes after it),
// % _ and \ match only themselves, and a history longer than one question's list of ids is still read whole; the same for
// the past visits of one customer. All names are invented. Runs only with VITEST_MODE=integration against the throwaway DB.
import prisma from "@calcom/prisma";
import { FlowkoBusinessRole } from "@calcom/prisma/enums";
import { beforeAll, describe, expect, it } from "vitest";
import { addLoginMember, createBusiness } from "./business";
import { findCustomerVisits, findPastVisits } from "./customerVisits";
import { ensureWorkerMirror } from "./mirror";

const RUN = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const NOW = new Date("2026-11-16T07:07:00Z");

type Salon = { owner: number; worker: number; eventTypeId: number };
let a: Salon;
let b: Salon;

async function realUser(name: string): Promise<number> {
  const username = `${name.toLowerCase()}-${RUN}`;
  const user = await prisma.user.create({
    data: {
      email: `${username}@example.com`,
      username,
      name,
      completedOnboarding: true,
      emailVerified: new Date(),
    },
    select: { id: true },
  });
  return user.id;
}

async function salon(letter: string): Promise<Salon> {
  const owner = await realUser(`Owner${letter}`);
  const worker = await realUser(`Worker${letter}`);
  const { businessId } = await createBusiness(prisma, {
    ownerUserId: owner,
    name: `Salon ${letter} ${RUN}`,
    slug: `visits-${letter.toLowerCase()}-${RUN}`,
    templateId: "hair-salon",
  });
  const { memberId } = await addLoginMember(prisma, businessId, worker, FlowkoBusinessRole.WORKER);
  return { owner, worker, eventTypeId: (await ensureWorkerMirror(prisma, memberId)).eventTypeId };
}

/** `count` half-hour appointments, the first on `date`, each a day before the one before it. */
async function visits(of: Salon, name: string, phone: string | null, date = "2026-11-17", count = 1) {
  const tag = `v${Math.random().toString(36).slice(2, 10)}`;
  await prisma.$executeRaw`
    WITH added AS (
      INSERT INTO "Booking" (uid, title, "startTime", "endTime", status, "userId", "eventTypeId", "createdAt")
      SELECT ${tag} || '-' || g, 'Termin', ${date}::date + time '09:00' - g * interval '1 day',
        ${date}::date + time '09:30' - g * interval '1 day', 'accepted', ${of.worker}, ${of.eventTypeId},
        now() + interval '1 minute'
      FROM generate_series(0, ${count - 1}::int) g
      RETURNING id
    )
    INSERT INTO "Attendee" (email, name, "timeZone", "phoneNumber", "bookingId")
    SELECT ${tag} || '@sms.cal.com', ${name}, 'Europe/Ljubljana', ${phone}, id FROM added`;
}

beforeAll(async () => {
  a = await salon("A");
  b = await salon("B");
});

const namesOf = async (query: string, userId = a.owner) =>
  (await findCustomerVisits(prisma, userId, { query }, NOW)).customers.map((c) => c.name).sort();

describe("č ć š ž đ on Postgres", () => {
  it("a name is found with and without the marks, in both directions", async () => {
    for (const name of [
      "Nina Kovač",
      "Nina Kovac",
      "Vid Kovać",
      "ŽIGA ŠUŠTAR",
      "Ziga Sustar",
      "Đorđe Đurić",
    ]) {
      await visits(a, name, null);
    }
    // One other letter in the open place: the database's answer holds it, the customer list must not.
    await visits(a, "Nina Kovan", null);
    const kovac = ["Nina Kovac", "Nina Kovač", "Vid Kovać"];
    for (const query of ["kovac", "kovač", "KOVAĆ"]) expect(await namesOf(query)).toEqual(kovac);
    expect(await namesOf("kovač nina")).toEqual(["Nina Kovac", "Nina Kovač"]);
    for (const query of ["ziga sustar", "Šuštar Žiga", "SUSTAR"]) {
      expect(await namesOf(query)).toEqual(["Ziga Sustar", "ŽIGA ŠUŠTAR"]);
    }
    for (const query of ["dorde", "đorđe duric", "ĐURIĆ"])
      expect(await namesOf(query)).toEqual(["Đorđe Đurić"]);
  });
});

describe("special characters on Postgres", () => {
  it("% _ and \\ match only themselves", async () => {
    for (const name of ["Ema_Rot", "Ema Rot", "100% Lepota", "Back\\slash Rot"]) await visits(a, name, null);
    expect(await namesOf("ema_r")).toEqual(["Ema_Rot"]);
    expect(await namesOf("e_a")).toEqual([]);
    expect(await namesOf("%lepota")).toEqual([]);
    expect(await namesOf("100% le")).toEqual(["100% Lepota"]);
    expect(await namesOf("back\\s")).toEqual(["Back\\slash Rot"]);
    expect(await namesOf("rot\\")).toEqual([]);
  });
});

describe("phones, businesses and a long history on Postgres", () => {
  it("one number however it is written; a customer without a phone never matches a number", async () => {
    await visits(a, "Marija Novak", "+38641123456");
    await visits(a, "Marija Brez", null);
    for (const query of ["041 123", "+386 41 123", "00386 41 123"]) {
      expect(await namesOf(query)).toEqual(["Marija Novak"]);
    }
  });

  it("another business's customers never appear", async () => {
    await visits(b, "Lojze Tuji", "+38640777888");
    expect(await namesOf("lojze")).toEqual([]);
    expect(await namesOf("040 777")).toEqual([]);
    expect(await namesOf("lojze", b.owner)).toEqual(["Lojze Tuji"]);
  });

  it("nobody has a visit ahead and the history is long: every past visit counts, nobody is pushed out", async () => {
    await visits(b, "Reden Gost", "+38640555111", "2026-11-13", 10_500);
    await visits(b, "Gost Enkrat", "+38640555222", "2010-01-04");
    const { customers, hasMore } = await findCustomerVisits(prisma, b.owner, { query: "gost" }, NOW);
    expect(customers.map((c) => [c.name, c.pastCount])).toEqual([
      ["Reden Gost", 10_500],
      ["Gost Enkrat", 1],
    ]);
    expect(hasMore).toBe(false);
    const page = await findPastVisits(prisma, b.owner, { bookingId: customers[0].bookingId }, NOW);
    expect(page.visits.map((v) => v.start.slice(0, 10))).toEqual([
      "2026-11-13",
      "2026-11-12",
      "2026-11-11",
      "2026-11-10",
      "2026-11-09",
    ]);
    expect(page.olderCount).toBe(10_495);
  });
});

describe("the past visits of one customer on Postgres", () => {
  it("found by a name with č š ž or a special character, and only under exactly that name", async () => {
    const counts = { "Žan Čuš": 7, "Zan Cus": 2, Žan_Čuš: 1, "ŽAN ČUŠ": 1 };
    for (const [name, count] of Object.entries(counts)) await visits(a, name, null, "2026-10-13", count);
    const { customers } = await findCustomerVisits(prisma, a.owner, { query: "zan" }, NOW);
    const pastOf = async (bookingId: number) => {
      const first = await findPastVisits(prisma, a.owner, { bookingId }, NOW);
      if (!first.next) return first.visits.length;
      const second = await findPastVisits(prisma, a.owner, { bookingId, after: first.next }, NOW);
      expect(second.next).toBeNull();
      return new Set([...first.visits, ...second.visits].map((v) => v.bookingId)).size;
    };
    const read = await Promise.all(
      customers.map(async (c) => [c.name.toLowerCase(), await pastOf(c.bookingId)])
    );
    // The two spellings with č that differ only in the case are one customer.
    expect(Object.fromEntries(read)).toEqual({ "žan čuš": 8, "zan cus": 2, žan_čuš: 1 });
    expect(customers.map((c) => c.pastCount).sort()).toEqual([1, 2, 8]);
  });
});
