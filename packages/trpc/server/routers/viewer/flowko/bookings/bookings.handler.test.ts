// Flowko U27: bookings API handlers + schemas. The services are mocked (they have their own tests); this file pins
// what the API layer adds: the actor id, a Date for `start`, the error mapping, needs_confirm as data, the rate
// limit and the exact input shape.
import { TRPCError } from "@trpc/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  getFreeStarts: vi.fn(),
  createBusinessBooking: vi.fn(),
  cancelBusinessBooking: vi.fn(),
  moveBusinessBooking: vi.fn(),
  getDeskDay: vi.fn(),
  getDeskWeek: vi.fn(),
  findCustomers: vi.fn(),
  findCustomerVisits: vi.fn(),
  findPastVisits: vi.fn(),
  setBusinessNoShow: vi.fn(),
  correctBusinessCustomer: vi.fn(),
  checkRateLimitAndThrowError: vi.fn(),
  prisma: { marker: "prisma" },
}));

vi.mock("@calcom/prisma", () => ({ prisma: m.prisma, default: m.prisma }));
vi.mock("@calcom/lib/checkRateLimitAndThrowError", () => ({
  checkRateLimitAndThrowError: m.checkRateLimitAndThrowError,
}));
vi.mock("@calcom/features/flowkoBusiness/bookingDay", () => ({ getFreeStarts: m.getFreeStarts }));
vi.mock("@calcom/features/flowkoBusiness/bookingWriter", () => ({
  createBusinessBooking: m.createBusinessBooking,
}));
vi.mock("@calcom/features/flowkoBusiness/bookingChange", () => ({
  cancelBusinessBooking: m.cancelBusinessBooking,
  moveBusinessBooking: m.moveBusinessBooking,
}));
vi.mock("@calcom/features/flowkoBusiness/desk", () => ({
  getDeskDay: m.getDeskDay,
  getDeskWeek: m.getDeskWeek,
  findCustomers: m.findCustomers,
}));
vi.mock("@calcom/features/flowkoBusiness/customerVisits", () => ({
  findCustomerVisits: m.findCustomerVisits,
  findPastVisits: m.findPastVisits,
}));
vi.mock("@calcom/features/flowkoBusiness/bookingNoShow", () => ({
  setBusinessNoShow: m.setBusinessNoShow,
}));
vi.mock("@calcom/features/flowkoBusiness/bookingCorrect", () => ({
  correctBusinessCustomer: m.correctBusinessCustomer,
}));

import { FlowkoBusinessError } from "@calcom/features/flowkoBusiness/errors";

import { flowkoRouter } from "../_router";
import * as handlers from "./bookings.handler";
import * as schemas from "./bookings.schema";

const ctx = { user: { id: 7 } } as never;
const START = "2026-11-16T08:00:00Z";
const customer = { name: "Ana Novak", email: "ana@example.si", phone: null };
// Flowko U35: where a list of past visits goes on.
const AFTER = { start: START, bookingId: 8, endedBy: "2026-11-16T09:00:00.000Z" };

type Case = {
  name: string;
  service: ReturnType<typeof vi.fn>;
  run: () => Promise<unknown>;
  args: unknown[];
  // Flowko U28: the desk reads have their own bucket
  limiterId?: string;
};

