// @vitest-environment node
// Flowko U41: the two public reads of the step „Čas“ as requests: the exact fields, one counter for both, the answer as
// the service gives it. What the answers hold is proved in onlineAnswers.integration-test.ts.
import { WEBAPP_URL } from "@calcom/lib/constants";
import { createInMemoryRateLimiter, type InMemoryRateLimiter } from "@calcom/lib/rateLimit";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST as dan } from "./dan/route";
import { POST as pregled } from "./pregled/route";

const service = vi.hoisted(() => ({ answerOnlineOverview: vi.fn(), answerOnlineDay: vi.fn() }));
vi.mock("@calcom/features/flowkoBusiness/onlineAnswers", () => service);
vi.mock("@calcom/prisma", () => ({ default: { name: "the database" } }));
const counter = vi.hoisted(() => ({ limiter: null as InMemoryRateLimiter | null }));
vi.mock("@calcom/lib/rateLimit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@calcom/lib/rateLimit")>()),
  rateLimiter: () => counter.limiter,
}));

const origin = new URL(WEBAPP_URL).origin;
const overview = { slug: "salon-lina", serviceIds: [3, 1] };
const day = { ...overview, workerId: null, date: "2027-02-11" };
const send = (route: (req: NextRequest) => Promise<Response>, body: unknown) =>
  route(
    new NextRequest(`${origin}/api/flowko/rezervacija`, {
      method: "POST",
      body: JSON.stringify(body),
      headers: { origin, "x-forwarded-for": "203.0.113.9" },
    })
  );

beforeEach(() => {
  counter.limiter = createInMemoryRateLimiter();
  service.answerOnlineOverview.mockReset().mockResolvedValue({ code: "off" });
  service.answerOnlineDay
    .mockReset()
    .mockResolvedValue({ code: "ok", timeZone: "Europe/Ljubljana", starts: [] });
});

describe("the reads of the booking page (U41)", () => {
  it("ask the service with the fields of the request and the time of the server", async () => {
    const before = Date.now();
    const res = await send(pregled, overview);
    expect([res.status, await res.json()]).toEqual([200, { code: "off" }]);
    const [db, input, now] = service.answerOnlineOverview.mock.calls[0];
    expect([db, input]).toEqual([{ name: "the database" }, overview]);
    expect(now.getTime()).toBeGreaterThanOrEqual(before);

    const starts = await send(dan, { ...day, workerId: 7 });
    expect(await starts.json()).toEqual({ code: "ok", timeZone: "Europe/Ljubljana", starts: [] });
    expect(service.answerOnlineDay.mock.calls[0][1]).toEqual({ ...day, workerId: 7 });
  });

  it.each([
    ["no service", { ...day, serviceIds: [] }],
    ["more services than one visit holds", { ...day, serviceIds: [1, 2, 3, 4, 5, 6] }],
    ["a service twice", { ...day, serviceIds: [1, 1] }],
    ["a number that is no id", { ...day, serviceIds: [2 ** 31] }],
    ["a date that does not exist", { ...day, date: "2027-02-30" }],
    ["no worker field", { ...overview, date: "2027-02-11" }],
    ["a time beside the date", { ...day, time: "09:00" }],
  ])("%s is refused before anything is read", async (_name, body) => {
    const res = await send(dan, body);
    expect([res.status, await res.json()]).toEqual([400, { code: "bad_request" }]);
    expect(service.answerOnlineDay).not.toHaveBeenCalled();
  });

  it("both together at most 60 a minute from one connection", async () => {
    for (let i = 0; i < 30; i++) {
      expect((await send(pregled, overview)).status).toBe(200);
      expect((await send(dan, day)).status).toBe(200);
    }
    const res = await send(dan, day);
    expect([res.status, await res.json()]).toEqual([429, { code: "too_many" }]);
    expect((await send(pregled, overview)).status).toBe(429);
  });
});
