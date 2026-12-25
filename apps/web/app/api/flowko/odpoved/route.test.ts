// @vitest-environment node
// Flowko U41: cancelling without the e-mail as a request: exact fields, the limits, no cookie, and one answer that is given
// before anybody looks for the visit. What is found and cancelled is proved in onlineCancel.integration-test.ts.
import { WEBAPP_URL } from "@calcom/lib/constants";
import { createInMemoryRateLimiter, type InMemoryRateLimiter } from "@calcom/lib/rateLimit";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";

const service = vi.hoisted(() => ({ receiveFormCancel: vi.fn(), finishFormCancel: vi.fn() }));
vi.mock("@calcom/features/flowkoBusiness/cancelByForm", () => service);
vi.mock("@calcom/prisma", () => ({ default: { name: "the database" } }));
const logs = vi.hoisted(() => ({ error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() }));
vi.mock("@calcom/lib/logger", () => ({ default: { getSubLogger: () => logs } }));
const later = vi.hoisted(() => ({ work: [] as Array<() => Promise<void>> }));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: (work: () => Promise<void>) => later.work.push(work),
}));
const counter = vi.hoisted(() => ({ limiter: null as InMemoryRateLimiter | null }));
vi.mock("@calcom/lib/rateLimit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@calcom/lib/rateLimit")>()),
  rateLimiter: () => counter.limiter,
}));

const origin = new URL(WEBAPP_URL).origin;
const form = {
  slug: "salon-lina",
  name: "Eva Novak",
  email: "eva@example.com",
  date: "2027-01-15",
  time: "13:00",
};
const cancel = { businessId: 7 };
let connection = 0;
async function send(body: unknown, headers: Record<string, string> = {}): Promise<[number, unknown]> {
  const res = await POST(
    new NextRequest(`${origin}/api/flowko/odpoved`, {
      method: "POST",
      body: JSON.stringify(body),
      headers: { origin, "x-forwarded-for": `203.0.113.${connection}`, ...headers },
    })
  );
  expect(res.headers.get("cache-control")).toBe("no-store");
  expect(res.headers.get("set-cookie")).toBeNull();
  return [res.status, await res.json()];
}
const RECEIVED = [200, { code: "received" }];
const TOO_MANY = [429, { code: "too_many" }];

beforeEach(() => {
  counter.limiter = createInMemoryRateLimiter();
  connection = 1;
  later.work.length = 0;
  logs.error.mockReset();
  service.receiveFormCancel.mockReset();
  service.receiveFormCancel.mockResolvedValue({ code: "received", cancel });
  service.finishFormCancel.mockReset();
  service.finishFormCancel.mockResolvedValue(undefined);
});

describe("POST /api/flowko/odpoved (U41)", () => {
  it("answers first; the visit is looked for afterwards", async () => {
    expect(await send({ ...form, email: " eva@example.com " })).toEqual(RECEIVED);
    expect(service.receiveFormCancel).toHaveBeenCalledExactlyOnceWith(
      { name: "the database" },
      form,
      expect.any(Date)
    );
    expect(service.finishFormCancel).not.toHaveBeenCalled();
    expect(later.work).toHaveLength(1);
    await later.work[0]();
    expect(service.finishFormCancel).toHaveBeenCalledExactlyOnceWith({ name: "the database" }, cancel);
  });

  it("what goes wrong afterwards is logged by its class only", async () => {
    service.finishFormCancel.mockRejectedValue(new TypeError("eva@example.com"));
    await send(form);
    await later.work[0]();
    expect(JSON.stringify(logs.error.mock.calls)).toContain("TypeError");
    expect(JSON.stringify(logs.error.mock.calls)).not.toContain("eva@");
  });

  it.each(["past", "off"])("%s is answered as it is, and nothing follows", async (code) => {
    service.receiveFormCancel.mockResolvedValue({ code });
    expect(await send(form)).toEqual([200, { code }]);
    expect(later.work).toHaveLength(0);
  });

  it.each([
    ["no name", { ...form, name: "  " }],
    ["a name over 80 characters", { ...form, name: "a".repeat(81) }],
    ["a web address as the name", { ...form, name: "https://example.com" }],
    ["a web address in the name", { ...form, name: "Eva www.example.com" }],
    ["a line break in the name", { ...form, name: "Eva\nNovak" }],
    ["no e-mail address", { ...form, email: "eva" }],
    ["two e-mail addresses", { ...form, email: "eva@example.com,ana@example.com" }],
    ["a day that does not exist", { ...form, date: "2027-02-30" }],
    ["a time that does not exist", { ...form, time: "24:00" }],
    ["one field more", { ...form, uid: "x" }],
  ])("%s is refused", async (_name, body) => {
    expect(await send(body)).toEqual([400, { code: "bad_request" }]);
    expect(service.receiveFormCancel).not.toHaveBeenCalled();
  });

  it.each([
    "janez.novak",
    "Ana/Maja",
    "Lina d.o.o.",
    "Mojca (salon.si)",
  ])("a name as the salon may have written it is taken: %s", async (name) => {
    expect(await send({ ...form, name })).toEqual(RECEIVED);
  });

  it("only from our own page and at most 16 kB", async () => {
    expect(await send(form, { origin: "https://example.com" })).toEqual([403, { code: "forbidden" }]);
    expect(await send({ ...form, name: "a".repeat(17_000) })).toEqual([413, { code: "too_large" }]);
  });

  it("5 an hour per connection", async () => {
    for (let i = 0; i < 5; i += 1) {
      expect(await send({ ...form, email: `eva${i}@example.com` })).toEqual(RECEIVED);
    }
    expect(await send({ ...form, email: "eva9@example.com" })).toEqual(TOO_MANY);
    connection = 2;
    expect(await send({ ...form, email: "eva9@example.com" })).toEqual(RECEIVED);
    expect(later.work).toHaveLength(6);
  });

  it("5 an hour per e-mail, however it is written", async () => {
    for (let i = 0; i < 5; i += 1) {
      connection = i + 1;
      expect(await send({ ...form, email: i % 2 ? "EVA@example.com" : "eva@example.com" })).toEqual(RECEIVED);
    }
    connection = 9;
    expect(await send(form)).toEqual(TOO_MANY);
    expect(await send({ ...form, email: "ana@example.com" })).toEqual(RECEIVED);
  });

  it("30 a day per business", async () => {
    for (let i = 0; i < 30; i += 1) {
      connection = i + 1;
      expect(await send({ ...form, email: `eva${i}@example.com` })).toEqual(RECEIVED);
    }
    connection = 99;
    expect(await send(form)).toEqual(TOO_MANY);
    service.receiveFormCancel.mockResolvedValue({ code: "received", cancel: { businessId: 8 } });
    expect(await send({ ...form, email: "ana@example.com" })).toEqual(RECEIVED);
  });
});
