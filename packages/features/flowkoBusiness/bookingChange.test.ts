// Flowko U27: cancel (staff W7, customer W8) and move (W9) of business bookings on prismock. The fixture is
// bookingWriter.test.ts's: business A (owner Olga, login workers Ana, Bor and Dan (LOCKED after his booking is
// written), desk-only worker Cene, staff Rok) and B (owner Zala, worker Bea); usual weeks Mon–Fri 07–15 (Bor
// 12–20). Prismock ignores the idempotency extension, unique keys and $executeRaw: the lock is an injected vi.fn,
// and the real lock, key and P2002 are proven on Postgres (bookingWriter.integration-test.ts). The mail module is
// mocked; the writer's after-commit helper is exercised with throwing senders.
import prismock from "@calcom/testing/lib/__mocks__/prisma";
// The prismock factory runs when @calcom/prisma is first imported.
import "@calcom/prisma";
import type { ShiftEntry, WeekHours } from "@calcom/lib/flowkoBusiness/roster";
import { wallClockToMs } from "@calcom/lib/flowkoSalon";
import { IdempotencyKeyService } from "@calcom/lib/idempotencyKey/idempotencyKeyService";
import logger from "@calcom/lib/logger";
import { Prisma } from "@calcom/prisma/client";
import { BookingStatus, FlowkoBusinessRole, FlowkoMemberStatus } from "@calcom/prisma/enums";
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";
import { cancelBusinessBooking, cancelBusinessBookingAsCustomer, moveBusinessBooking } from "./bookingChange";
import { getFreeStarts } from "./bookingDay";
import * as bookingMail from "./bookingMail";
import { type CreateBookingInput, createBusinessBooking, type WriterDeps } from "./bookingWriter";
import { addLoginMember, addStaffWithoutLogin, createBusiness, createDeskOnlyWorker } from "./business";
import type { FlowkoDb } from "./db";
import type { FlowkoBusinessError } from "./errors";
import { setUsualWeek } from "./roster";

// Flowko U29e: E7 — `mailModule.loadFails` makes every read of the mocked module's notice export throw, as a module
// that fails to load would inside sendMailAfterCommit (the senders map reads every export).
const mailModule = vi.hoisted(() => ({ loadFails: false }));
vi.mock("./bookingMail", () => {
  const notice = vi.fn(async () => undefined);
  return {
    sendBusinessBookingCreated: vi.fn(async () => undefined),
    sendBusinessBookingMoved: vi.fn(async () => undefined),
    sendBusinessBookingCancelled: vi.fn(async () => undefined),
    sendOnlineVisitMails: vi.fn(async () => undefined), // Flowko U41
    get sendBusinessCancelNotice() {
      if (mailModule.loadFails) throw new Error("Flowko test: the mail module did not load");
      return notice;
    },
  };
});

const db = prismock as unknown as FlowkoDb;
const TZ = "Europe/Ljubljana";
const NOW = new Date("2026-11-09T06:00:00Z"); // Mon 07:00 in Ljubljana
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
  users: { olga: number; ana: number; bor: number; rok: number; dan: number; zala: number; bea: number };
  members: { olga: number; ana: number; bor: number; cene: number; dan: number; rok: number; zala: number };
  services: Record<"mens" | "colouring", number>;
  /** Ana Barvanje 09:00–10:40, phone-only customer Marija Novak. */
  ana: { bookingId: number; uid: string };
  /** Bor men's cut 13:00–13:30. */
  bor: { bookingId: number; uid: string };
  /** Dan (LOCKED after it was written) Barvanje 09:00. */
  dan: { bookingId: number; uid: string };
  /** Olga's own booking on an ordinary event type (not a business booking). */
  olgaPlain: number;
};

let lockWorker: ReturnType<typeof vi.fn<NonNullable<WriterDeps["lockWorker"]>>>;
let googleBusy: ReturnType<typeof vi.fn<NonNullable<WriterDeps["googleBusy"]>>>;

function bookingInput(over: Partial<CreateBookingInput>): CreateBookingInput {
  return {
    workerMemberId: 0,
    serviceIds: [],
    start: at("09:00"),
    customer: { name: "Marija Novak", phone: "041 123 456" },
    confirmOverride: false,
    ...over,
  };
}

async function book(actorUserId: number, over: Partial<CreateBookingInput>) {
  const result = await createBusinessBooking(db, actorUserId, bookingInput(over), NOW, {
    lockWorker,
    googleBusy,
    sendMails: false,
  });
  if (result.status !== "created")
    throw new Error(`fixture: expected created, got ${JSON.stringify(result)}`);
  return { bookingId: result.bookingId, uid: result.uid };
}

async function setUp(): Promise<Fixture> {
  const olga = await makeUser("Olga");
  const created = await createBusiness(db, {
    ownerUserId: olga,
    name: "Salon A",
    slug: `bc-a-${seq}`,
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
  const createdB = await createBusiness(db, {
    ownerUserId: zala,
    name: "Salon B",
    slug: `bc-b-${seq}`,
    templateId: "hair-salon",
  });
  const bea = await makeUser("Bea");
  await addLoginMember(db, createdB.businessId, bea, FlowkoBusinessRole.WORKER);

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
  for (const memberId of [anaMember.memberId, cene.memberId, danMember.memberId]) {
    await assign(ids.mens, memberId);
    await assign(ids.colouring, memberId);
  }
  await assign(ids.mens, borMember.memberId);

  const usual = (memberId: number, hours: ShiftEntry[]) =>
    setUsualWeek(db, olga, { memberId, usualWeek: week(hours), confirmOutsideOpening: false });
  for (const memberId of [anaMember.memberId, cene.memberId, danMember.memberId]) {
    await usual(memberId, [{ from: "07:00", to: "15:00" }]);
  }
  await usual(borMember.memberId, [{ from: "12:00", to: "20:00" }]);

  const anaBooking = await book(olga, { workerMemberId: anaMember.memberId, serviceIds: [ids.colouring] });
  const borBooking = await book(olga, {
    workerMemberId: borMember.memberId,
    serviceIds: [ids.mens],
    start: at("13:00"),
  });
  const danBooking = await book(olga, { workerMemberId: danMember.memberId, serviceIds: [ids.colouring] });
  // Dan is locked after his set-up and his booking (a locked worker keeps both).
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
      startTime: at("12:00"),
      endTime: at("12:30"),
      status: BookingStatus.ACCEPTED,
      user: { connect: { id: olga } },
      eventType: { connect: { id: plainType.id } },
    },
    select: { id: true },
  });

  return {
    a,
    users: { olga, ana, bor, rok, dan, zala, bea },
    members: {
      olga: created.ownerMemberId,
      ana: anaMember.memberId,
      bor: borMember.memberId,
      cene: cene.memberId,
      dan: danMember.memberId,
      rok: rokMember.memberId,
      zala: createdB.ownerMemberId,
    },
    services: ids,
    ana: anaBooking,
    bor: borBooking,
    dan: danBooking,
    olgaPlain: plain.id,
  };
}

let f: Fixture;
const mail = {
  created: vi.mocked(bookingMail.sendBusinessBookingCreated),
  moved: vi.mocked(bookingMail.sendBusinessBookingMoved),
  cancelled: vi.mocked(bookingMail.sendBusinessBookingCancelled),
  notice: vi.mocked(bookingMail.sendBusinessCancelNotice), // Flowko U29e: E7
};
/** Every sub-logger is a tslog Logger: the prototype's error catches the writer's log line. */
let logError: MockInstance<(...args: unknown[]) => unknown>;

beforeEach(async () => {
  lockWorker = vi.fn(async () => undefined);
  googleBusy = vi.fn(async () => ({ busy: [], unavailable: false }));
  f = await setUp();
  lockWorker.mockClear();
  googleBusy.mockClear();
  for (const m of Object.values(mail)) m.mockReset();
  logError = vi
    .spyOn(Object.getPrototypeOf(logger) as { error: (...args: unknown[]) => unknown }, "error")
    .mockImplementation(() => undefined);
});