const cases: Case[] = [
  {
    name: "freeStarts",
    service: m.getFreeStarts,
    run: () => handlers.freeStartsHandler({ ctx, input: { date: "2026-11-16", serviceIds: [1, 2] } }),
    args: [m.prisma, 7, { date: "2026-11-16", serviceIds: [1, 2] }, expect.any(Date)],
  },
  {
    name: "create",
    service: m.createBusinessBooking,
    run: () =>
      handlers.createHandler({
        ctx,
        input: {
          workerMemberId: 3,
          serviceIds: [1],
          start: START,
          customer,
          confirmOverride: false,
          actorMemberId: 4,
        },
      }),
    args: [
      m.prisma,
      7,
      {
        workerMemberId: 3,
        serviceIds: [1],
        start: new Date(START),
        customer,
        confirmOverride: false,
        actorMemberId: 4,
      },
      expect.any(Date),
    ],
  },
  {
    name: "cancel",
    service: m.cancelBusinessBooking,
    run: () => handlers.cancelHandler({ ctx, input: { bookingId: 9, reason: "sick", actorMemberId: null } }),
    args: [m.prisma, 7, { bookingId: 9, reason: "sick", actorMemberId: null }, expect.any(Date)],
  },
  {
    name: "move",
    service: m.moveBusinessBooking,
    run: () =>
      handlers.moveHandler({
        ctx,
        input: { bookingId: 9, start: START, confirmOverride: true, actorMemberId: undefined },
      }),
    args: [m.prisma, 7, { bookingId: 9, start: new Date(START), confirmOverride: true }, expect.any(Date)],
  },
  // Flowko U28
  {
    name: "day",
    service: m.getDeskDay,
    run: () => handlers.dayHandler({ ctx, input: { date: "2026-11-16" } }),
    args: [m.prisma, 7, { date: "2026-11-16" }, expect.any(Date)],
    limiterId: "flowkoDesk:7",
  },
  {
    name: "week",
    service: m.getDeskWeek,
    run: () => handlers.weekHandler({ ctx, input: { weekStart: "2026-11-16", memberId: 3 } }),
    args: [m.prisma, 7, { weekStart: "2026-11-16", memberId: 3 }, expect.any(Date)],
    limiterId: "flowkoDesk:7",
  },
  {
    name: "customers",
    service: m.findCustomers,
    run: () => handlers.customersHandler({ ctx, input: { query: "ana" } }),
    args: [m.prisma, 7, { query: "ana" }],
    limiterId: "flowkoDesk:7",
  },
  {
    name: "noShow",
    service: m.setBusinessNoShow,
    run: () => handlers.noShowHandler({ ctx, input: { bookingId: 9, noShow: true, actorMemberId: 4 } }),
    args: [m.prisma, 7, { bookingId: 9, noShow: true, actorMemberId: 4 }, expect.any(Date)],
  },
  // Flowko U32d
  {
    name: "correct",
    service: m.correctBusinessCustomer,
    run: () => handlers.correctHandler({ ctx, input: { bookingId: 9, customer, actorMemberId: 4 } }),
    args: [m.prisma, 7, { bookingId: 9, customer, actorMemberId: 4 }],
  },
  // Flowko U35
  {
    name: "customerVisits",
    service: m.findCustomerVisits,
    run: () => handlers.customerVisitsHandler({ ctx, input: { query: "ana" } }),
    args: [m.prisma, 7, { query: "ana" }, expect.any(Date)],
    limiterId: "flowkoDesk:7",
  },
  {
    name: "pastVisits",
    service: m.findPastVisits,
    run: () => handlers.pastVisitsHandler({ ctx, input: { bookingId: 9, after: AFTER } }),
    args: [m.prisma, 7, { bookingId: 9, after: AFTER }, expect.any(Date)],
    limiterId: "flowkoDesk:7",
  },
];

