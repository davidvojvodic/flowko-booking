// @vitest-environment node
// Flowko U42: „Potrdi prestavitev“ as a request: exact fields, who is signed in, one counter with the save of the booking
// page, the answer before the mails and Google. What is saved and when it is refused is proved in
// moveByCustomer.integration-test.ts, the frame around it in publicRequest.test.ts.
import { WEBAPP_URL } from "@calcom/lib/constants";
import { createInMemoryRateLimiter, type InMemoryRateLimiter } from "@calcom/lib/rateLimit";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST as bookingSave } from "../../rezervacija/termin/route";
import { POST } from "./route";

const service = vi.hoisted(() => ({ saveCustomerMove: vi.fn(), afterCustomerMove: vi.fn() }));
vi.mock("@calcom/features/flowkoBusiness/moveByCustomer", () => service);
vi.mock("@calcom/features/flowkoBusiness/onlineBooking", () => ({
  saveOnlineVisit: async () => ({ answer: { code: "taken" }, bookingId: null }),
}));
vi.mock("@calcom/prisma", () => ({ default: { name: "the database" } }));
const auth = vi.hoisted(() => ({ getServerSession: vi.fn() }));
vi.mock("@calcom/features/auth/lib/getServerSession", () => auth);
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({ getAll: () => [] }),
}));
vi.mock("@lib/buildLegacyCtx", () => ({ buildLegacyRequest: () => ({}) }));
const later = vi.hoisted(() => ({ work: [] as Array<() => unknown> }));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: (work: () => unknown) => later.work.push(work),
}));
const counter = vi.hoisted(() => ({ limiter: null as InMemoryRateLimiter | null }));
vi.mock("@calcom/lib/rateLimit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@calcom/lib/rateLimit")>()),
  rateLimiter: () => counter.limiter,
}));

const origin = new URL(WEBAPP_URL).origin;
const move = { uid: "aBcD1234", from: "2027-01-22T12:00:00.000Z", to: "2027-01-26T09:00:00.000Z" };
const saved = { code: "saved", date: "2027-01-26", time: "10:00" };
const moved = { bookingId: 41, workerUserId: 7, from: new Date(move.from), to: new Date(move.to) };
const send = async (body: unknown, from = origin, route = POST) => {
  const res = await route(
    new NextRequest(`${origin}/api/flowko/prestavitev/termin`, {
      method: "POST",
      body: JSON.stringify(body),
      headers: { origin: from, "x-forwarded-for": "203.0.113.9" },
    })
  );
  return [res.status, await res.json()];
};

beforeEach(() => {
  counter.limiter = createInMemoryRateLimiter();
  later.work = [];
  auth.getServerSession.mockReset().mockResolvedValue(null);
  service.saveCustomerMove.mockReset().mockResolvedValue({ answer: saved, moved });
  service.afterCustomerMove.mockReset().mockResolvedValue(undefined);
});

describe("POST /api/flowko/prestavitev/termin (U42)", () => {
  it("answers first, with the new day and time alone; the mails and Google follow", async () => {
    expect(await send(move)).toEqual([200, saved]);
    expect(service.saveCustomerMove).toHaveBeenCalledWith(
      { name: "the database" },
      { ...move, sessionUserId: null },
      expect.any(Date)
    );
    expect(service.afterCustomerMove).not.toHaveBeenCalled();
    expect(later.work).toHaveLength(1);
    await later.work[0]();
    expect(service.afterCustomerMove).toHaveBeenCalledWith({ name: "the database" }, moved);
  });

  it("a repeat or a refusal is only an answer", async () => {
    for (const answer of [saved, { code: "changed" }, { code: "taken" }, { code: "failed" }]) {
      service.saveCustomerMove.mockResolvedValueOnce({ answer, moved: null });
      expect(await send(move)).toEqual([200, answer]);
    }
    expect(later.work).toHaveLength(0);
  });

  it("the service hears who is signed in", async () => {
    auth.getServerSession.mockResolvedValue({ user: { id: 7 } });
    await send(move);
    expect(service.saveCustomerMove.mock.calls[0][1]).toEqual({ ...move, sessionUserId: 7 });
  });

  it.each([
    ["no code", { ...move, uid: "" }],
    ["no present time", { uid: move.uid, to: move.to }],
    ["no new time", { uid: move.uid, from: move.from }],
    ["a new time that is no time", { ...move, to: "10:00" }],
    ["who is asking", { ...move, sessionUserId: 7 }],
    ["another person", { ...move, workerId: 3 }],
  ])("%s is refused before anything is read", async (_name, body) => {
    expect(await send(body)).toEqual([400, { code: "bad_request" }]);
    expect(service.saveCustomerMove).not.toHaveBeenCalled();
  });

  it("only from our own page and of a small size", async () => {
    expect(await send(move, "https://example.com")).toEqual([403, { code: "forbidden" }]);
    expect(await send({ ...move, uid: "a".repeat(17_000) })).toEqual([413, { code: "too_large" }]);
    expect(service.saveCustomerMove).not.toHaveBeenCalled();
  });

  it("a fault says nothing about itself", async () => {
    service.saveCustomerMove.mockRejectedValueOnce(new Error("Marija Novak 040"));
    expect(await send(move)).toEqual([500, { code: "server_error" }]);
  });

  it("at most 10 a minute from one connection, together with the save of the booking page", async () => {
    const form = {
      slug: "salon-lina",
      serviceIds: [3],
      workerId: null,
      start: move.to,
      minutes: 30,
      priceCents: 2500,
      formKey: "0c6f6f0e-6a0e-4c0b-9d0e-3f0a7c1b2d3e",
      name: "Marija Novak",
      phone: "040 111 222",
      email: "marija@example.com",
      website: "",
    };
    for (let i = 0; i < 5; i++) {
      expect((await send(move))[0]).toBe(200);
      expect(await send(form, origin, bookingSave)).toEqual([200, { code: "taken" }]);
    }
    expect(await send(move)).toEqual([429, { code: "too_many" }]);
  });
});