afterEach(() => {
  mailModule.loadFails = false; // Flowko U29e: E7
  vi.restoreAllMocks();
});

async function expectCode(promise: Promise<unknown>, code: string): Promise<void> {
  await expect(promise).rejects.toMatchObject({
    name: "FlowkoBusinessError",
    code,
  } as Partial<FlowkoBusinessError>);
}

const bookingOf = (id: number) => prismock.booking.findUnique({ where: { id } });
const stepsOf = (bookingId: number) =>
  prismock.flowkoBookingStep.findMany({ where: { bookingId }, orderBy: { index: "asc" } });
const actionsOf = (bookingId: number) =>
  prismock.flowkoBookingAction.findMany({ where: { bookingId }, orderBy: { id: "asc" } });
const stepTimes = async (bookingId: number) =>
  (await stepsOf(bookingId)).map((s) => [
    s.index,
    s.kind,
    s.startTime,
    s.endTime,
    s.serviceId,
    s.serviceName,
  ]);

const cancel = (actorUserId: number, bookingId: number, now = NOW, extra: { reason?: string | null } = {}) =>
  cancelBusinessBooking(db, actorUserId, { bookingId, ...extra }, now);
// Flowko U29i: optional `reason` for the customer link.
const cancelByUid = (uid: string, sessionUserId: number | null, now = NOW, reason?: string | null) =>
  cancelBusinessBookingAsCustomer(db, { uid, sessionUserId, ...(reason !== undefined && { reason }) }, now);
const move = (
  actorUserId: number,
  bookingId: number,
  start: Date,
  // Flowko U28: `now` per call (R6).
  over: { confirmOverride?: boolean; actorMemberId?: number; now?: Date } = {},
  deps: WriterDeps = {}
) =>
  moveBusinessBooking(
    db,
    actorUserId,
    { bookingId, start, confirmOverride: over.confirmOverride ?? false, actorMemberId: over.actorMemberId },
    over.now ?? NOW,
    { lockWorker, googleBusy, ...deps }
  );

describe("cancelBusinessBooking (W7, staff)", () => {
  it("Olga cancels Ana's booking: CANCELLED, cancelledBy null, iCalSequence +1, steps kept, CANCELLED action", async () => {
    const before = await bookingOf(f.ana.bookingId);
    const stepsBefore = await stepTimes(f.ana.bookingId);

    expect(await cancel(f.users.olga, f.ana.bookingId, NOW, { reason: "  Stranka je zbolela  " })).toEqual({
      status: "cancelled",
    });

    const after = await bookingOf(f.ana.bookingId);
    expect(after).toMatchObject({
      status: BookingStatus.CANCELLED,
      cancelledBy: null,
      cancellationReason: null, // Flowko U29i: P1 — a desk reason is stored on the action, not on the booking
      iCalSequence: (before?.iCalSequence ?? 0) + 1,
      uid: f.ana.uid,
      startTime: at("09:00"),
    });
    expect(await stepTimes(f.ana.bookingId)).toEqual(stepsBefore);
    expect(stepsBefore).toHaveLength(3);
    const actions = await actionsOf(f.ana.bookingId);
    expect(actions.map((a) => a.action)).toEqual(["CREATED", "CANCELLED"]);
    expect(actions[1]).toMatchObject({
      businessId: f.a,
      actorMemberId: f.members.olga,
      actorName: "Olga",
      userId: f.users.olga,
      details: { reason: "Stranka je zbolela" }, // Flowko U29i: P1
    });
    expect(mail.cancelled).toHaveBeenCalledTimes(1);
    expect(mail.cancelled).toHaveBeenCalledWith(f.ana.bookingId);
  });

  it("a second cancel → booking_not_active; one CANCELLED action only", async () => {
    await cancel(f.users.olga, f.ana.bookingId);
    await expectCode(cancel(f.users.olga, f.ana.bookingId), "booking_not_active");
    const actions = await actionsOf(f.ana.bookingId);
    expect(actions.filter((a) => a.action === "CANCELLED")).toHaveLength(1);
    expect((await bookingOf(f.ana.bookingId))?.iCalSequence).toBe(1);
  });

  it("a booking that ended → booking_not_active", async () => {
    await expectCode(cancel(f.users.olga, f.ana.bookingId, at("10:40")), "booking_not_active");
    expect((await bookingOf(f.ana.bookingId))?.status).toBe(BookingStatus.ACCEPTED);
  });

  it("a booking that has started may still be cancelled by staff", async () => {
    expect(await cancel(f.users.olga, f.ana.bookingId, at("09:10"))).toEqual({ status: "cancelled" });
  });

  it("Olga's own booking on an ordinary event type → not_business_booking", async () => {
    await expectCode(cancel(f.users.olga, f.olgaPlain), "not_business_booking");
    expect((await bookingOf(f.olgaPlain))?.status).toBe(BookingStatus.ACCEPTED);
  });

  it("Ana cancels Bor's → forbidden; Zala → forbidden; 999999 → forbidden", async () => {
    await expectCode(cancel(f.users.ana, f.bor.bookingId), "forbidden");
    await expectCode(cancel(f.users.zala, f.ana.bookingId), "forbidden");
    await expectCode(cancel(f.users.olga, 999_999), "forbidden");
    expect((await bookingOf(f.bor.bookingId))?.status).toBe(BookingStatus.ACCEPTED);
    expect((await bookingOf(f.ana.bookingId))?.status).toBe(BookingStatus.ACCEPTED);
  });

  it("Dan's booking (LOCKED worker) is cancelled by Olga", async () => {
    expect(await cancel(f.users.olga, f.dan.bookingId)).toEqual({ status: "cancelled" });
    expect((await bookingOf(f.dan.bookingId))?.status).toBe(BookingStatus.CANCELLED);
  });

  it("Ana cancels her own; Rok (staff) cancels Bor's with actor Recepcija", async () => {
    await cancel(f.users.ana, f.ana.bookingId);
    expect((await actionsOf(f.ana.bookingId))[1]).toMatchObject({ actorMemberId: f.members.ana });
    const recepcija = await prismock.flowkoBusinessMember.findFirst({ where: { displayName: "Recepcija" } });
    await cancelBusinessBooking(
      db,
      f.users.rok,
      { bookingId: f.bor.bookingId, actorMemberId: recepcija?.id },
      NOW
    );
    expect((await actionsOf(f.bor.bookingId))[1]).toMatchObject({
      actorMemberId: recepcija?.id,
      actorName: "Recepcija",
      userId: f.users.rok,
    });
  });

  it("a reason over 500 characters → bad_booking; nothing written", async () => {
    await expectCode(cancel(f.users.olga, f.ana.bookingId, NOW, { reason: "x".repeat(501) }), "bad_booking");
    expect((await bookingOf(f.ana.bookingId))?.status).toBe(BookingStatus.ACCEPTED);
    await cancel(f.users.olga, f.ana.bookingId, NOW, { reason: "x".repeat(500) });
    // Flowko U29i: P1 — the desk text lives in the action's details.
    expect((await bookingOf(f.ana.bookingId))?.cancellationReason).toBeNull();
    const stored = (await actionsOf(f.ana.bookingId))[1].details as { reason: string };
    expect(stored.reason).toHaveLength(500);
  });
});