describe("viewer.flowko.bookings handlers (Flowko U27)", () => {
  beforeEach(() => {
    for (const c of cases) c.service.mockReset();
    m.checkRateLimitAndThrowError.mockReset();
    m.checkRateLimitAndThrowError.mockResolvedValue({ success: true });
  });

  it.each(cases)("$name calls its service with the session user id and a Date for now", async (c) => {
    c.service.mockResolvedValue("result");
    await expect(c.run()).resolves.toBe("result");
    expect(c.service).toHaveBeenCalledTimes(1);
    expect(c.service.mock.calls[0]).toEqual(c.args);
  });

  it("freeStarts takes the services or the booking being moved, never both (Flowko U32a)", async () => {
    m.getFreeStarts.mockResolvedValueOnce({ workers: [] });
    const input = { date: "2026-11-16", movingBookingId: 9 };
    await handlers.freeStartsHandler({ ctx, input });
    expect(m.getFreeStarts).toHaveBeenCalledWith(m.prisma, 7, input, expect.any(Date));
    const ok = (value: object) => schemas.ZFreeStartsInput.safeParse(value).success;
    expect(ok(input)).toBe(true);
    expect(ok({ ...input, movingBookingId: 0 })).toBe(false);
    expect(ok({ ...input, serviceIds: [1] })).toBe(false);
    expect(ok({ date: "2026-11-16" })).toBe(false);
  });

  it("create and move hand the service a Date for start, not a string", async () => {
    m.createBusinessBooking.mockResolvedValue({});
    m.moveBusinessBooking.mockResolvedValue({});
    await cases[1].run();
    await cases[3].run();
    expect(m.createBusinessBooking.mock.calls[0][2].start).toBeInstanceOf(Date);
    expect(m.createBusinessBooking.mock.calls[0][2].start.toISOString()).toBe("2026-11-16T08:00:00.000Z");
    expect(m.moveBusinessBooking.mock.calls[0][2].start).toBeInstanceOf(Date);
  });

  it.each(cases)("$name maps forbidden to FORBIDDEN", async (c) => {
    c.service.mockRejectedValue(new FlowkoBusinessError("forbidden"));
    const err = await c.run().catch((e) => e);
    expect(err).toBeInstanceOf(TRPCError);
    expect(err.code).toBe("FORBIDDEN");
  });

  it.each(cases)("$name maps duplicate_time to BAD_REQUEST with the code as message", async (c) => {
    c.service.mockRejectedValue(new FlowkoBusinessError("duplicate_time"));
    const err = await c.run().catch((e) => e);
    expect(err).toBeInstanceOf(TRPCError);
    expect(err.code).toBe("BAD_REQUEST");
    expect(err.message).toBe("duplicate_time");
  });

  it.each(cases)("$name rethrows a non-Flowko error unchanged", async (c) => {
    const boom = new Error("db down");
    c.service.mockRejectedValue(boom);
    await expect(c.run()).rejects.toBe(boom);
  });

  it.each(
    cases
  )("$name rate limits as flowkoBookings:<id> (desk reads: flowkoDesk:<id>), before the service", async (c) => {
    c.service.mockResolvedValue(undefined);
    await c.run();
    expect(m.checkRateLimitAndThrowError).toHaveBeenCalledTimes(1);
    expect(m.checkRateLimitAndThrowError).toHaveBeenCalledWith({
      identifier: c.limiterId ?? "flowkoBookings:7",
      rateLimitingType: "common",
    });
    expect(m.checkRateLimitAndThrowError.mock.invocationCallOrder[0]).toBeLessThan(
      c.service.mock.invocationCallOrder[0]
    );
  });

  it.each(cases)("$name: a rate-limit refusal stops the call before the service runs", async (c) => {
    const limited = new Error("429");
    m.checkRateLimitAndThrowError.mockRejectedValue(limited);
    await expect(c.run()).rejects.toBe(limited);
    expect(c.service).not.toHaveBeenCalled();
  });

  it("needs_confirm comes back as data, not an error (create and move)", async () => {
    const problems = [{ kind: "overlap" }];
    // Flowko U28: needs_confirm carries googleUnavailable (Task 3)
    const answer = { status: "needs_confirm", problems, googleUnavailable: false };
    m.createBusinessBooking.mockResolvedValue(answer);
    m.moveBusinessBooking.mockResolvedValue(answer);
    await expect(cases[1].run()).resolves.toEqual(answer);
    await expect(cases[3].run()).resolves.toEqual(answer);
  });

  // Flowko U28: Task 3 added googleUnavailable to needs_confirm
  it("needs_confirm keeps googleUnavailable as data", async () => {
    const answer = { status: "needs_confirm", problems: [], googleUnavailable: true };
    m.createBusinessBooking.mockResolvedValue(answer);
    await expect(cases[1].run()).resolves.toEqual(answer);
  });

  it.each([
    "in_past",
    "booking_not_started",
  ])("%s maps to BAD_REQUEST with the code as message", async (code) => {
    m.setBusinessNoShow.mockRejectedValue(new FlowkoBusinessError(code as never));
    m.createBusinessBooking.mockRejectedValue(new FlowkoBusinessError(code as never));
    for (const c of [cases[1], cases[7]]) {
      const err = await c.run().catch((e) => e);
      expect(err).toBeInstanceOf(TRPCError);
      expect(err.code).toBe("BAD_REQUEST");
      expect(err.message).toBe(code);
    }
  });

  // Flowko U29e: E6, R10 — the hand-over marker reaches the service only when the client sent it.
  it("cancel passes handoverToMemberId when present, and no such key when absent", async () => {
    m.cancelBusinessBooking.mockResolvedValue({ status: "cancelled" });
    await handlers.cancelHandler({
      ctx,
      input: { bookingId: 9, reason: "Prestavljeno k: Olga", actorMemberId: 4, handoverToMemberId: 5 },
    });
    expect(m.cancelBusinessBooking.mock.calls[0]).toEqual([
      m.prisma,
      7,
      { bookingId: 9, reason: "Prestavljeno k: Olga", actorMemberId: 4, handoverToMemberId: 5 },
      expect.any(Date),
    ]);
    await handlers.cancelHandler({ ctx, input: { bookingId: 9, reason: "sick", actorMemberId: null } });
    expect(Object.keys(m.cancelBusinessBooking.mock.calls[1][2]).sort()).toEqual([
      "actorMemberId",
      "bookingId",
      "reason",
    ]);
  });

  // Flowko U32b: a copied, name-only appointment; an ordinary one carries neither key.
  it("create passes copied and noContact when present, and no such keys when absent", async () => {
    m.createBusinessBooking.mockResolvedValue({ status: "created" });
    const input = {
      workerMemberId: 3,
      serviceIds: [1],
      start: START,
      customer: { name: "Ana", noContact: true as const },
      confirmOverride: false,
      copied: true as const,
    };
    await handlers.createHandler({ ctx, input });
    expect(m.createBusinessBooking.mock.calls[0][2]).toMatchObject({
      customer: { name: "Ana", noContact: true },
      copied: true,
    });
    await cases[1].run();
    expect(m.createBusinessBooking.mock.calls[1][2]).not.toHaveProperty("copied");
    expect(m.createBusinessBooking.mock.calls[1][2].customer).not.toHaveProperty("noContact");
  });

  it("day and week take 'now' from the server clock, not the input", async () => {
    m.getDeskDay.mockResolvedValue({});
    const before = Date.now();
    await cases[4].run();
    const now = m.getDeskDay.mock.calls[0][3] as Date;
    expect(now.getTime()).toBeGreaterThanOrEqual(before);
    expect(now.getTime()).toBeLessThanOrEqual(Date.now());
  });
});

