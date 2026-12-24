// Flowko U38 (David, 2026-12-24): the routes anybody can call without a login take no more than they need. The three
// payment webhooks have their own files under pages/, so the "App is disabled" check of integrations/[...args] never ran.
import { readdirSync } from "node:fs";
import path from "node:path";
import type { NextApiRequest, NextApiResponse } from "next";
import { createMocks } from "node-mocks-http";
import { beforeEach, describe, expect, it, vi } from "vitest";

const findUnique = vi.fn();
vi.mock("@calcom/prisma", () => {
  const prisma = { app: { findUnique: (...args: unknown[]) => findUnique(...args) } };
  return { default: prisma, prisma };
});
const webhooks = vi.hoisted(() => ({ alby: vi.fn(), btcpayserver: vi.fn(), paypal: vi.fn() }));
vi.mock("@calcom/app-store/alby/api/webhook", () => ({ default: webhooks.alby }));
vi.mock("@calcom/app-store/btcpayserver/api/webhook", () => ({ default: webhooks.btcpayserver }));
vi.mock("@calcom/app-store/paypal/api/webhook", () => ({ default: webhooks.paypal }));
vi.mock("@calcom/features/bookings/di/RegularBookingService.container", () => ({
  getRegularBookingService: vi.fn(),
}));
vi.mock("@calcom/features/bookings/di/RecurringBookingService.container", () => ({
  getRecurringBookingService: vi.fn(),
}));
vi.mock("@calcom/features/auth/lib/getServerSession", () => ({ getServerSession: vi.fn() }));

const routes = {
  alby: () => import("@calcom/web/pages/api/integrations/alby/webhook"),
  btcpayserver: () => import("@calcom/web/pages/api/integrations/btcpayserver/webhook"),
  paypal: () => import("@calcom/web/pages/api/integrations/paypal/webhook"),
};
type App = keyof typeof routes;
const apps = Object.keys(routes) as App[];

describe.each(apps)("the %s webhook", (app) => {
  beforeEach(() => {
    findUnique.mockReset();
    webhooks[app].mockReset();
  });
  const call = async () => {
    const { req, res } = createMocks<NextApiRequest, NextApiResponse>({ method: "POST" });
    const on = vi.spyOn(req, "on");
    await (await routes[app]()).default(req, res);
    return { req, res, on };
  };

  it.each([
    ["off", { enabled: false }],
    ["not in the list", null],
  ])("answers 404 and reads nothing while the app is %s", async (_state, row) => {
    findUnique.mockResolvedValue(row);
    const { res, on } = await call();
    expect(res.statusCode).toBe(404);
    expect(webhooks[app]).not.toHaveBeenCalled();
    expect(on).not.toHaveBeenCalled();
    expect(findUnique).toHaveBeenCalledWith({ where: { dirName: app }, select: { enabled: true } });
  });

  it("works as before when the app is on", async () => {
    findUnique.mockResolvedValue({ enabled: true });
    const { req, res } = await call();
    expect(webhooks[app]).toHaveBeenCalledExactlyOnceWith(req, res);
  });

  it("still gets its body unread, for the signature", async () => {
    expect((await routes[app]()).config).toEqual({ api: { bodyParser: false } });
  });
});

describe("a booking request", () => {
  it.each([
    ["event", () => import("@calcom/web/pages/api/book/event")],
    ["recurring-event", () => import("@calcom/web/pages/api/book/recurring-event")],
  ])("%s takes at most 64 kB", async (_name, route) => {
    expect(((await route()) as { config?: unknown }).config).toEqual({
      api: { bodyParser: { sizeLimit: "64kb" } },
    });
  });
});

describe("pages/", () => {
  it("has no test file: Next would serve it as a page", () => {
    const files = readdirSync(path.join(__dirname, "../../pages"), { recursive: true }) as string[];
    expect(files.length).toBeGreaterThan(20);
    expect(files.filter((file) => /\.(test|spec)\.[jt]sx?$/.test(file))).toEqual([]);
  });
});
