// Flowko U32d: correcting a customer's name, phone or e-mail on one saved appointment, on prismock. The fixture is
// bookingNoShow.test.ts's: business A (owner Olga, login workers Ana, Bor and Dan (LOCKED after his booking is
// written), desk-only worker Cene, staff Rok) and B (owner Zala); Ana's Barvanje for Marija Novak (phone only), Bor's
// men's cut for „Jan“ (a name only). The race with a cancel, the rollback, the mails and the uid are proven on Postgres
// (bookingWriter.integration-test.ts).
import prismock from "@calcom/testing/lib/__mocks__/prisma";
// The prismock factory runs when @calcom/prisma is first imported.
import "@calcom/prisma";
import type { ShiftEntry, WeekHours } from "@calcom/lib/flowkoBusiness/roster";
import { wallClockToMs } from "@calcom/lib/flowkoSalon";
import { BookingStatus, FlowkoBusinessRole, FlowkoMemberStatus } from "@calcom/prisma/enums";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cancelBusinessBooking } from "./bookingChange";
import { type CorrectCustomerInput, correctBusinessCustomer } from "./bookingCorrect";
import { type CreateBookingInput, createBusinessBooking } from "./bookingWriter";
import { addLoginMember, addStaffWithoutLogin, createBusiness, createDeskOnlyWorker } from "./business";
import type { FlowkoDb } from "./db";
import type { FlowkoBusinessError } from "./errors";
import { setUsualWeek } from "./roster";

vi.mock("./bookingMail", () => ({
  sendBusinessBookingCreated: vi.fn(async () => undefined),
  sendBusinessBookingMoved: vi.fn(async () => undefined),
  sendBusinessBookingCancelled: vi.fn(async () => undefined),
  sendBusinessCancelNotice: vi.fn(async () => undefined), // Flowko U29e: E7 (the senders map reads every export)
  sendOnlineVisitMails: vi.fn(async () => undefined), // Flowko U41
}));

const db = prismock as unknown as FlowkoDb;
const TZ = "Europe/Ljubljana";
const BOOKED_AT = new Date("2026-11-09T06:00:00Z"); // Mon 9 Nov 07:00 in Ljubljana
const DATE = "2026-11-16"; // a Monday
const at = (time: string) => new Date(wallClockToMs(DATE, time, TZ));
let seq = 0;

const week = (hours: ShiftEntry[]): WeekHours => ({
  mon: hours,
  tue: hours,
  wed: hours,
  thu: hours,
  fri: hours,
  sat: [],
  sun: [],
});

async function makeUser(name: string): Promise<number> {
  seq += 1;
  const user = await prismock.user.create({
    data: { email: `${name.toLowerCase()}${seq}@example.com`, username: `${name.toLowerCase()}${seq}`, name },
    select: { id: true },
  });
  return user.id;
}

type Fixture = {
  a: number;
  users: { olga: number; ana: number; bor: number; rok: number; zala: number };
  members: { olga: number; ana: number; bor: number; cene: number; rok: number };
  ana: number;
  bor: number;
  dan: number;
  olgaPlain: number;
};

async function book(actorUserId: number, over: Partial<CreateBookingInput>): Promise<number> {
  const input: CreateBookingInput = {
    workerMemberId: 0,
    serviceIds: [],
    start: at("09:00"),
    customer: { name: "Marija Novak", phone: "041 123 456" },
    confirmOverride: false,
    ...over,
  };
  const result = await createBusinessBooking(db, actorUserId, input, BOOKED_AT, {
    lockWorker: async () => undefined,
    googleBusy: async () => ({ busy: [], unavailable: false }),
    sendMails: false,
  });
  if (result.status !== "created")
    throw new Error(`fixture: expected created, got ${JSON.stringify(result)}`);
  return result.bookingId;
}

