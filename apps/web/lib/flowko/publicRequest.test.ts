// @vitest-environment node
// Flowko U41: the frame around every public request of the booking page, asked as a visitor's browser asks. The rate
// limiter is the real one that counts in this process (outside this file it lets every test through). No answer carries
// what was sent.
import { WEBAPP_URL } from "@calcom/lib/constants";
import { createInMemoryRateLimiter, type InMemoryRateLimiter } from "@calcom/lib/rateLimit";
import { NextRequest, NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { PUBLIC_REQUEST_MAX_BYTES, publicPost } from "./publicRequest";

const logs = vi.hoisted(() => ({ error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() }));
vi.mock("@calcom/lib/logger", () => ({ default: { getSubLogger: () => logs } }));
const counter = vi.hoisted(() => ({ limiter: null as InMemoryRateLimiter | null }));
vi.mock("@calcom/lib/rateLimit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@calcom/lib/rateLimit")>()),
  rateLimiter: () => counter.limiter,
}));

const OWN_PAGE = new URL(WEBAPP_URL).origin;
const schema = z.object({ slug: z.string().max(100), note: z.string().optional() }).strict();
const handle = vi.fn();
let route: (req: NextRequest) => Promise<Response>;

beforeEach(() => {
  counter.limiter = createInMemoryRateLimiter();
  handle.mockReset();
  handle.mockImplementation(async (data: { slug: string }) => NextResponse.json({ seen: data.slug.length }));
  logs.error.mockReset();
  route = publicPost({ name: "Overview", perMinute: 3, schema }, handle);
});

function send(body: BodyInit, headers: Record<string, string> = {}): Promise<Response> {
  const init = {
    method: "POST",
    body,
    headers: { origin: OWN_PAGE, "x-forwarded-for": "203.0.113.9", ...headers },
  };
  return route(new NextRequest(`${OWN_PAGE}/api/flowko/x`, init));
}
const answerOf = async (res: Response) => [res.status, await res.json()];

describe("publicPost (U41)", () => {
  it("hands over exactly the fields it asked for and is never kept by a cache", async () => {
    const res = await send(JSON.stringify({ slug: "salon-lina" }));
    expect(handle.mock.calls[0][0]).toEqual({ slug: "salon-lina" });
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await answerOf(res)).toEqual([200, { seen: 10 }]);
  });

  it.each([
    ["no JSON", "slug=salon-lina"],
    ["an unknown field", JSON.stringify({ slug: "salon-lina", admin: true })],
    ["a missing field", JSON.stringify({})],
    ["another type", JSON.stringify({ slug: 7 })],
    ["nothing", ""],
  ])("%s is refused before anything is read", async (_name, body) => {
    const res = await send(body);
    expect(await answerOf(res)).toEqual([400, { code: "bad_request" }]);
    expect(handle).not.toHaveBeenCalled();
  });

  it("a request over 16 kB is refused, also when it does not say how long it is", async () => {
    expect(PUBLIC_REQUEST_MAX_BYTES).toBe(16 * 1024);
    const frame = JSON.stringify({ slug: "s", note: "" }).length;
    const body = (bytes: number) => JSON.stringify({ slug: "s", note: "a".repeat(bytes - frame) });
    expect((await send(body(PUBLIC_REQUEST_MAX_BYTES))).status).toBe(200);
    expect(await answerOf(await send(body(PUBLIC_REQUEST_MAX_BYTES + 1)))).toEqual([
      413,
      { code: "too_large" },
    ]);

    let sent = 0;
    const endless = new ReadableStream<Uint8Array>({
      pull(controller) {
        sent += 1;
        controller.enqueue(new Uint8Array(1024).fill(97));
      },
    });
    const init = { method: "POST", body: endless, duplex: "half" as const, headers: { origin: OWN_PAGE } };
    const res = await route(new NextRequest(`${OWN_PAGE}/api/flowko/x`, init));
    expect(await answerOf(res)).toEqual([413, { code: "too_large" }]);
    expect(sent).toBeLessThan(25);
    expect(handle).toHaveBeenCalledTimes(1);
  });

  it("counts bytes, not letters", async () => {
    const res = await send(JSON.stringify({ slug: "s", note: "č".repeat(PUBLIC_REQUEST_MAX_BYTES / 2) }));
    expect(res.status).toBe(413);
  });

  it.each([
    ["another website", { origin: "https://example.com" }],
    ["a page without an address", { origin: "null" }],
    ["no page at all", { origin: "" }],
  ])("a request from %s is refused, without a cookie from our own page it works", async (_name, headers) => {
    const res = await send(JSON.stringify({ slug: "salon-lina" }), headers);
    expect(await answerOf(res)).toEqual([403, { code: "forbidden" }]);
    expect(handle).not.toHaveBeenCalled();
  });

  it("so many a minute per connection, each request counted on its own", async () => {
    const body = JSON.stringify({ slug: "salon-lina" });
    for (let i = 0; i < 3; i += 1) expect((await send(body)).status).toBe(200);
    expect(await answerOf(await send(body))).toEqual([429, { code: "too_many" }]);
    expect((await send(body, { "x-forwarded-for": "203.0.113.10" })).status).toBe(200);
    route = publicPost({ name: "Day", perMinute: 3, schema }, handle);
    expect((await send(body)).status).toBe(200);
  });

  it("an unexpected error is one plain answer and one log line without its message", async () => {
    handle.mockRejectedValue(new TypeError("katja@example.com already exists"));
    const res = await send(JSON.stringify({ slug: "salon-lina" }));
    expect(await answerOf(res)).toEqual([500, { code: "server_error" }]);
    expect(logs.error.mock.calls).toEqual([
      ["public request failed", { request: "Overview", error: "TypeError" }],
    ]);
  });

  it("the log line names the error's code when it has one", async () => {
    handle.mockRejectedValue(Object.assign(new Error("katja@example.com"), { code: "P2024" }));
    await send(JSON.stringify({ slug: "salon-lina" }));
    expect(logs.error.mock.calls).toEqual([
      ["public request failed", { request: "Overview", error: "Error", code: "P2024" }],
    ]);
  });
});