// Flowko U29e: E6, R10 — the hand-over marker. „Prestavi k drugemu delavcu“ cancels the old booking with
// `handoverToMemberId`; the server accepts it only from an OWNER or STAFF session (the mayReenter rule) for an ACTIVE
// OWNER/WORKER member of the booking's business other than the booking's own worker, and stores it in the CANCELLED
// action's details; anything else is forbidden with nothing written.
describe("cancelBusinessBooking with a hand-over marker (Flowko U29e, R10)", () => {
  const handover = (
    actorUserId: number,
    bookingId: number,
    handoverToMemberId: number,
    actorMemberId?: number
  ) =>
    cancelBusinessBooking(
      db,
      actorUserId,
      { bookingId, reason: "Prestavljeno k: X", handoverToMemberId, actorMemberId },
      NOW
    );
  const untouched = async (bookingId: number) => {
    expect((await bookingOf(bookingId))?.status).toBe(BookingStatus.ACCEPTED);
    expect((await actionsOf(bookingId)).map((a) => a.action)).toEqual(["CREATED"]);
    expect(mail.cancelled).not.toHaveBeenCalled();
  };

  it("the owner names an ACTIVE worker: cancelled, the marker in details, the reason kept, the mail sent", async () => {
    expect(await handover(f.users.olga, f.ana.bookingId, f.members.bor)).toEqual({ status: "cancelled" });
    const after = await bookingOf(f.ana.bookingId);
    // Flowko U29i: P1 — the hand-over text goes to the action's details, never to the booking.
    expect(after).toMatchObject({ status: BookingStatus.CANCELLED, cancellationReason: null });
    const actions = await actionsOf(f.ana.bookingId);
    expect(actions[1]).toMatchObject({
      action: "CANCELLED",
      actorMemberId: f.members.olga,
      actorName: "Olga",
      userId: f.users.olga,
      details: { handoverToMemberId: f.members.bor, reason: "Prestavljeno k: X" },
    });
    expect(actions[1].details as Record<string, unknown>).toEqual({
      handoverToMemberId: f.members.bor,
      reason: "Prestavljeno k: X",
    });
    expect(mail.cancelled).toHaveBeenCalledTimes(1);
  });

  it("the owner may name a desk-only worker; staff Rok may name a worker and the owner", async () => {
    await handover(f.users.olga, f.ana.bookingId, f.members.cene);
    expect((await actionsOf(f.ana.bookingId))[1].details).toEqual({
      handoverToMemberId: f.members.cene,
      reason: "Prestavljeno k: X",
    });
    await handover(f.users.rok, f.bor.bookingId, f.members.olga);
    expect((await actionsOf(f.bor.bookingId))[1]).toMatchObject({
      actorMemberId: f.members.rok,
      details: { handoverToMemberId: f.members.olga, reason: "Prestavljeno k: X" },
    });
  });

  it("a WORKER session (Ana, her own booking) with the marker → forbidden, nothing written", async () => {
    await expectCode(handover(f.users.ana, f.ana.bookingId, f.members.bor), "forbidden");
    await untouched(f.ana.bookingId);
  });

  it("the booking's own worker as the target → forbidden", async () => {
    await expectCode(handover(f.users.olga, f.ana.bookingId, f.members.ana), "forbidden");
    await untouched(f.ana.bookingId);
  });

  it("a STAFF target (Rok, Recepcija) → forbidden", async () => {
    const recepcija = await prismock.flowkoBusinessMember.findFirst({ where: { displayName: "Recepcija" } });
    await expectCode(handover(f.users.olga, f.ana.bookingId, f.members.rok), "forbidden");
    await expectCode(handover(f.users.olga, f.ana.bookingId, recepcija?.id ?? 0), "forbidden");
    await untouched(f.ana.bookingId);
  });

  it("a LOCKED, a foreign and a missing member → forbidden", async () => {
    await expectCode(handover(f.users.olga, f.ana.bookingId, f.members.dan), "forbidden");
    await expectCode(handover(f.users.olga, f.ana.bookingId, f.members.zala), "forbidden");
    await expectCode(handover(f.users.olga, f.ana.bookingId, 999_999), "forbidden");
    await untouched(f.ana.bookingId);
  });

  it("a non-integer or non-positive target → forbidden", async () => {
    for (const bad of [1.5, 0, -3, Number.NaN, 2_147_483_648]) {
      await expectCode(handover(f.users.olga, f.ana.bookingId, bad), "forbidden");
    }
    await untouched(f.ana.bookingId);
  });

  it("a target that was ACTIVE is LOCKED before the cancel → forbidden", async () => {
    await prismock.flowkoBusinessMember.update({
      where: { id: f.members.bor },
      data: { status: FlowkoMemberStatus.LOCKED },
    });
    await expectCode(handover(f.users.olga, f.ana.bookingId, f.members.bor), "forbidden");
    await untouched(f.ana.bookingId);
  });

  it("without the marker (undefined or null): no details, as before", async () => {
    await cancelBusinessBooking(
      db,
      f.users.olga,
      { bookingId: f.ana.bookingId, handoverToMemberId: undefined },
      NOW
    );
    expect((await actionsOf(f.ana.bookingId))[1].details).toBeNull();
    await cancelBusinessBooking(
      db,
      f.users.olga,
      { bookingId: f.bor.bookingId, handoverToMemberId: null },
      NOW
    );
    expect((await actionsOf(f.bor.bookingId))[1].details).toBeNull();
  });
});

describe("cancelBusinessBookingAsCustomer (W8, the mail's link)", () => {
  it("no session: CANCELLED, actor = the customer (no member, the form's name, no user)", async () => {
    expect(await cancelByUid(f.ana.uid, null)).toEqual({ status: "cancelled" });
    expect(await bookingOf(f.ana.bookingId)).toMatchObject({
      status: BookingStatus.CANCELLED,
      cancelledBy: null,
    });
    expect((await actionsOf(f.ana.bookingId))[1]).toMatchObject({
      action: "CANCELLED",
      actorMemberId: null,
      actorName: "Marija Novak",
      userId: null,
    });
    expect(mail.cancelled).toHaveBeenCalledWith(f.ana.bookingId);
  });

  // Flowko U29e: E6, R9 — the customer's cancel is marked in the action's details (survives a member SetNull).
  it("the customer branch stores details { by: customer }; the staff path through the link stores none", async () => {
    await cancelByUid(f.ana.uid, null);
    expect((await actionsOf(f.ana.bookingId))[1].details).toEqual({ by: "customer" });
    await cancelByUid(f.bor.uid, f.users.olga);
    expect((await actionsOf(f.bor.bookingId))[1]).toMatchObject({
      actorMemberId: f.members.olga,
      details: null,
    });
  });

  // Flowko U29i: P1 — the customer's own text stays on the booking (the salon notice reads it); details unchanged.
  it("a customer cancel with a reason: the text stays in cancellationReason, details exactly { by: customer }", async () => {
    await cancelByUid(f.ana.uid, null, NOW, "Zbolela sem");
    expect((await bookingOf(f.ana.bookingId))?.cancellationReason).toBe("Zbolela sem");
    expect((await actionsOf(f.ana.bookingId))[1].details).toEqual({ by: "customer" });
  });

  // Flowko U29i: P1 — a signed-in member through the link takes the staff path: the text goes to details.
  it("a signed-in member through the link with a reason: cancellationReason null, details { reason }", async () => {
    await cancelByUid(f.bor.uid, f.users.olga, NOW, "Delavka je odsotna");
    expect((await bookingOf(f.bor.bookingId))?.cancellationReason).toBeNull();
    expect((await actionsOf(f.bor.bookingId))[1].details).toEqual({ reason: "Delavka je odsotna" });
  });

  it("another business's owner signed in is a customer: details { by: customer }", async () => {
    await cancelByUid(f.ana.uid, f.users.zala);
    expect((await actionsOf(f.ana.bookingId))[1].details).toEqual({ by: "customer" });
  });

  it("Ana's session on her own booking: the staff path, action by Ana's member", async () => {
    await cancelByUid(f.ana.uid, f.users.ana);
    expect((await actionsOf(f.ana.bookingId))[1]).toMatchObject({
      actorMemberId: f.members.ana,
      actorName: "Ana",
      userId: f.users.ana,
    });
  });

  it("Ana's session on Bor's booking → forbidden, the booking stays ACCEPTED", async () => {
    await expectCode(cancelByUid(f.bor.uid, f.users.ana), "forbidden");
    expect((await bookingOf(f.bor.bookingId))?.status).toBe(BookingStatus.ACCEPTED);
    expect(await actionsOf(f.bor.bookingId)).toHaveLength(1);
  });

  it("another business's owner (Zala) signed in is a customer here", async () => {
    await cancelByUid(f.ana.uid, f.users.zala);
    expect((await actionsOf(f.ana.bookingId))[1]).toMatchObject({
      actorMemberId: null,
      actorName: "Marija Novak",
      userId: f.users.zala,
    });
  });

  it("a booking that has started: customer → booking_not_active, staff → allowed", async () => {
    await expectCode(cancelByUid(f.ana.uid, null, at("09:00")), "booking_not_active");
    expect((await bookingOf(f.ana.bookingId))?.status).toBe(BookingStatus.ACCEPTED);
    expect(await cancel(f.users.olga, f.ana.bookingId, at("09:00"))).toEqual({ status: "cancelled" });
  });

  it("a uid that is no business booking (or unknown) → not_business_booking", async () => {
    await expectCode(cancelByUid(`plain-${seq}`, null), "not_business_booking");
    await expectCode(cancelByUid("no-such-uid", null), "not_business_booking");
  });
});