const okInputs = {
  freeStarts: { date: "2026-11-16", serviceIds: [1, 2] },
  create: {
    workerMemberId: 3,
    serviceIds: [1],
    start: START,
    customer: { name: "Ana", email: null, phone: "+38641000000" },
    confirmOverride: false,
    actorMemberId: null,
  },
  cancel: { bookingId: 9, reason: null, actorMemberId: 2 },
  move: { bookingId: 9, start: START, confirmOverride: true, actorMemberId: null },
  // Flowko U28
  day: { date: "2026-11-16" },
  week: { weekStart: "2026-11-16", memberId: 3 },
  customers: { query: "ana" },
  customerVisits: { query: "ana" },
  pastVisits: { bookingId: 9, after: AFTER },
  noShow: { bookingId: 9, noShow: false, actorMemberId: null },
  correct: {
    bookingId: 9,
    customer: { name: "Ana", phone: null, email: "ana@example.si" },
    actorMemberId: 4,
  },
} as const;

const schemaByName = {
  freeStarts: schemas.ZFreeStartsInput,
  create: schemas.ZCreateBookingInput,
  cancel: schemas.ZCancelBookingInput,
  move: schemas.ZMoveBookingInput,
  day: schemas.ZDayInput,
  week: schemas.ZWeekInput,
  customers: schemas.ZCustomersInput,
  customerVisits: schemas.ZCustomerVisitsInput,
  pastVisits: schemas.ZPastVisitsInput,
  noShow: schemas.ZNoShowInput,
  correct: schemas.ZCorrectInput,
} as const;