async function setUp(): Promise<Fixture> {
  const olga = await makeUser("Olga");
  const created = await createBusiness(db, {
    ownerUserId: olga,
    name: "Salon A",
    slug: `bn-a-${seq}`,
    templateId: "hair-salon",
    address: "Glavna ulica 1, Ljubljana",
  });
  const a = created.businessId;
  // Flowko U29a: S7, the U27/U28 actor tests assume the shared device switch on (U28b behaviour).
  await prismock.flowkoBusiness.update({ where: { id: a }, data: { openHolidays: [], sharedDevice: true } });
  const ana = await makeUser("Ana");
  const bor = await makeUser("Bor");
  const rok = await makeUser("Rok");
  const dan = await makeUser("Dan");
  const anaMember = await addLoginMember(db, a, ana, FlowkoBusinessRole.WORKER);
  const borMember = await addLoginMember(db, a, bor, FlowkoBusinessRole.WORKER);
  const rokMember = await addLoginMember(db, a, rok, FlowkoBusinessRole.STAFF);
  const danMember = await addLoginMember(db, a, dan, FlowkoBusinessRole.WORKER);
  const cene = await createDeskOnlyWorker(db, a, "Cene");
  await addStaffWithoutLogin(db, a, "Recepcija");

  const zala = await makeUser("Zala");
  await createBusiness(db, {
    ownerUserId: zala,
    name: "Salon B",
    slug: `bn-b-${seq}`,
    templateId: "hair-salon",
  });

  const services = await prismock.flowkoService.findMany({
    where: { businessId: a },
    select: { id: true, name: true },
  });
  const idOf = (name: string) => {
    const s = services.find((x) => x.name === name);
    if (!s) throw new Error(`fixture: service ${name} missing`);
    return s.id;
  };
  const ids = { mens: idOf("Moško striženje"), colouring: idOf("Barvanje") };
  const assign = (serviceId: number, memberId: number) =>
    prismock.flowkoServiceWorker.create({ data: { serviceId, memberId } });
  for (const memberId of [anaMember.memberId, danMember.memberId]) {
    await assign(ids.mens, memberId);
    await assign(ids.colouring, memberId);
  }
  await assign(ids.mens, borMember.memberId);

  const usual = (memberId: number, hours: ShiftEntry[]) =>
    setUsualWeek(db, olga, { memberId, usualWeek: week(hours), confirmOutsideOpening: false });
  for (const memberId of [anaMember.memberId, danMember.memberId]) {
    await usual(memberId, [{ from: "07:00", to: "15:00" }]);
  }
  await usual(borMember.memberId, [{ from: "12:00", to: "20:00" }]);

  const anaBooking = await book(olga, { workerMemberId: anaMember.memberId, serviceIds: [ids.colouring] });
  const borBooking = await book(olga, {
    customer: { name: "Jan", noContact: true },
    workerMemberId: borMember.memberId,
    serviceIds: [ids.mens],
    start: at("13:00"),
  });
  const danBooking = await book(olga, { workerMemberId: danMember.memberId, serviceIds: [ids.colouring] });
  await prismock.flowkoBusinessMember.update({
    where: { id: danMember.memberId },
    data: { status: FlowkoMemberStatus.LOCKED },
  });

  const plainType = await prismock.eventType.create({
    data: { title: "Olgin posvet", slug: `posvet-${seq}`, length: 30, owner: { connect: { id: olga } } },
    select: { id: true },
  });
  const plain = await prismock.booking.create({
    data: {
      uid: `plain-${seq}`,
      title: "Posvet",
      startTime: at("08:00"),
      endTime: at("08:30"),
      status: BookingStatus.ACCEPTED,
      user: { connect: { id: olga } },
      eventType: { connect: { id: plainType.id } },
      attendees: { create: { name: "Gost", email: "gost@example.com", timeZone: TZ } },
    },
    select: { id: true },
  });

  return {
    a,
    users: { olga, ana, bor, rok, zala },
    members: {
      olga: created.ownerMemberId,
      ana: anaMember.memberId,
      bor: borMember.memberId,
      cene: cene.memberId,
      rok: rokMember.memberId,
    },
    ana: anaBooking,
    bor: borBooking,
    dan: danBooking,
    olgaPlain: plain.id,
  };
}

let f: Fixture;

beforeEach(async () => {
  f = await setUp();
});

afterEach(() => {
  vi.restoreAllMocks();
});

async function expectCode(promise: Promise<unknown>, code: string): Promise<void> {
  await expect(promise).rejects.toMatchObject({
    name: "FlowkoBusinessError",
    code,
  } as Partial<FlowkoBusinessError>);
}

const correct = (
  actorUserId: number,
  bookingId: number,
  customer: CorrectCustomerInput["customer"],
  over: { actorMemberId?: number | null; syncGoogle?: (bookingId: number) => Promise<unknown> } = {}
) =>
  correctBusinessCustomer(
    db,
    actorUserId,
    { bookingId, customer, actorMemberId: over.actorMemberId },
    { syncGoogle: over.syncGoogle ?? (async () => undefined) }
  );
const stored = async (bookingId: number) => {
  const booking = await prismock.booking.findUnique({
    where: { id: bookingId },
    include: { attendees: true },
  });
  const [attendee] = booking?.attendees ?? [];
  return {
    title: booking?.title,
    uid: booking?.uid,
    responses: booking?.responses,
    name: attendee?.name,
    phone: attendee?.phoneNumber,
    email: attendee?.email,
  };
};
const corrections = (bookingId: number) =>
  prismock.flowkoBookingAction.findMany({ where: { bookingId, action: "GUESTS_ADDED" } });