describe("moveBusinessBooking (W9)", () => {
  it("the 09:00 Barvanje to 09:15: moved in place, steps rewritten, reminders gone, RESCHEDULED action", async () => {
    await prismock.booking.update({
      where: { id: f.ana.bookingId },
      data: { rescheduled: false, fromReschedule: "earlier-uid", rescheduledBy: "earlier@example.com" },
    });
    await prismock.flowkoAttendeeReminder.create({
      data: { bookingId: f.ana.bookingId, offsetMinutes: 1440 },
    });
    await prismock.flowkoAttendeeReminder.create({
      data: { bookingId: f.bor.bookingId, offsetMinutes: 1440 },
    });

    const result = await move(f.users.olga, f.ana.bookingId, at("09:15"));
    expect(result).toEqual({ status: "moved", bookingId: f.ana.bookingId, uid: f.ana.uid });

    const after = await bookingOf(f.ana.bookingId);
    expect(after).toMatchObject({
      uid: f.ana.uid,
      status: BookingStatus.ACCEPTED,
      startTime: at("09:15"),
      endTime: at("10:55"),
      iCalSequence: 1,
      idempotencyKey: IdempotencyKeyService.generate({
        startTime: at("09:15"),
        endTime: at("10:55"),
        userId: f.users.ana,
      }),
      rescheduled: false,
      fromReschedule: "earlier-uid",
      rescheduledBy: "earlier@example.com",
      title: "Barvanje (Ana, Marija Novak)",
    });
    expect(await stepTimes(f.ana.bookingId)).toEqual([
      [0, "busy", at("09:15"), at("09:45"), f.services.colouring, "Barvanje"],
      [1, "processing", at("09:45"), at("10:25"), f.services.colouring, "Barvanje"],
      [2, "busy", at("10:25"), at("10:55"), f.services.colouring, "Barvanje"],
    ]);
    expect(await prismock.flowkoAttendeeReminder.count({ where: { bookingId: f.ana.bookingId } })).toBe(0);
    expect(await prismock.flowkoAttendeeReminder.count({ where: { bookingId: f.bor.bookingId } })).toBe(1);

    const actions = await actionsOf(f.ana.bookingId);
    expect(actions.map((a) => a.action)).toEqual(["CREATED", "RESCHEDULED"]);
    expect(actions[1]).toMatchObject({
      businessId: f.a,
      actorMemberId: f.members.olga,
      actorName: "Olga",
      userId: f.users.olga,
      details: { fromStart: at("09:00").toISOString(), toStart: at("09:15").toISOString() },
    });
    expect(lockWorker).toHaveBeenCalledTimes(1);
    expect(lockWorker.mock.calls[0][1]).toBe(f.users.ana);
    expect(mail.moved).toHaveBeenCalledTimes(1);
    expect(mail.moved).toHaveBeenCalledWith(f.ana.bookingId);
  });

  it("a move onto a time that collides only with the booking itself → no overlaps_booking", async () => {
    // 09:45: busy 09:45–10:15 would overlap the booking's own busy step 10:10–10:40.
    const result = await move(f.users.olga, f.ana.bookingId, at("09:45"));
    expect(result.status).toBe("moved");
    expect((await bookingOf(f.ana.bookingId))?.startTime).toEqual(at("09:45"));
  });

  it("a collision with another booking → needs_confirm, nothing written; the override moves it", async () => {
    const cut = await book(f.users.olga, {
      workerMemberId: f.members.ana,
      serviceIds: [f.services.mens],
      start: at("09:30"),
    });
    const stepsBefore = await stepTimes(f.ana.bookingId);

    const refused = await move(f.users.olga, f.ana.bookingId, at("09:15"));
    expect(refused).toEqual({
      status: "needs_confirm",
      problems: [
        {
          kind: "overlaps_booking",
          step: 0,
          with: { start: at("09:30").getTime(), end: at("10:00").getTime() },
        },
      ],
      googleUnavailable: false, // Flowko U28: R7
    });
    expect((await bookingOf(f.ana.bookingId))?.startTime).toEqual(at("09:00"));
    expect(await stepTimes(f.ana.bookingId)).toEqual(stepsBefore);
    expect(await actionsOf(f.ana.bookingId)).toHaveLength(1);
    expect(mail.moved).not.toHaveBeenCalled();

    const moved = await move(f.users.olga, f.ana.bookingId, at("09:15"), { confirmOverride: true });
    expect(moved.status).toBe("moved");
    expect((await actionsOf(f.ana.bookingId))[1].details).toEqual({
      fromStart: at("09:00").toISOString(),
      toStart: at("09:15").toISOString(),
      overrides: ["overlaps_booking"],
    });
    expect((await bookingOf(cut.bookingId))?.startTime).toEqual(at("09:30"));
  });

  it("fromStart and the step copy are the ones stored at lock time, not the pre-read ones", async () => {
    // Another desk's move commits while this one waits for the lock: the booking is now at 08:00 with a
    // 50-minute processing step (08:00–08:30 busy, 08:30–09:20 processing, 09:20–09:50 busy).
    lockWorker.mockImplementationOnce(async () => {
      await prismock.booking.update({
        where: { id: f.ana.bookingId },
        data: { startTime: at("08:00"), endTime: at("09:50") },
      });
      const shifted: Array<[number, string, string]> = [
        [0, "08:00", "08:30"],
        [1, "08:30", "09:20"],
        [2, "09:20", "09:50"],
      ];
      for (const [index, from, to] of shifted) {
        await prismock.flowkoBookingStep.updateMany({
          where: { bookingId: f.ana.bookingId, index },
          data: { startTime: at(from), endTime: at(to) },
        });
      }
    });

    expect((await move(f.users.olga, f.ana.bookingId, at("09:15"))).status).toBe("moved");
    expect((await actionsOf(f.ana.bookingId))[1].details).toEqual({
      fromStart: at("08:00").toISOString(),
      toStart: at("09:15").toISOString(),
    });
    expect(await bookingOf(f.ana.bookingId)).toMatchObject({ startTime: at("09:15"), endTime: at("11:05") });
    expect(await stepTimes(f.ana.bookingId)).toEqual([
      [0, "busy", at("09:15"), at("09:45"), f.services.colouring, "Barvanje"],
      [1, "processing", at("09:45"), at("10:35"), f.services.colouring, "Barvanje"],
      [2, "busy", at("10:35"), at("11:05"), f.services.colouring, "Barvanje"],
    ]);
  });

  it("a cancel committed while the move waited for the lock → booking_not_active, nothing written", async () => {
    lockWorker.mockImplementationOnce(async () => {
      await prismock.booking.update({
        where: { id: f.ana.bookingId },
        data: { status: BookingStatus.CANCELLED },
      });
    });
    await expectCode(move(f.users.olga, f.ana.bookingId, at("09:15")), "booking_not_active");
    expect((await bookingOf(f.ana.bookingId))?.startTime).toEqual(at("09:00"));
    expect(await actionsOf(f.ana.bookingId)).toHaveLength(1);
  });

  it("Dan's booking (LOCKED worker) → worker_locked", async () => {
    await expectCode(move(f.users.olga, f.dan.bookingId, at("09:15")), "worker_locked");
    expect(lockWorker).not.toHaveBeenCalled();
  });

  it("a CANCELLED booking → booking_not_active", async () => {
    await cancel(f.users.olga, f.ana.bookingId);
    await expectCode(move(f.users.olga, f.ana.bookingId, at("09:15")), "booking_not_active");
  });

  it("rights: Ana moves Bor's, Zala and 999999 → forbidden; Olga's plain booking → not_business_booking", async () => {
    await expectCode(move(f.users.ana, f.bor.bookingId, at("13:15")), "forbidden");
    await expectCode(move(f.users.zala, f.ana.bookingId, at("09:15")), "forbidden");
    await expectCode(move(f.users.olga, 999_999, at("09:15")), "forbidden");
    await expectCode(move(f.users.olga, f.olgaPlain, at("12:15")), "not_business_booking");
    expect(lockWorker).not.toHaveBeenCalled();
  });

  it("Ana moves her own booking; actor and user are Ana", async () => {
    await move(f.users.ana, f.ana.bookingId, at("09:15"));
    expect((await actionsOf(f.ana.bookingId))[1]).toMatchObject({
      actorMemberId: f.members.ana,
      userId: f.users.ana,
    });
  });

  it("crossing local midnight or an invalid start → bad_booking", async () => {
    await expectCode(
      move(f.users.olga, f.ana.bookingId, new Date("2026-11-16T22:00:00Z"), { confirmOverride: true }),
      "bad_booking"
    );
    await expectCode(move(f.users.olga, f.ana.bookingId, new Date("nope")), "bad_booking");
  });

  it("P2002 on the idempotency key → duplicate_time; no mail", async () => {
    vi.spyOn(prismock.booking, "updateMany").mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError("Unique constraint failed", {
        code: "P2002",
        clientVersion: "test",
        meta: { target: ["idempotencyKey"] },
      })
    );
    await expectCode(move(f.users.olga, f.ana.bookingId, at("09:15")), "duplicate_time");
    expect(mail.moved).not.toHaveBeenCalled();
  });

  // Flowko U29b (D1 e): a service removed between the step copy's read and its re-insert. (Prismock has no
  // rollback, so each case gets its own fixture.)
  const stepFkError = (field: string) =>
    new Prisma.PrismaClientKnownRequestError("Foreign key constraint violated", {
      code: "P2003",
      clientVersion: "test",
      meta: { modelName: "FlowkoBookingStep", field_name: field },
    });

  it("P2003 on the step copy's serviceId foreign key → service_not_assigned; no mail", async () => {
    vi.spyOn(prismock.flowkoBookingStep, "createMany").mockRejectedValueOnce(
      stepFkError("FlowkoBookingStep_serviceId_fkey (index)")
    );
    await expectCode(move(f.users.olga, f.ana.bookingId, at("09:15")), "service_not_assigned");
    expect(mail.moved).not.toHaveBeenCalled();
  });

  it("any other P2003 on the step copy is rethrown", async () => {
    const other = stepFkError("FlowkoBookingStep_bookingId_fkey (index)");
    vi.spyOn(prismock.flowkoBookingStep, "createMany").mockRejectedValueOnce(other);
    await expect(move(f.users.olga, f.ana.bookingId, at("09:15"))).rejects.toBe(other);
  });
});