describe("bookings input schemas (Flowko U27)", () => {
  const names = Object.keys(okInputs) as (keyof typeof okInputs)[];

  it.each(names)("%s accepts its valid input", (name) => {
    expect(schemaByName[name].safeParse(okInputs[name]).success).toBe(true);
  });

  it.each(names)("%s refuses an extra key", (name) => {
    expect(schemaByName[name].safeParse({ ...okInputs[name], extra: 1 }).success).toBe(false);
  });

  it.each(names)("%s refuses a missing required key", (name) => {
    const input: Record<string, unknown> = { ...okInputs[name] };
    delete input[Object.keys(input)[0]];
    expect(schemaByName[name].safeParse(input).success).toBe(false);
  });

  // Flowko U32b: both flags are sent only when true, so anything else is a client mistake.
  it("create takes copied and customer.noContact as true only", () => {
    const { create } = okInputs;
    const ok = (over: object) => schemas.ZCreateBookingInput.safeParse({ ...create, ...over }).success;
    expect(ok({ copied: true, customer: { name: "Ana", noContact: true } })).toBe(true);
    expect(ok({ copied: false })).toBe(false);
    expect(ok({ customer: { name: "Ana", noContact: false } })).toBe(false);
    expect(ok({ customer: { name: "Ana", noContact: true, extra: 1 } })).toBe(false);
  });

  it("start must be a UTC ISO instant (Z): an offset or local string fails", () => {
    const ok = (start: string) => schemas.ZMoveBookingInput.safeParse({ bookingId: 1, start }).success;
    expect(ok("2026-11-16T08:00:00Z")).toBe(true);
    expect(ok("2026-11-16T08:00:00.000Z")).toBe(true);
    expect(ok("2026-11-16T09:00:00+01:00")).toBe(false);
    expect(ok("2026-11-16 09:00")).toBe(false);
    expect(ok("2026-11-16")).toBe(false);
    expect(ok("not a date")).toBe(false);
  });

  it("serviceIds: 1 to 5 positive ints; 0, 6, fractions and strings fail", () => {
    const ok = (serviceIds: unknown) =>
      schemas.ZFreeStartsInput.safeParse({ date: "2026-11-16", serviceIds }).success;
    expect(ok([1])).toBe(true);
    expect(ok([1, 2, 3, 4, 5])).toBe(true);
    expect(ok([])).toBe(false);
    expect(ok([1, 2, 3, 4, 5, 6])).toBe(false);
    expect(ok([0])).toBe(false);
    expect(ok([1.5])).toBe(false);
    expect(ok(["1"])).toBe(false);
    expect(
      schemas.ZCreateBookingInput.safeParse({ ...okInputs.create, serviceIds: [1, 2, 3, 4, 5, 6] }).success
    ).toBe(false);
  });

  it("reason: 500 chars pass, 501 fail; null and missing pass", () => {
    const ok = (reason: unknown) => schemas.ZCancelBookingInput.safeParse({ bookingId: 1, reason }).success;
    expect(ok("x".repeat(500))).toBe(true);
    expect(ok("x".repeat(501))).toBe(false);
    expect(ok(null)).toBe(true);
    expect(schemas.ZCancelBookingInput.safeParse({ bookingId: 1 }).success).toBe(true);
  });

  // Flowko U29e: E6, R10
  it("cancel: handoverToMemberId is optional and a positive int; a string, 0, null, 1.5 fail", () => {
    const ok = (handoverToMemberId: unknown) =>
      schemas.ZCancelBookingInput.safeParse({ bookingId: 1, handoverToMemberId }).success;
    expect(ok(3)).toBe(true);
    expect(ok(2147483647)).toBe(true);
    expect(schemas.ZCancelBookingInput.safeParse({ bookingId: 1 }).success).toBe(true);
    for (const bad of ["3", 0, -1, 1.5, null, 2147483648, true]) expect(ok(bad)).toBe(false);
    const parsed = schemas.ZCancelBookingInput.safeParse({
      bookingId: 1,
      reason: null,
      handoverToMemberId: 3,
    });
    expect(parsed.success && parsed.data).toEqual({ bookingId: 1, reason: null, handoverToMemberId: 3 });
  });

  it("date must be a real calendar date", () => {
    expect(schemas.ZFreeStartsInput.safeParse({ date: "2026-02-30", serviceIds: [1] }).success).toBe(false);
    expect(schemas.ZFreeStartsInput.safeParse({ date: "16.11.2026", serviceIds: [1] }).success).toBe(false);
  });

  it("ids are positive ints; actorMemberId may be null or missing", () => {
    for (const bad of [0, -1, 1.5, "1", null]) {
      expect(schemas.ZCancelBookingInput.safeParse({ bookingId: bad }).success).toBe(false);
      expect(schemas.ZCreateBookingInput.safeParse({ ...okInputs.create, workerMemberId: bad }).success).toBe(
        false
      );
    }
    expect(schemas.ZCancelBookingInput.safeParse({ bookingId: 1, actorMemberId: 0 }).success).toBe(false);
    expect(schemas.ZCancelBookingInput.safeParse({ bookingId: 1, actorMemberId: null }).success).toBe(true);
  });

  it("confirmOverride defaults to false and must be a real boolean", () => {
    const parsed = schemas.ZMoveBookingInput.safeParse({ bookingId: 1, start: START });
    expect(parsed.success && parsed.data.confirmOverride).toBe(false);
    expect(
      schemas.ZMoveBookingInput.safeParse({ bookingId: 1, start: START, confirmOverride: "yes" }).success
    ).toBe(false);
  });

  it("customer: name required, email and phone optional or null, no extra keys", () => {
    const ok = (c: unknown) =>
      schemas.ZCreateBookingInput.safeParse({ ...okInputs.create, customer: c }).success;
    expect(ok({ name: "Ana" })).toBe(true);
    expect(ok({ name: "Ana", email: null, phone: null })).toBe(true);
    expect(ok({ email: "a@b.si" })).toBe(false);
    expect(ok({ name: "Ana", extra: 1 })).toBe(false);
  });
});

