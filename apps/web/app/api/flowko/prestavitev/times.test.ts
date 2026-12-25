// @vitest-environment node
// Flowko U42: the two public reads for another time for a visit as requests: the exact fields, who is signed in, one
// counter with the reads of the booking page, the answer as the service gives it. What the answers hold is proved in
// moveAnswers.integration-test.ts, the frame around them in publicRequest.test.ts.
import { WEBAPP_URL } from "@calcom/lib/constants";
import { createInMemoryRateLimiter, type InMemoryRateLimiter } from "@calcom/lib/rateLimit";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST as bookingDay } from "../rezervacija/dan/route";
import { POST as dan } from "./dan/route";
import { POST as pregled } from "./pregled/route";

const service = vi.hoisted(() => ({ answerMoveOverview: vi.fn(), answerMoveDay: vi.fn() }));
vi.mock("@calcom/features/flowkoBusiness/moveAnswers", () => service);
vi.mock("@calcom/features/flowkoBusiness/onlineAnswers", () => ({
  answerOnlineDay: async () => ({ code: "off" }),
}));
vi.mock("@calcom/prisma", () => ({ default: { name: "the database" } }));
const auth = vi.hoisted(() => ({ getServerSession: vi.fn() }));
vi.mock("@calcom/features/auth/lib/getServerSession", () => auth);
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({ getAll: () => [] }),
}));
vi.mock("@lib/buildLegacyCtx", () => ({ buildLegacyRequest: () => ({}) }));
const counter = vi.hoisted(() => ({ limiter: null as InMemoryRateLimiter | null }));
vi.mock("@calcom/lib/rateLimit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@calcom/lib/rateLimit")>()),
  rateLimiter: () => counter.limiter,
}));

const origin = new URL(WEBAPP_URL).origin;
const overview = { uid: "aBcD1234", from: "2027-01-15T12:00:00.000Z" };
const day = { ...overview, date: "2027-01-18" };
const send = (route: (req: NextRequest) => Promise<Response>, body: unknown, from = origin) =>
  route(
    new NextRequest(`${origin}/api/flowko/prestavitev`, {
      method: "POST",
      body: JSON.stringify(body),
      headers: { origin: from, "x-forwarded-for": "203.0.113.9" },
    })
  );

beforeEach(() => {
  counter.limiter = createInMemoryRateLimiter();
  auth.getServerSession.mockReset().mockResolvedValue(null);
  service.answerMoveOverview.mockReset().mockResolvedValue({ code: "changed" });
  service.answerMoveDay.mockReset().mockResolvedValue({ code: "ok", starts: [] });
});

describe("the reads for another time for a visit (U42)", () => {
  it("ask the service with the fields of the request, who is signed in and the time of the server", async () => {
    const before = Date.now();
    const res = await send(pregled, overview);
    expect([res.status, await res.json()]).toEqual([200, { code: "changed" }]);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const [db, input, now] = service.answerMoveOverview.mock.calls[0];
    expect([db, input]).toEqual([{ name: "the database" }, { ...overview, sessionUserId: null }]);
    expect(now.getTime()).toBeGreaterThanOrEqual(before);

    auth.getServerSession.mockResolvedValue({ user: { id: 7 } });
    const starts = await send(dan, day);
    expect(await starts.json()).toEqual({ code: "ok", starts: [] });
    expect(service.answerMoveDay.mock.calls[0][1]).toEqual({ ...day, sessionUserId: 7 });
  });

  it.each([
    ["no code", { ...day, uid: "" }],
    ["a code longer than any", { ...day, uid: "a".repeat(101) }],
    ["no present start", { uid: day.uid, date: day.date }],
    ["a present start that is no time", { ...day, from: "13:00" }],
    ["a date that does not exist", { ...day, date: "2027-02-30" }],
    ["who is asking", { ...day, sessionUserId: 7 }],
  ])("%s is refused before anything is read", async (_name, body) => {
    const res = await send(dan, body);
    expect([res.status, await res.json()]).toEqual([400, { code: "bad_request" }]);
    expect(service.answerMoveDay).not.toHaveBeenCalled();
  });

  it("only from our own page", async () => {
    for (const route of [pregled, dan]) {
      expect((await send(route, route === dan ? day : overview, "https://example.com")).status).toBe(403);
    }
    expect(service.answerMoveOverview).not.toHaveBeenCalled();
    expect(service.answerMoveDay).not.toHaveBeenCalled();
  });

  it("at most 60 a minute from one connection, together with the reads of the booking page", async () => {
    const booking = { slug: "salon-lina", serviceIds: [1], workerId: null, date: day.date };
    for (let i = 0; i < 20; i++) {
      expect((await send(pregled, overview)).status).toBe(200);
      expect((await send(dan, day)).status).toBe(200);
      expect((await send(bookingDay, booking)).status).toBe(200);
    }
    const res = await send(dan, day);
    expect([res.status, await res.json()]).toEqual([429, { code: "too_many" }]);
    expect((await send(pregled, overview)).status).toBe(429);
  });
});