describe("mails after commit never undo the write (the writer's one helper)", () => {
  const writerLogLines = () =>
    logError.mock.calls.filter((call) => call[0] === "business booking mail not sent");

  it("create: a throwing sender → created, logged once with kind, id and error class", async () => {
    mail.created.mockRejectedValueOnce(new TypeError("boom"));
    const result = await createBusinessBooking(
      db,
      f.users.olga,
      bookingInput({ workerMemberId: f.members.ana, serviceIds: [f.services.mens], start: at("12:00") }),
      NOW,
      { lockWorker, googleBusy }
    );
    expect(result.status).toBe("created");
    if (result.status !== "created") return;
    expect(writerLogLines()).toEqual([
      [
        "business booking mail not sent",
        { kind: "created", bookingId: result.bookingId, errorClass: "TypeError" },
      ],
    ]);
  });

  it("cancel: a throwing sender → cancelled, logged once", async () => {
    mail.cancelled.mockRejectedValueOnce(new Error("boom"));
    expect(await cancel(f.users.olga, f.ana.bookingId)).toEqual({ status: "cancelled" });
    expect(writerLogLines()).toEqual([
      [
        "business booking mail not sent",
        { kind: "cancelled", bookingId: f.ana.bookingId, errorClass: "Error" },
      ],
    ]);
  });

  it("move: a throwing sender → moved, logged once", async () => {
    mail.moved.mockRejectedValueOnce(new Error("boom"));
    expect((await move(f.users.olga, f.ana.bookingId, at("09:15"))).status).toBe("moved");
    expect(writerLogLines()).toEqual([
      ["business booking mail not sent", { kind: "moved", bookingId: f.ana.bookingId, errorClass: "Error" }],
    ]);
  });

  it("sendMails false sends nothing (cancel, customer cancel and move)", async () => {
    await cancelBusinessBooking(db, f.users.olga, { bookingId: f.bor.bookingId }, NOW, { sendMails: false });
    await cancelBusinessBookingAsCustomer(db, { uid: f.dan.uid, sessionUserId: null }, NOW, {
      sendMails: false,
    });
    await move(f.users.olga, f.ana.bookingId, at("09:15"), {}, { sendMails: false });
    expect(mail.cancelled).not.toHaveBeenCalled();
    expect(mail.moved).not.toHaveBeenCalled();
    expect(mail.notice).not.toHaveBeenCalled(); // Flowko U29e: E7
  });
});

