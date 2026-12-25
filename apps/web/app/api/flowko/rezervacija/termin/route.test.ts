// @vitest-environment node
// Flowko U41: „Rezerviraj termin“ as a request: exact fields, 10 a minute per connection, no cookie, the answer before
// the mail and Google. What is saved and when it is refused is proved in onlineBooking.integration-test.ts.
import { FlowkoBusinessError } from "@calcom/features/flowkoBusiness/errors";
import { WEBAPP_URL } from "@calcom/lib/constants";
import { createInMemoryRateLimiter, type InMemoryRateLimiter } from "@calcom/lib/rateLimit";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";

const service = vi.hoisted(() => ({ saveOnlineVisit: vi.fn(), afterOnlineVisit: vi.fn() }));
vi.mock("@calcom/features/flowkoBusiness/onlineBooking", () => service);
vi.mock("@calcom/prisma", () => ({ default: { name: "the database" } }));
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
const form = {
  slug: "salon-lina",
  serviceIds: [3],
  workerId: null,
  start: "2027-02-11T08:00:00.000Z",
  minutes: 30,
  priceCents: 2500,
  formKey: "0c6f6f0e-6a0e-4c0b-9d0e-3f0a7c1b2d3e",
  name: "Marija Novak",
  phone: "040 111 222",
  email: "marija@example.com",
  website: "",
};
const saved = {
  code: "saved",
  timeZone: "Europe/Ljubljana",
  date: "2027-02-11",
  start: form.start,
  end: "2027-02-11T08:30:00.000Z",
  services: ["Moško striženje"],
  worker: "Ana",
};
const send = async (body: unknown, headers: Record<string, string> = { origin }) => {
  const res = await POST(
    new NextRequest(`${origin}/api/flowko/rezervacija/termin`, {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "x-forwarded-for": "203.0.113.9", ...headers },
    })
  );
  return [res.status, await res.json()];
};

beforeEach(() => {
  counter.limiter = createInMemoryRateLimiter();
  later.work = [];
  service.saveOnlineVisit.mockReset().mockResolvedValue({ answer: saved, bookingId: 41 });
  service.afterOnlineVisit.mockReset().mockResolvedValue(undefined);
});

describe("POST /api/flowko/rezervacija/termin (U41)", () => {
  it("answers first; the mail and Google follow", async () => {
    expect(await send(form)).toEqual([200, saved]);
    expect(service.saveOnlineVisit).toHaveBeenCalledWith({ name: "the database" }, form, expect.any(Date));
    expect(service.afterOnlineVisit).not.toHaveBeenCalled();
    expect(later.work).toHaveLength(1);
    await later.work[0]();
    expect(service.afterOnlineVisit).toHaveBeenCalledWith({ name: "the database" }, 41);
  });

  it("a repeat or a refusal is only an answer", async () => {
    service.saveOnlineVisit.mockResolvedValueOnce({ answer: saved, bookingId: null });
    expect(await send(form)).toEqual([200, saved]);
    service.saveOnlineVisit.mockResolvedValueOnce({ answer: { code: "taken" }, bookingId: null });
    expect(await send(form)).toEqual([200, { code: "taken" }]);
    expect(later.work).toHaveLength(0);
  });

  it("needs our own page, but no cookie", async () => {
    expect(await send(form, {})).toEqual([403, { code: "forbidden" }]);
    expect(await send(form, { origin: "https://example.com" })).toEqual([403, { code: "forbidden" }]);
    expect(service.saveOnlineVisit).not.toHaveBeenCalled();
  });

  it("wrong fields or contact details are refused without a word about them", async () => {
    expect(await send({ ...form, note: "prosim zjutraj" })).toEqual([400, { code: "bad_request" }]);
    expect(await send({ ...form, name: "example.com" })).toEqual([400, { code: "bad_request" }]);
    expect(service.saveOnlineVisit).not.toHaveBeenCalled();
    service.saveOnlineVisit.mockRejectedValueOnce(new FlowkoBusinessError("bad_customer"));
    expect(await send(form)).toEqual([400, { code: "bad_request" }]);
    service.saveOnlineVisit.mockRejectedValueOnce(new Error("marija@example.com"));
    expect(await send(form)).toEqual([500, { code: "server_error" }]);
  });

  it("at most 10 a minute from one connection", async () => {
    for (let i = 0; i < 10; i++) expect((await send(form))[0]).toBe(200);
    expect(await send(form)).toEqual([429, { code: "too_many" }]);
  });
});