const MARIJA = { name: "Marija Novak", phone: "+38641123456", email: null };

describe("correctBusinessCustomer (U32d)", () => {
  it("name, phone and e-mail change together: attendee, answers, title; the history says which, not what", async () => {
    expect(
      await correct(f.users.olga, f.ana, {
        name: " Marija Novakova ",
        phone: "031 555 666",
        email: "Marija@Example.com",
      })
    ).toEqual({ status: "corrected" });
    expect(await stored(f.ana)).toMatchObject({
      title: "Barvanje (Ana, Marija Novakova)",
      name: "Marija Novakova",
      phone: "+38631555666",
      email: "marija@example.com",
      responses: {
        name: "Marija Novakova",
        email: "marija@example.com",
        attendeePhoneNumber: "+38631555666",
      },
    });
    const rows = await corrections(f.ana);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      businessId: f.a,
      actorMemberId: f.members.olga,
      actorName: "Olga",
      userId: f.users.olga,
      details: { corrected: ["name", "phone", "email"] },
    });
  });

  it("only the changed fields are named; the other appointments of the same customer stay", async () => {
    await correct(f.users.olga, f.ana, { ...MARIJA, phone: "031 555 666" });
    expect((await corrections(f.ana)).map((a) => a.details)).toEqual([{ corrected: ["phone"] }]);
    expect((await stored(f.ana)).title).toBe("Barvanje (Ana, Marija Novak)");
    expect(await stored(f.dan)).toMatchObject({ name: "Marija Novak", phone: "+38641123456" });
  });

  it("a cleared contact's key is gone from the answers", async () => {
    await correct(f.users.olga, f.ana, { ...MARIJA, email: "marija@example.com" });
    await correct(f.users.olga, f.ana, { phone: "" });
    const onlyEmail = await stored(f.ana);
    expect(onlyEmail).toMatchObject({ phone: null, email: "marija@example.com" });
    expect(onlyEmail.responses).toEqual({ name: "Marija Novak", email: "marija@example.com" });

    await correct(f.users.olga, f.ana, { phone: MARIJA.phone, email: null });
    const onlyPhone = await stored(f.ana);
    expect(onlyPhone.responses).toEqual({ name: "Marija Novak", attendeePhoneNumber: "+38641123456" });
    expect(onlyPhone.email).toMatch(/@sms\.cal\.com$/);
  });

  it("a field left out stays as stored: an old view that changes one field overwrites nothing newer", async () => {
    await correct(f.users.olga, f.ana, { email: "nova@example.com" });
    const { uid } = await stored(f.ana);
    await correct(f.users.rok, f.ana, { name: "Marija N." });
    await correct(f.users.rok, f.ana, { phone: "031 555 666" });
    expect(await stored(f.ana)).toMatchObject({
      uid,
      title: "Barvanje (Ana, Marija N.)",
      name: "Marija N.",
      phone: "+38631555666",
      email: "nova@example.com",
      responses: { name: "Marija N.", email: "nova@example.com", attendeePhoneNumber: "+38631555666" },
    });
    expect((await corrections(f.ana)).map((a) => a.details)).toEqual([
      { corrected: ["email"] },
      { corrected: ["name"] },
      { corrected: ["phone"] },
    ]);
  });

  it("clearing both contacts is refused; a name-only customer keeps the placeholder when the name changes", async () => {
    await expectCode(correct(f.users.olga, f.ana, { phone: null }), "bad_customer");
    expect(await stored(f.ana)).toMatchObject({ phone: "+38641123456" });
    expect(await corrections(f.ana)).toEqual([]);

    const before = await stored(f.bor);
    await correct(f.users.olga, f.bor, { name: "Jan Kos" });
    expect(await stored(f.bor)).toEqual({
      ...before,
      name: "Jan Kos",
      title: "Moško striženje (Bor, Jan Kos)",
      responses: { name: "Jan Kos", email: before.email },
    });
  });

  it("a name-only customer gets a phone or an e-mail, the placeholder is gone", async () => {
    await correct(f.users.olga, f.bor, { name: "Jan", phone: "041 222 333" });
    const now = await stored(f.bor);
    expect(now.responses).toEqual({ name: "Jan", attendeePhoneNumber: "+38641222333" });
    expect(now.email).toMatch(/@sms\.cal\.com$/);
    expect((await corrections(f.bor)).map((a) => a.details)).toEqual([{ corrected: ["phone"] }]);
  });

  it("the customer rules are create's: no name, a half-typed phone, a bad or a reserved e-mail → bad_customer", async () => {
    for (const bad of [
      { ...MARIJA, name: " " },
      { ...MARIJA, phone: "041 12" },
      { ...MARIJA, email: "marija@" },
      { ...MARIJA, email: "x@flowko.invalid" },
    ]) {
      await expectCode(correct(f.users.olga, f.ana, bad), "bad_customer");
    }
    expect(await corrections(f.ana)).toEqual([]);
  });

  it("the same values again: success, nothing written, no Google call", async () => {
    const before = await prismock.booking.findUnique({ where: { id: f.ana } });
    const syncGoogle = vi.fn(async () => undefined);
    expect(
      await correct(f.users.olga, f.ana, { name: "Marija Novak ", phone: "041 123 456" }, { syncGoogle })
    ).toEqual({ status: "corrected" });
    expect(await prismock.booking.findUnique({ where: { id: f.ana } })).toEqual(before);
    expect(await corrections(f.ana)).toEqual([]);
    expect(syncGoogle).not.toHaveBeenCalled();
  });

  it("works on an appointment that ended long ago", async () => {
    vi.useFakeTimers({ now: new Date("2027-03-01T08:00:00Z"), toFake: ["Date"] });
    try {
      expect(await correct(f.users.olga, f.ana, { ...MARIJA, name: "Marija N." })).toEqual({
        status: "corrected",
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it("a cancelled or a pending appointment → booking_not_active", async () => {
    await prismock.booking.update({ where: { id: f.bor }, data: { status: BookingStatus.PENDING } });
    await expectCode(correct(f.users.olga, f.bor, { name: "Jan Kos" }), "booking_not_active");
    await cancelBusinessBooking(db, f.users.olga, { bookingId: f.ana }, BOOKED_AT, { sendMails: false });
    await expectCode(correct(f.users.olga, f.ana, { ...MARIJA, name: "Marija N." }), "booking_not_active");
    expect((await stored(f.ana)).name).toBe("Marija Novak");
  });

  it("rights: Ana her own, not Bor's; staff and the owner anyone's, a locked worker's too; strangers none", async () => {
    const name = { ...MARIJA, name: "Marija N." };
    await correct(f.users.ana, f.ana, name);
    await expectCode(correct(f.users.ana, f.bor, { name: "Jan Kos" }), "forbidden");
    await expectCode(correct(f.users.ana, f.ana, name, { actorMemberId: f.members.olga }), "forbidden");
    await correct(f.users.rok, f.bor, { name: "Jan Kos" });
    await correct(f.users.olga, f.dan, name);
    expect(await stored(f.dan)).toMatchObject({ name: "Marija N.", title: "Barvanje (Dan, Marija N.)" });
    await expectCode(correct(f.users.zala, f.ana, name), "forbidden");
    await expectCode(correct(f.users.olga, 999_999, name), "forbidden");
    await expectCode(correct(f.users.olga, 1.5, name), "forbidden");
    await expectCode(correct(f.users.olga, f.olgaPlain, name), "not_business_booking");
  });

  it("Google follows after the commit; its failure never undoes the correction", async () => {
    const syncGoogle = vi.fn(async (_bookingId: number, _previousUid?: string) => {
      expect((await stored(f.ana)).name).toBe("Marija N.");
      throw new Error("google down");
    });
    expect(await correct(f.users.olga, f.ana, { ...MARIJA, name: "Marija N." }, { syncGoogle })).toEqual({
      status: "corrected",
    });
    expect(syncGoogle.mock.calls).toEqual([[f.ana]]);
    expect((await stored(f.ana)).name).toBe("Marija N.");
  });

  it("a replaced or removed e-mail gives the booking a new uid; Google learns the earlier one", async () => {
    const syncGoogle = vi.fn(async (_bookingId: number, _previousUid?: string) => undefined);
    const first = { ...MARIJA, email: "marija@example.com" };
    const { uid } = await stored(f.ana);
    await correct(f.users.olga, f.ana, first, { syncGoogle });
    expect((await stored(f.ana)).uid).toBe(uid);

    await correct(f.users.olga, f.ana, { ...first, email: "mija@example.com" }, { syncGoogle });
    const replaced = (await stored(f.ana)).uid;
    expect(replaced).not.toBe(uid);
    await correct(f.users.olga, f.ana, MARIJA, { syncGoogle });
    expect([uid, replaced]).not.toContain((await stored(f.ana)).uid);
    expect(syncGoogle.mock.calls).toEqual([[f.ana], [f.ana, uid], [f.ana, replaced]]);
  });
});