// Flowko U29e: E7, R13 — one business notice per customer cancel, after Cal's cancelled mails, only through
// sendMailAfterCommit("cancel_notice") (its dynamic import and try/catch): never on the staff path, the desk
// cancel, a hand-over cancel or with mails off, and never a failed customer cancel.
describe("the business notice on a customer cancel (Flowko U29e, E7)", () => {
  const noticeLogLines = () =>
    logError.mock.calls.filter(
      (call) =>
        call[0] === "business booking mail not sent" &&
        (call[1] as { kind?: string } | undefined)?.kind === "cancel_notice"
    );

  it("no session: the notice once, after Cal's cancelled mails; the action carries details.by customer", async () => {
    expect(await cancelByUid(f.ana.uid, null)).toEqual({ status: "cancelled" });
    expect(mail.cancelled).toHaveBeenCalledTimes(1);
    expect(mail.notice).toHaveBeenCalledTimes(1);
    expect(mail.notice).toHaveBeenCalledWith(f.ana.bookingId);
    expect(mail.cancelled.mock.invocationCallOrder[0]).toBeLessThan(mail.notice.mock.invocationCallOrder[0]);
    expect((await actionsOf(f.ana.bookingId))[1].details).toEqual({ by: "customer" });
  });

  it("another business's owner signed in is a customer: the notice once", async () => {
    await cancelByUid(f.ana.uid, f.users.zala);
    expect(mail.notice).toHaveBeenCalledTimes(1);
    expect(mail.notice).toHaveBeenCalledWith(f.ana.bookingId);
  });

  it("the staff path through the link (Ana's own booking, the owner on Bor's): Cal's mails, no notice", async () => {
    await cancelByUid(f.ana.uid, f.users.ana);
    await cancelByUid(f.bor.uid, f.users.olga);
    expect(mail.cancelled).toHaveBeenCalledTimes(2);
    expect(mail.notice).not.toHaveBeenCalled();
  });

  it("a desk cancel and a hand-over cancel send no notice", async () => {
    await cancel(f.users.olga, f.bor.bookingId);
    await cancelBusinessBooking(
      db,
      f.users.olga,
      { bookingId: f.ana.bookingId, handoverToMemberId: f.members.bor },
      NOW
    );
    expect(mail.cancelled).toHaveBeenCalledTimes(2);
    expect(mail.notice).not.toHaveBeenCalled();
  });

  it("sendMails false: no notice and no Cal mail on the customer path", async () => {
    await cancelBusinessBookingAsCustomer(db, { uid: f.ana.uid, sessionUserId: null }, NOW, {
      sendMails: false,
    });
    expect(mail.cancelled).not.toHaveBeenCalled();
    expect(mail.notice).not.toHaveBeenCalled();
  });

  it("a refused customer cancel (started booking) sends no notice", async () => {
    await expectCode(cancelByUid(f.ana.uid, null, at("09:00")), "booking_not_active");
    expect(mail.notice).not.toHaveBeenCalled();
  });

  it("a throwing notice: the cancel still answers cancelled, Cal's mail went out, one log line without data", async () => {
    mail.notice.mockRejectedValueOnce(new TypeError("boom for ana@example.com"));
    expect(await cancelByUid(f.ana.uid, null)).toEqual({ status: "cancelled" });
    expect((await bookingOf(f.ana.bookingId))?.status).toBe(BookingStatus.CANCELLED);
    expect(mail.cancelled).toHaveBeenCalledTimes(1);
    expect(noticeLogLines()).toEqual([
      [
        "business booking mail not sent",
        { kind: "cancel_notice", bookingId: f.ana.bookingId, errorClass: "TypeError" },
      ],
    ]);
  });

  it("the mail module fails to load: the cancel still answers cancelled; each send logged once", async () => {
    mailModule.loadFails = true;
    expect(await cancelByUid(f.ana.uid, null)).toEqual({ status: "cancelled" });
    expect((await bookingOf(f.ana.bookingId))?.status).toBe(BookingStatus.CANCELLED);
    const lines = logError.mock.calls.filter((call) => call[0] === "business booking mail not sent");
    expect(lines).toEqual([
      [
        "business booking mail not sent",
        { kind: "cancelled", bookingId: f.ana.bookingId, errorClass: "Error" },
      ],
      [
        "business booking mail not sent",
        { kind: "cancel_notice", bookingId: f.ana.bookingId, errorClass: "Error" },
      ],
    ]);
  });
});

// Flowko U28: no move into the past or of an ended booking (R6), the Google-unavailable flag (R7) and the
// WORKER actor rule (R9) on move and cancel.
/** Mon 16 Nov 08:07 in Ljubljana: the 08:00 slot is the current one; Ana's Barvanje runs 09:00–10:40. */
const DESK_NOW = new Date("2026-11-16T07:07:00Z");

describe("moveBusinessBooking: the past (R6, U28)", () => {
  it("to 07:45 when it is 08:07 → in_past, even with confirmOverride; nothing written, no lock", async () => {
    await expectCode(move(f.users.olga, f.ana.bookingId, at("07:45"), { now: DESK_NOW }), "in_past");
    await expectCode(
      move(f.users.olga, f.ana.bookingId, at("07:45"), { now: DESK_NOW, confirmOverride: true }),
      "in_past"
    );
    expect((await bookingOf(f.ana.bookingId))?.startTime).toEqual(at("09:00"));
    expect(await actionsOf(f.ana.bookingId)).toHaveLength(1);
    expect(lockWorker).not.toHaveBeenCalled();
    expect(googleBusy).not.toHaveBeenCalled();
  });

  it("to 08:00, the current slot → moved", async () => {
    expect((await move(f.users.olga, f.ana.bookingId, at("08:00"), { now: DESK_NOW })).status).toBe("moved");
    expect((await bookingOf(f.ana.bookingId))?.startTime).toEqual(at("08:00"));
  });

  it("a booking that has ended → booking_not_active, even to a future time", async () => {
    await expectCode(
      move(f.users.olga, f.ana.bookingId, at("12:00"), { now: at("10:40"), confirmOverride: true }),
      "booking_not_active"
    );
    expect((await bookingOf(f.ana.bookingId))?.startTime).toEqual(at("09:00"));
    expect(lockWorker).not.toHaveBeenCalled();
  });

  it("a booking that ended while the move waited for the lock → booking_not_active, nothing written", async () => {
    // Another desk moved it to 06:00–07:40 (already over at 08:07) while this move waited.
    lockWorker.mockImplementationOnce(async () => {
      await prismock.booking.update({
        where: { id: f.ana.bookingId },
        data: { startTime: at("06:00"), endTime: at("07:40") },
      });
    });
    await expectCode(
      move(f.users.olga, f.ana.bookingId, at("12:00"), { now: DESK_NOW }),
      "booking_not_active"
    );
    expect(await actionsOf(f.ana.bookingId)).toHaveLength(1);
  });
});

describe("moveBusinessBooking: Google unavailable (R7, U28)", () => {
  it("a failing Google → needs_confirm with googleUnavailable true; the override moves it", async () => {
    googleBusy.mockImplementation(async (_userId, day) => ({ busy: [day], unavailable: true }));
    const refused = await move(f.users.olga, f.ana.bookingId, at("09:15"));
    expect(refused).toMatchObject({ status: "needs_confirm", googleUnavailable: true });
    if (refused.status !== "needs_confirm") return;
    expect(refused.problems.map((p) => p.kind)).toContain("overlaps_external");
    expect((await bookingOf(f.ana.bookingId))?.startTime).toEqual(at("09:00"));

    const moved = await move(f.users.olga, f.ana.bookingId, at("09:15"), { confirmOverride: true });
    expect(moved).toEqual({ status: "moved", bookingId: f.ana.bookingId, uid: f.ana.uid });
  });

  it("without Google trouble a problem answers googleUnavailable false", async () => {
    // 14:30: the last busy step runs past Ana's shift (07–15).
    const refused = await move(f.users.olga, f.ana.bookingId, at("14:30"));
    expect(refused).toMatchObject({ status: "needs_confirm", googleUnavailable: false });
  });
});

describe("move and cancel: a WORKER may not label an action with another member (R9, U28)", () => {
  it("Ana moves her own with actorMemberId = Olga → forbidden, nothing written", async () => {
    await expectCode(
      move(f.users.ana, f.ana.bookingId, at("09:15"), { actorMemberId: f.members.olga }),
      "forbidden"
    );
    expect((await bookingOf(f.ana.bookingId))?.startTime).toEqual(at("09:00"));
    expect(await actionsOf(f.ana.bookingId)).toHaveLength(1);
    expect(lockWorker).not.toHaveBeenCalled();
  });

  it("Ana cancels her own with actorMemberId = Olga → forbidden, the booking stays ACCEPTED", async () => {
    await expectCode(
      cancelBusinessBooking(
        db,
        f.users.ana,
        { bookingId: f.ana.bookingId, actorMemberId: f.members.olga },
        NOW
      ),
      "forbidden"
    );
    expect((await bookingOf(f.ana.bookingId))?.status).toBe(BookingStatus.ACCEPTED);
    expect(await actionsOf(f.ana.bookingId)).toHaveLength(1);
  });

  it("Ana with her own id → ok (move, then cancel)", async () => {
    await move(f.users.ana, f.ana.bookingId, at("09:15"), { actorMemberId: f.members.ana });
    await cancelBusinessBooking(
      db,
      f.users.ana,
      { bookingId: f.ana.bookingId, actorMemberId: f.members.ana },
      NOW
    );
    const actions = await actionsOf(f.ana.bookingId);
    expect(actions.map((a) => [a.action, a.actorMemberId])).toEqual([
      ["CREATED", f.members.olga],
      ["RESCHEDULED", f.members.ana],
      ["CANCELLED", f.members.ana],
    ]);
  });

  it("Olga and Rok naming Cene → ok (U27 W6 unchanged)", async () => {
    await move(f.users.olga, f.ana.bookingId, at("09:15"), { actorMemberId: f.members.cene });
    await cancelBusinessBooking(
      db,
      f.users.rok,
      { bookingId: f.bor.bookingId, actorMemberId: f.members.cene },
      NOW
    );
    expect((await actionsOf(f.ana.bookingId))[1]).toMatchObject({ actorMemberId: f.members.cene });
    expect((await actionsOf(f.bor.bookingId))[1]).toMatchObject({
      actorMemberId: f.members.cene,
      actorName: "Cene",
      userId: f.users.rok,
    });
  });
});