describe("desk input schemas (Flowko U28)", () => {
  it("date: a real ISO calendar date; a dotted date fails", () => {
    expect(schemas.ZDayInput.safeParse({ date: "2026-11-16" }).success).toBe(true);
    expect(schemas.ZDayInput.safeParse({ date: "16.11.2026" }).success).toBe(false);
    expect(schemas.ZWeekInput.safeParse({ weekStart: "16.11.2026", memberId: 1 }).success).toBe(false);
    expect(schemas.ZWeekInput.safeParse({ weekStart: "2026-11-16", memberId: 0 }).success).toBe(false);
  });

  it("query: trimmed, 1 to 80 chars; blank and 81 chars fail", () => {
    const parsed = schemas.ZCustomersInput.safeParse({ query: "  ana  " });
    expect(parsed.success && parsed.data.query).toBe("ana");
    expect(schemas.ZCustomersInput.safeParse({ query: "x".repeat(80) }).success).toBe(true);
    expect(schemas.ZCustomersInput.safeParse({ query: "x".repeat(81) }).success).toBe(false);
    expect(schemas.ZCustomersInput.safeParse({ query: "   " }).success).toBe(false);
  });

  it("the customer search takes at most 80 characters after trimming (Flowko U35)", () => {
    const parse = (query: string) => schemas.ZCustomerVisitsInput.safeParse({ query });
    expect(parse(` ${"x".repeat(80)} `).data).toEqual({ query: "x".repeat(80) });
    expect(parse("x".repeat(81)).success).toBe(false);
    expect(parse("  ").success).toBe(false);
  });

  it("past visits are asked for by an appointment, from the start or after a visit (Flowko U35)", () => {
    const ok = (input: unknown) => schemas.ZPastVisitsInput.safeParse(input).success;
    expect(ok({ bookingId: 9 })).toBe(true);
    expect(ok({ bookingId: 0 })).toBe(false);
    expect(ok({ after: AFTER })).toBe(false);
    expect(ok({ bookingId: 9, after: { ...AFTER, start: "2026-11-16 09:00" } })).toBe(false);
    expect(ok({ bookingId: 9, after: { ...AFTER, endedBy: undefined } })).toBe(false);
    expect(ok({ bookingId: 9, after: { ...AFTER, name: "Ana" } })).toBe(false);
  });

  it("noShow must be a real boolean", () => {
    expect(schemas.ZNoShowInput.safeParse({ bookingId: 1, noShow: "true" }).success).toBe(false);
    expect(schemas.ZNoShowInput.safeParse({ bookingId: 1 }).success).toBe(false);
    expect(schemas.ZNoShowInput.safeParse({ bookingId: 1, noShow: true }).success).toBe(true);
  });

  // Flowko U32d: the server decides from the saved booking whether a name alone is enough.
  it("correct: the same caps as create, and no „no contact“ from the client", () => {
    const ok = (customer: unknown) =>
      schemas.ZCorrectInput.safeParse({ ...okInputs.correct, customer }).success;
    expect(ok({ name: "n".repeat(80), email: "e".repeat(254), phone: "1".repeat(32) })).toBe(true);
    expect(ok({ name: "Ana" })).toBe(true);
    expect(ok({ name: "n".repeat(81) })).toBe(false);
    expect(ok({ name: "Ana", email: "e".repeat(255) })).toBe(false);
    expect(ok({ name: "Ana", phone: "1".repeat(33) })).toBe(false);
    expect(ok({ name: "Ana", noContact: true })).toBe(false);
    // Left out = unchanged, null = removed.
    expect(ok({ email: "ana@example.si" })).toBe(true);
    expect(ok({ phone: null })).toBe(true);
    expect(ok({ name: null })).toBe(false);
  });

  it("create customer caps (R17): name 80, e-mail 254, phone 32; one over fails", () => {
    const ok = (customer: unknown) =>
      schemas.ZCreateBookingInput.safeParse({ ...okInputs.create, customer }).success;
    expect(ok({ name: "n".repeat(80), email: "e".repeat(254), phone: "1".repeat(32) })).toBe(true);
    expect(ok({ name: "n".repeat(81) })).toBe(false);
    expect(ok({ name: "Ana", email: "e".repeat(255) })).toBe(false);
    expect(ok({ name: "Ana", phone: "1".repeat(33) })).toBe(false);
  });
});

describe("flowko router wiring (Flowko U27)", () => {
  // Flowko U29a: plus six U29a ones (25 keys); Flowko U29b: plus roster.saveWeek and roster.saveUsualWeeks (27 keys);
  // Flowko U29c added the five workers.* ones (32 keys); Flowko U29d (S1) adds workers.invite, workers.resendInvite
  // and workers.revokeInvite (35 keys); Flowko U29e (E9) adds workers.rename (36 keys).
  it("flowkoRouter serves the eight roster.* procedures plus the five U27 ones, six U28 ones and six U29a ones", () => {
    expect(Object.keys(flowkoRouter._def.procedures).sort()).toEqual(
      [
        "roster.week",
        "roster.setUsualWeek",
        "roster.setWeek",
        "roster.copyWeek",
        "roster.addAbsence",
        "roster.removeAbsence",
        "roster.setHolidaysClosed",
        "roster.setHolidayOpen",
        "bookings.freeStarts",
        "bookings.create",
        "bookings.cancel",
        "bookings.move",
        "business.me",
        // Flowko U28
        "bookings.day",
        "bookings.week",
        "bookings.customers",
        "bookings.noShow",
        "bookings.correct", // Flowko U32d
        "bookings.customerVisits", // Flowko U35
        "bookings.pastVisits", // Flowko U35
        "business.services",
        "business.members",
        // Flowko U29a (S14): the owner's settings and services (25 keys)
        "business.settings",
        "business.updateSettings",
        // Flowko U41: the owner's settings of the booking page
        "business.onlineSettings",
        "business.updateOnlineSettings",
        "services.list",
        "services.save",
        "services.remove",
        "services.reorder",
        // Flowko U29b (S17): the roster editor's saves (27 keys)
        "roster.saveWeek",
        "roster.saveUsualWeeks",
        // Flowko U29c (W11): the Delavci page (32 keys)
        "workers.list",
        "workers.lock",
        "workers.unlock",
        "workers.addDeskOnly",
        "workers.reorder",
        // Flowko U29d (S1): the invites (35 keys)
        "workers.invite",
        "workers.resendInvite",
        "workers.revokeInvite",
        // Flowko U29e (E9): the owner renames a member (36 keys)
        "workers.rename",
      ].sort()
    );
  });
});