// Flowko U29a: S7, with the shared device switch off an OWNER/STAFF session always acts as itself.
describe("sharedDevice off (U29a S7)", () => {
  beforeEach(async () => {
    await prismock.flowkoBusiness.update({ where: { id: f.a }, data: { sharedDevice: false } });
  });

  const sharedDeviceReads = (spy: { mock: { calls: unknown[][] } }) =>
    spy.mock.calls.filter((call) => {
      const select = (call[0] as { select?: Record<string, unknown> } | undefined)?.select;
      return select?.sharedDevice === true;
    }).length;

  it("Olga (OWNER) moves naming Cene (ACTIVE), Dan (LOCKED), Zala (foreign) or an unknown id → Olga, no error", async () => {
    const cases: [number, string][] = [
      [f.members.cene, "09:15"],
      [f.members.dan, "09:30"],
      [f.members.zala, "09:45"],
      [999_999, "10:00"],
    ];
    for (const [actorMemberId, time] of cases) {
      expect(await move(f.users.olga, f.ana.bookingId, at(time), { actorMemberId })).toMatchObject({
        status: "moved",
      });
    }
    expect((await bookingOf(f.ana.bookingId))?.startTime).toEqual(at("10:00"));
    const actions = await actionsOf(f.ana.bookingId);
    expect(actions.map((a) => [a.action, a.actorMemberId, a.actorName, a.userId])).toEqual([
      ["CREATED", f.members.olga, "Olga", f.users.olga],
      ["RESCHEDULED", f.members.olga, "Olga", f.users.olga],
      ["RESCHEDULED", f.members.olga, "Olga", f.users.olga],
      ["RESCHEDULED", f.members.olga, "Olga", f.users.olga],
      ["RESCHEDULED", f.members.olga, "Olga", f.users.olga],
    ]);
  });

  it("cancel: Rok (STAFF) naming Dan (LOCKED) → Rok; Olga naming Zala (foreign) → Olga", async () => {
    await cancelBusinessBooking(
      db,
      f.users.rok,
      { bookingId: f.bor.bookingId, actorMemberId: f.members.dan },
      NOW
    );
    expect((await actionsOf(f.bor.bookingId))[1]).toMatchObject({
      action: "CANCELLED",
      actorMemberId: f.members.rok,
      actorName: "Rok",
      userId: f.users.rok,
    });
    await cancelBusinessBooking(
      db,
      f.users.olga,
      { bookingId: f.ana.bookingId, actorMemberId: f.members.zala },
      NOW
    );
    expect((await actionsOf(f.ana.bookingId))[1]).toMatchObject({
      action: "CANCELLED",
      actorMemberId: f.members.olga,
      actorName: "Olga",
    });
    expect((await bookingOf(f.bor.bookingId))?.status).toBe(BookingStatus.CANCELLED);
    expect((await bookingOf(f.ana.bookingId))?.status).toBe(BookingStatus.CANCELLED);
  });

  it("Ana (WORKER) naming Olga → forbidden on move and cancel, nothing written", async () => {
    await expectCode(
      move(f.users.ana, f.ana.bookingId, at("09:15"), { actorMemberId: f.members.olga }),
      "forbidden"
    );
    await expectCode(
      cancelBusinessBooking(
        db,
        f.users.ana,
        { bookingId: f.ana.bookingId, actorMemberId: f.members.olga },
        NOW
      ),
      "forbidden"
    );
    expect(await bookingOf(f.ana.bookingId)).toMatchObject({
      status: BookingStatus.ACCEPTED,
      startTime: at("09:00"),
    });
    expect(await actionsOf(f.ana.bookingId)).toHaveLength(1);
    expect(lockWorker).not.toHaveBeenCalled();
  });

  it("no read of the switch when actorMemberId is absent or the own member", async () => {
    const findUnique = vi.spyOn(prismock.flowkoBusiness, "findUnique");
    const findFirst = vi.spyOn(prismock.flowkoBusiness, "findFirst");
    await move(f.users.olga, f.ana.bookingId, at("09:15"));
    await move(f.users.olga, f.ana.bookingId, at("09:30"), { actorMemberId: f.members.olga });
    await cancelBusinessBooking(
      db,
      f.users.rok,
      { bookingId: f.bor.bookingId, actorMemberId: f.members.rok },
      NOW
    );
    await cancel(f.users.olga, f.dan.bookingId);
    expect(sharedDeviceReads(findUnique) + sharedDeviceReads(findFirst)).toBe(0);
    await move(f.users.olga, f.ana.bookingId, at("09:45"), { actorMemberId: f.members.cene });
    expect(sharedDeviceReads(findUnique) + sharedDeviceReads(findFirst)).toBe(1);
  });
});

// Flowko U30: cancel, customer cancel and move bring the worker's Google calendar in line after the commit and the
// mails; a move's fit does not count the booking's own step events as external busy time (R6).
describe("Google step events after commit (U30)", () => {
  const stateOf = async (bookingId: number) => {
    const booking = await bookingOf(bookingId);
    return { status: booking?.status, startTime: booking?.startTime };
  };

  it("staff cancel: syncGoogle once with the id, after the commit and the mail", async () => {
    mail.cancelled.mockResolvedValue(undefined);
    const seen: unknown[] = [];
    const syncGoogle = vi.fn(async (id: number) => void seen.push(await stateOf(id)));
    await cancelBusinessBooking(db, f.users.olga, { bookingId: f.ana.bookingId }, NOW, { syncGoogle });
    expect(syncGoogle).toHaveBeenCalledTimes(1);
    expect(syncGoogle).toHaveBeenCalledWith(f.ana.bookingId);
    expect(seen).toEqual([{ status: BookingStatus.CANCELLED, startTime: at("09:00") }]);
    expect(mail.cancelled.mock.invocationCallOrder[0]).toBeLessThan(syncGoogle.mock.invocationCallOrder[0]);
  });

  it("customer cancel: syncGoogle once, after Cal's mails and the notice; sendMails false still syncs", async () => {
    mail.cancelled.mockResolvedValue(undefined);
    mail.notice.mockResolvedValue(undefined);
    const syncGoogle = vi.fn(async () => undefined);
    await cancelBusinessBookingAsCustomer(db, { uid: f.ana.uid, sessionUserId: null }, NOW, { syncGoogle });
    expect(syncGoogle).toHaveBeenCalledTimes(1);
    expect(syncGoogle).toHaveBeenCalledWith(f.ana.bookingId);
    const after = syncGoogle.mock.invocationCallOrder[0];
    expect(mail.cancelled.mock.invocationCallOrder[0]).toBeLessThan(after);
    expect(mail.notice.mock.invocationCallOrder[0]).toBeLessThan(after);

    const quiet = vi.fn(async () => undefined);
    await cancelBusinessBookingAsCustomer(db, { uid: f.bor.uid, sessionUserId: null }, NOW, {
      sendMails: false,
      syncGoogle: quiet,
    });
    expect(quiet).toHaveBeenCalledTimes(1);
    expect(quiet).toHaveBeenCalledWith(f.bor.bookingId);
  });

  it("a signed-in staff member on the customer link syncs once (the staff path)", async () => {
    const syncGoogle = vi.fn(async () => undefined);
    await cancelBusinessBookingAsCustomer(db, { uid: f.ana.uid, sessionUserId: f.users.olga }, NOW, {
      sendMails: false,
      syncGoogle,
    });
    expect(syncGoogle).toHaveBeenCalledTimes(1);
  });

  it("move: syncGoogle once with the id, after the commit and the mail; sendMails false still syncs", async () => {
    mail.moved.mockResolvedValue(undefined);
    const seen: unknown[] = [];
    const syncGoogle = vi.fn(async (id: number) => void seen.push(await stateOf(id)));
    expect((await move(f.users.olga, f.ana.bookingId, at("09:15"), {}, { syncGoogle })).status).toBe("moved");
    expect(syncGoogle).toHaveBeenCalledTimes(1);
    expect(syncGoogle).toHaveBeenCalledWith(f.ana.bookingId);
    expect(seen).toEqual([{ status: BookingStatus.ACCEPTED, startTime: at("09:15") }]);
    expect(mail.moved.mock.invocationCallOrder[0]).toBeLessThan(syncGoogle.mock.invocationCallOrder[0]);

    const quiet = vi.fn(async () => undefined);
    await move(f.users.olga, f.ana.bookingId, at("09:30"), {}, { sendMails: false, syncGoogle: quiet });
    expect(quiet).toHaveBeenCalledTimes(1);
  });

  it("not called on needs_confirm, on a thrown error or when nothing could be cancelled", async () => {
    const syncGoogle = vi.fn(async () => undefined);
    // 14:30: the last busy step runs past Ana's shift.
    expect((await move(f.users.olga, f.ana.bookingId, at("14:30"), {}, { syncGoogle })).status).toBe(
      "needs_confirm"
    );
    await expectCode(
      move(f.users.rok, f.ana.bookingId, at("07:45"), { now: DESK_NOW }, { syncGoogle }),
      "in_past"
    );
    await expectCode(move(f.users.zala, f.ana.bookingId, at("09:15"), {}, { syncGoogle }), "forbidden");
    await expectCode(
      cancelBusinessBooking(db, f.users.zala, { bookingId: f.ana.bookingId }, NOW, { syncGoogle }),
      "forbidden"
    );
    await cancelBusinessBooking(db, f.users.olga, { bookingId: f.bor.bookingId }, NOW, {
      sendMails: false,
      syncGoogle: vi.fn(async () => undefined),
    });
    await expectCode(
      cancelBusinessBooking(db, f.users.olga, { bookingId: f.bor.bookingId }, NOW, { syncGoogle }),
      "booking_not_active"
    );
    await expectCode(
      cancelBusinessBookingAsCustomer(db, { uid: f.bor.uid, sessionUserId: null }, NOW, { syncGoogle }),
      "booking_not_active"
    );
    expect(syncGoogle).not.toHaveBeenCalled();
  });

  it("a rejecting syncGoogle never undoes a cancel, a customer cancel or a move; logged by class only", async () => {
    const failing = vi.fn(async () => {
      throw new TypeError("marija@example.com is not allowed");
    });
    expect((await move(f.users.olga, f.ana.bookingId, at("09:15"), {}, { syncGoogle: failing })).status).toBe(
      "moved"
    );
    expect(
      await cancelBusinessBooking(db, f.users.olga, { bookingId: f.bor.bookingId }, NOW, {
        syncGoogle: failing,
      })
    ).toEqual({ status: "cancelled" });
    expect(
      await cancelBusinessBookingAsCustomer(db, { uid: f.ana.uid, sessionUserId: null }, NOW, {
        syncGoogle: failing,
      })
    ).toEqual({ status: "cancelled" });
    expect(failing).toHaveBeenCalledTimes(3);
    expect((await bookingOf(f.ana.bookingId))?.status).toBe(BookingStatus.CANCELLED);
    const lines = logError.mock.calls.filter((call) => call[0] === "google step events not synced");
    expect(lines).toEqual([
      ["google step events not synced", { bookingId: f.ana.bookingId, errorClass: "TypeError" }],
      ["google step events not synced", { bookingId: f.bor.bookingId, errorClass: "TypeError" }],
      ["google step events not synced", { bookingId: f.ana.bookingId, errorClass: "TypeError" }],
    ]);
  });
});

describe("moveBusinessBooking: the booking's own step events are not external busy time (R6, U30)", () => {
  // Ana's Barvanje 09:00–10:40 has busy steps 09:00–09:30 and 10:10–10:40.
  const own = [
    { start: at("09:00").getTime(), end: at("09:30").getTime() },
    { start: at("10:10").getTime(), end: at("10:40").getTime() },
  ];

  it("Google busy that is exactly the booking's own busy steps → moved to 09:15 without a warning", async () => {
    googleBusy.mockImplementation(async () => ({ busy: own, unavailable: false }));
    expect(await move(f.users.olga, f.ana.bookingId, at("09:15"))).toEqual({
      status: "moved",
      bookingId: f.ana.bookingId,
      uid: f.ana.uid,
    });
    expect((await bookingOf(f.ana.bookingId))?.startTime).toEqual(at("09:15"));
  });

  it("control: Google busy that is not the booking's own still warns", async () => {
    googleBusy.mockImplementation(async () => ({
      busy: [{ start: at("13:00").getTime(), end: at("13:30").getTime() }],
      unavailable: false,
    }));
    const refused = await move(f.users.olga, f.ana.bookingId, at("13:00"));
    expect(refused.status).toBe("needs_confirm");
    if (refused.status !== "needs_confirm") return;
    expect(refused.problems.map((p) => p.kind)).toContain("overlaps_external");
    expect((await bookingOf(f.ana.bookingId))?.startTime).toEqual(at("09:00"));
  });

  it("a private event next to the own step (merged by Google into one block) still warns for its own part", async () => {
    // 09:00–09:45 = the own step 09:00–09:30 plus a private event 09:30–09:45.
    googleBusy.mockImplementation(async () => ({
      busy: [{ start: at("09:00").getTime(), end: at("09:45").getTime() }],
      unavailable: false,
    }));
    const refused = await move(f.users.olga, f.ana.bookingId, at("09:15"));
    expect(refused.status).toBe("needs_confirm");
  });

  it("a failed Google read keeps its whole-day block: the move still needs the override", async () => {
    googleBusy.mockImplementation(async (_userId, day) => ({ busy: [day], unavailable: true }));
    const refused = await move(f.users.olga, f.ana.bookingId, at("09:15"));
    expect(refused).toMatchObject({ status: "needs_confirm", googleUnavailable: true });
  });
});

// Flowko U32a: the move panel offers exactly the starts the save takes without a warning (its current one aside).
describe("moveBusinessBooking and the move panel's free starts (U32a)", () => {
  it("agree on every quarter hour of the day", async () => {
    const panel = await getFreeStarts(
      db,
      f.users.olga,
      { date: DATE, movingBookingId: f.ana.bookingId },
      NOW,
      { googleBusy: async () => ({ busy: [], unavailable: false }) }
    );
    const saved: string[] = [];
    for (let minutes = 6 * 60; minutes < 21 * 60; minutes += 15) {
      const time = `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
      const result = await move(f.users.olga, f.ana.bookingId, at(time));
      if (result.status !== "moved") continue;
      saved.push(at(time).toISOString());
      await move(f.users.olga, f.ana.bookingId, at("09:00"), { confirmOverride: true });
    }
    expect(saved).toContain(at("09:15").toISOString());
    expect(panel.workers[0].starts).toEqual(saved.filter((start) => start !== at("09:00").toISOString()));
  });
});
