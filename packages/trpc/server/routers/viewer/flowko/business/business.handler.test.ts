// Flowko U27: viewer.flowko.business.me. getBusinessAccess is mocked (it has its own tests); this pins the shape,
// the null for a non-member, hidesCalScreens and that no rate limit applies.
// Flowko U40: hidesCalScreens is the answer of the one rule for Cal's screens (calScreensClosedFor, real here).
// Flowko U29a: me gains sharedDevice (S7; the pin below changes deliberately); the owner settings procedures
// (settings, updateSettings) and their strict input are pinned at the end of the file.
import { TRPCError } from "@trpc/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  getBusinessAccess: vi.fn(),
  listDeskServices: vi.fn(),
  listDeskMembers: vi.fn(),
  getBusinessSettings: vi.fn(),
  updateBusinessSettings: vi.fn(),
  getOnlineSettings: vi.fn(),
  updateOnlineSettings: vi.fn(),
  checkRateLimitAndThrowError: vi.fn(),
  prisma: { flowkoBusiness: { findUnique: vi.fn() }, flowkoBusinessMember: { findUnique: vi.fn() } },
}));

vi.mock("@calcom/prisma", () => ({ prisma: m.prisma, default: m.prisma }));
vi.mock("@calcom/lib/checkRateLimitAndThrowError", () => ({
  checkRateLimitAndThrowError: m.checkRateLimitAndThrowError,
}));
vi.mock("@calcom/features/flowkoBusiness/access", () => ({ getBusinessAccess: m.getBusinessAccess }));
vi.mock("@calcom/features/flowkoBusiness/desk", () => ({
  listDeskServices: m.listDeskServices,
  listDeskMembers: m.listDeskMembers,
}));
vi.mock("@calcom/features/flowkoBusiness/settings", () => ({
  getBusinessSettings: m.getBusinessSettings,
  updateBusinessSettings: m.updateBusinessSettings,
}));
// Flowko U41: the owner's settings of the booking page, pinned with the settings procedures below
vi.mock("@calcom/features/flowkoBusiness/onlineSettings", () => ({
  getOnlineSettings: m.getOnlineSettings,
  updateOnlineSettings: m.updateOnlineSettings,
}));

import { FlowkoBusinessError } from "@calcom/features/flowkoBusiness/errors";

import {
  membersHandler,
  meHandler,
  onlineSettingsHandler,
  servicesHandler,
  settingsHandler,
  updateOnlineSettingsHandler,
  updateSettingsHandler,
} from "./business.handler";
import { ZUpdateOnlineSettingsInput, ZUpdateSettingsInput } from "./business.schema";

const ctx = { user: { id: 7 } } as never;

/** Flowko U40: the caller's member row as the rule reads it: the role and the active workers besides the owner. */
function memberRow(role: string, activeWorkers: { id: number }[] = []) {
  m.prisma.flowkoBusinessMember.findUnique.mockResolvedValue({
    role,
    business: { slug: "salon-lila", members: activeWorkers },
  });
}

describe("viewer.flowko.business.me (Flowko U27)", () => {
  beforeEach(() => {
    m.getBusinessAccess.mockReset();
    m.prisma.flowkoBusiness.findUnique.mockReset();
    m.prisma.flowkoBusinessMember.findUnique.mockReset();
    m.checkRateLimitAndThrowError.mockReset();
  });

  it("a non-member gets null and the business is not read", async () => {
    m.getBusinessAccess.mockResolvedValue(null);
    await expect(meHandler({ ctx })).resolves.toBeNull();
    expect(m.getBusinessAccess).toHaveBeenCalledWith(m.prisma, 7);
    expect(m.prisma.flowkoBusiness.findUnique).not.toHaveBeenCalled();
  });

  // Flowko U29a (S7): sharedDevice joined the result and the select (deliberate pin change).
  it("an owner who works alone gets the business, member, role and the shared-device switch; Cal screens stay visible", async () => {
    m.getBusinessAccess.mockResolvedValue({ businessId: 5, memberId: 11, userId: 7, role: "OWNER" });
    memberRow("OWNER");
    m.prisma.flowkoBusiness.findUnique.mockResolvedValue({
      name: "Salon Lila",
      slug: "salon-lila",
      sharedDevice: true,
    });
    await expect(meHandler({ ctx })).resolves.toEqual({
      businessId: 5,
      businessName: "Salon Lila",
      businessSlug: "salon-lila",
      memberId: 11,
      role: "OWNER",
      hidesCalScreens: false,
      sharedDevice: true,
    });
    expect(m.prisma.flowkoBusiness.findUnique).toHaveBeenCalledWith({
      where: { id: 5 },
      select: { name: true, slug: true, sharedDevice: true },
    });
  });

  it("sharedDevice is false when the switch is off (and when a row lacks it)", async () => {
    m.getBusinessAccess.mockResolvedValue({ businessId: 5, memberId: 12, userId: 7, role: "STAFF" });
    m.prisma.flowkoBusiness.findUnique.mockResolvedValue({
      name: "Salon Lila",
      slug: "salon-lila",
      sharedDevice: false,
    });
    expect(((await meHandler({ ctx })) as { sharedDevice: boolean }).sharedDevice).toBe(false);
    m.prisma.flowkoBusiness.findUnique.mockResolvedValue({ name: "Salon Lila", slug: "salon-lila" });
    expect(((await meHandler({ ctx })) as { sharedDevice: boolean }).sharedDevice).toBe(false);
  });

  it("the owner of a team has the role OWNER and no Cal screens (U40)", async () => {
    m.getBusinessAccess.mockResolvedValue({ businessId: 5, memberId: 11, userId: 7, role: "OWNER" });
    memberRow("OWNER", [{ id: 12 }]);
    m.prisma.flowkoBusiness.findUnique.mockResolvedValue({ name: "Salon Lila", slug: "salon-lila" });
    const me = (await meHandler({ ctx })) as { role: string; hidesCalScreens: boolean };
    expect(me.role).toBe("OWNER");
    expect(me.hidesCalScreens).toBe(true);
  });

  it.each(["WORKER", "STAFF"])("a %s hides the Cal screens", async (role) => {
    m.getBusinessAccess.mockResolvedValue({ businessId: 5, memberId: 12, userId: 7, role });
    memberRow(role);
    m.prisma.flowkoBusiness.findUnique.mockResolvedValue({ name: "Salon Lila", slug: "salon-lila" });
    const me = (await meHandler({ ctx })) as { role: string; hidesCalScreens: boolean };
    expect(me.role).toBe(role);
    expect(me.hidesCalScreens).toBe(true);
  });

  it("a business that vanished between the two reads gives null", async () => {
    m.getBusinessAccess.mockResolvedValue({ businessId: 5, memberId: 11, userId: 7, role: "OWNER" });
    m.prisma.flowkoBusiness.findUnique.mockResolvedValue(null);
    await expect(meHandler({ ctx })).resolves.toBeNull();
  });

  it("is not rate limited", async () => {
    m.getBusinessAccess.mockResolvedValue(null);
    await meHandler({ ctx });
    expect(m.checkRateLimitAndThrowError).not.toHaveBeenCalled();
  });

  it("maps a Flowko error through flowkoTrpcError and rethrows others unchanged", async () => {
    m.getBusinessAccess.mockRejectedValue(new FlowkoBusinessError("forbidden"));
    const err = await meHandler({ ctx }).catch((e) => e);
    expect(err).toBeInstanceOf(TRPCError);
    expect(err.code).toBe("FORBIDDEN");
    const boom = new Error("db down");
    m.getBusinessAccess.mockRejectedValue(boom);
    await expect(meHandler({ ctx })).rejects.toBe(boom);
  });
});

// Flowko U28: desk reads, own rate-limit bucket.
describe.each([
  ["services", servicesHandler, m.listDeskServices],
  ["members", membersHandler, m.listDeskMembers],
] as const)("viewer.flowko.business.%s (Flowko U28)", (_name, handler, service) => {
  beforeEach(() => {
    service.mockReset();
    m.checkRateLimitAndThrowError.mockReset();
    m.checkRateLimitAndThrowError.mockResolvedValue({ success: true });
  });

  it("calls its service with the session user id, after the flowkoDesk:<id> limiter", async () => {
    service.mockResolvedValue("result");
    await expect(handler({ ctx })).resolves.toBe("result");
    expect(service).toHaveBeenCalledWith(m.prisma, 7);
    expect(m.checkRateLimitAndThrowError).toHaveBeenCalledWith({
      identifier: "flowkoDesk:7",
      rateLimitingType: "common",
    });
    expect(m.checkRateLimitAndThrowError.mock.invocationCallOrder[0]).toBeLessThan(
      service.mock.invocationCallOrder[0]
    );
  });

  it("a rate-limit refusal stops the call before the service runs", async () => {
    const limited = new Error("429");
    m.checkRateLimitAndThrowError.mockRejectedValue(limited);
    await expect(handler({ ctx })).rejects.toBe(limited);
    expect(service).not.toHaveBeenCalled();
  });

  it("maps forbidden to FORBIDDEN and rethrows others unchanged", async () => {
    service.mockRejectedValue(new FlowkoBusinessError("forbidden"));
    const err = await handler({ ctx }).catch((e) => e);
    expect(err).toBeInstanceOf(TRPCError);
    expect(err.code).toBe("FORBIDDEN");
    const boom = new Error("db down");
    service.mockRejectedValue(boom);
    await expect(handler({ ctx })).rejects.toBe(boom);
  });
});

// Flowko U29a (S2, S14): the owner's settings. The service checks the owner and the rules (mocked here); this pins
// the actor (ctx.user.id), `now`, the flowkoSettings:<id> bucket before the service, needs_confirm as data and the
// error mapping (settings_changed / bad_profile → BAD_REQUEST with the code, forbidden → FORBIDDEN).
const UPDATED_AT = new Date("2026-11-16T07:00:00.000Z");
const openingHours = {
  mon: [{ from: "08:00", to: "20:00" }],
  tue: [{ from: "08:00", to: "20:00" }],
  wed: [],
  thu: [],
  fri: [],
  sat: [],
  sun: [],
};
const settingsInput = {
  name: "Salon Lila",
  phone: "040 123 456",
  address: "Glavna 1, Ljubljana",
  email: "salon@example.si",
  openingHours,
  slotGridMinutes: 15,
  holidaysClosed: true,
  reminderOffsets: [1440, 120],
  sharedDevice: false,
  expectedUpdatedAt: UPDATED_AT,
  confirm: false,
};

const onlineInput = {
  on: true,
  services: [{ id: 3, open: true }],
  workers: [{ memberId: 11, online: false }],
  visitEmail: false,
  privacyNotice: { kind: "text" as const, text: "Kdo smo" },
  noticeMinutes: 240,
  horizonDays: 30,
  selfCancelHours: 24 as const,
  expectedUpdatedAt: UPDATED_AT,
};

const settingsCases = [
  {
    name: "settings",
    service: m.getBusinessSettings,
    run: () => settingsHandler({ ctx }),
    args: [m.prisma, 7],
  },
  {
    name: "updateSettings",
    service: m.updateBusinessSettings,
    run: () => updateSettingsHandler({ ctx, input: settingsInput }),
    args: [m.prisma, 7, settingsInput, expect.any(Date)],
  },
  {
    name: "onlineSettings",
    service: m.getOnlineSettings,
    run: () => onlineSettingsHandler({ ctx }),
    args: [m.prisma, 7],
  },
  {
    name: "updateOnlineSettings",
    service: m.updateOnlineSettings,
    run: () => updateOnlineSettingsHandler({ ctx, input: onlineInput }),
    args: [m.prisma, 7, onlineInput],
  },
];

describe("viewer.flowko.business settings procedures (Flowko U29a)", () => {
  beforeEach(() => {
    m.getBusinessSettings.mockReset();
    m.updateBusinessSettings.mockReset();
    m.getOnlineSettings.mockReset();
    m.updateOnlineSettings.mockReset();
    m.checkRateLimitAndThrowError.mockReset();
    m.checkRateLimitAndThrowError.mockResolvedValue({ success: true });
  });

  it.each(settingsCases)("$name calls its service with the session user id", async (c) => {
    c.service.mockResolvedValue("result");
    await expect(c.run()).resolves.toBe("result");
    expect(c.service).toHaveBeenCalledTimes(1);
    expect(c.service.mock.calls[0]).toEqual(c.args);
  });

  it.each(settingsCases)("$name rate limits as flowkoSettings:<id>, before the service", async (c) => {
    c.service.mockResolvedValue(undefined);
    await c.run();
    expect(m.checkRateLimitAndThrowError).toHaveBeenCalledTimes(1);
    expect(m.checkRateLimitAndThrowError).toHaveBeenCalledWith({
      identifier: "flowkoSettings:7",
      rateLimitingType: "common",
    });
    expect(m.checkRateLimitAndThrowError.mock.invocationCallOrder[0]).toBeLessThan(
      c.service.mock.invocationCallOrder[0]
    );
  });

  it.each(settingsCases)("$name: a rate-limit refusal stops it before the service runs", async (c) => {
    const limited = new Error("429");
    m.checkRateLimitAndThrowError.mockRejectedValue(limited);
    await expect(c.run()).rejects.toBe(limited);
    expect(c.service).not.toHaveBeenCalled();
  });

  it.each(settingsCases)("$name maps forbidden (not the owner) to FORBIDDEN", async (c) => {
    c.service.mockRejectedValue(new FlowkoBusinessError("forbidden"));
    const err = await c.run().catch((e) => e);
    expect(err).toBeInstanceOf(TRPCError);
    expect(err.code).toBe("FORBIDDEN");
  });

  it.each(settingsCases)("$name rethrows a non-Flowko error unchanged", async (c) => {
    const boom = new Error("db down");
    c.service.mockRejectedValue(boom);
    await expect(c.run()).rejects.toBe(boom);
  });

  it.each([
    "settings_changed",
    "bad_profile",
  ] as const)("updateSettings maps %s to BAD_REQUEST with the code as message", async (code) => {
    m.updateBusinessSettings.mockRejectedValue(new FlowkoBusinessError(code));
    const err = await updateSettingsHandler({ ctx, input: settingsInput }).catch((e) => e);
    expect(err).toBeInstanceOf(TRPCError);
    expect(err.code).toBe("BAD_REQUEST");
    expect(err.message).toBe(code);
  });

  it("updateSettings returns needs_confirm as data, not as an error", async () => {
    const answer = { status: "needs_confirm", outside: { shifts: 2, bookings: 1 } };
    m.updateBusinessSettings.mockResolvedValue(answer);
    await expect(updateSettingsHandler({ ctx, input: settingsInput })).resolves.toEqual(answer);
  });
});

describe("viewer.flowko.business.updateOnlineSettings (Flowko U41)", () => {
  it("what is missing comes back as data, a stale form as BAD_REQUEST with the code", async () => {
    const answer = { status: "missing", missing: ["phone", "service"] };
    m.updateOnlineSettings.mockReset();
    m.checkRateLimitAndThrowError.mockResolvedValue({ success: true });
    m.updateOnlineSettings.mockResolvedValue(answer);
    await expect(updateOnlineSettingsHandler({ ctx, input: onlineInput })).resolves.toEqual(answer);

    m.updateOnlineSettings.mockRejectedValue(new FlowkoBusinessError("settings_changed"));
    const err = await updateOnlineSettingsHandler({ ctx, input: onlineInput }).catch((e) => e);
    expect(err).toBeInstanceOf(TRPCError);
    expect([err.code, err.message]).toEqual(["BAD_REQUEST", "settings_changed"]);
  });

  it("the input is exact: no other field, no other type, no endless list", () => {
    const ok = (value: unknown) => ZUpdateOnlineSettingsInput.safeParse(value).success;
    expect(ok(onlineInput)).toBe(true);
    expect(ok({ ...onlineInput, services: [], workers: [] })).toBe(true);
    for (const key of Object.keys(onlineInput)) {
      const { [key]: _gone, ...rest } = onlineInput as Record<string, unknown>;
      expect(ok(rest), key).toBe(false);
    }
    expect(ok({ ...onlineInput, privacyNotice: null })).toBe(true);
    for (const noticeMinutes of [60, 120, 240, 1440])
      expect(ok({ ...onlineInput, noticeMinutes })).toBe(true);
    for (const horizonDays of [14, 30, 60, 90]) expect(ok({ ...onlineInput, horizonDays })).toBe(true);
    for (const noticeMinutes of [0, 180, "120", null])
      expect(ok({ ...onlineInput, noticeMinutes })).toBe(false);
    for (const horizonDays of [0, 61, "60", null]) expect(ok({ ...onlineInput, horizonDays })).toBe(false);
    expect(ok({ ...onlineInput, privacyNotice: { kind: "link", url: "https://salon-lina.si" } })).toBe(true);
    expect(ok({ ...onlineInput, privacyNotice: { kind: "text", text: "š".repeat(20_000) } })).toBe(true);
    expect(ok({ ...onlineInput, privacyNotice: { kind: "text", text: "š".repeat(30_001) } })).toBe(false);
    expect(ok({ ...onlineInput, privacyNotice: { kind: "text", text: "a", url: "https://a.si" } })).toBe(
      false
    );
    expect(ok({ ...onlineInput, phone: "040" })).toBe(false);
    expect(ok({ ...onlineInput, on: "true" })).toBe(false);
    for (const hours of [2, 12, 24, 48]) expect(ok({ ...onlineInput, selfCancelHours: hours })).toBe(true);
    for (const hours of [0, 1, 36, 168, "24"]) {
      expect(ok({ ...onlineInput, selfCancelHours: hours })).toBe(false);
    }
    expect(ok({ ...onlineInput, visitEmail: "true" })).toBe(false);
    expect(ok({ ...onlineInput, visitEmailTo: "info@salon-lina.example" })).toBe(false);
    expect(ok({ ...onlineInput, services: [{ id: 3, open: true, name: "x" }] })).toBe(false);
    expect(ok({ ...onlineInput, services: [{ id: 2147483648, open: true }] })).toBe(false);
    expect(ok({ ...onlineInput, workers: [{ memberId: 0, online: true }] })).toBe(false);
    expect(ok({ ...onlineInput, workers: Array(201).fill({ memberId: 1, online: true }) })).toBe(false);
    expect(ok({ ...onlineInput, services: Array(501).fill({ id: 1, open: true }) })).toBe(false);
  });
});

describe("ZUpdateSettingsInput (Flowko U29a, strict)", () => {
  const parse = (value: unknown) => ZUpdateSettingsInput.safeParse(value);

  it("accepts the form's values; confirm defaults to false", () => {
    expect(parse(settingsInput).success).toBe(true);
    const { confirm: _confirm, ...withoutConfirm } = settingsInput;
    const parsed = parse(withoutConfirm);
    expect(parsed.success && parsed.data.confirm).toBe(false);
  });

  it("refuses an unknown key (slug and time zone are not editable)", () => {
    expect(parse({ ...settingsInput, slug: "drug-salon" }).success).toBe(false);
    expect(parse({ ...settingsInput, timeZone: "UTC" }).success).toBe(false);
    expect(parse({ ...settingsInput, openingHours: { ...openingHours, hol: [] } }).success).toBe(false);
    expect(
      parse({
        ...settingsInput,
        openingHours: { ...openingHours, mon: [{ from: "08:00", to: "20:00", x: 1 }] },
      }).success
    ).toBe(false);
  });

  it("refuses a missing field", () => {
    for (const key of Object.keys(settingsInput).filter((k) => k !== "confirm")) {
      const { [key]: _gone, ...rest } = settingsInput as Record<string, unknown>;
      expect(parse(rest).success, key).toBe(false);
    }
  });

  it("reminderOffsets must be one of REMINDER_CHOICES", () => {
    for (const offsets of [[], [1440], [120], [1440, 120]]) {
      expect(parse({ ...settingsInput, reminderOffsets: offsets }).success).toBe(true);
    }
    for (const offsets of [[60], [120, 1440], [1440, 1440], [1440, 120, 60], ["1440"]]) {
      expect(parse({ ...settingsInput, reminderOffsets: offsets }).success).toBe(false);
    }
  });

  it("expectedUpdatedAt is a real Date (superjson delivers one); booleans are booleans", () => {
    expect(parse({ ...settingsInput, expectedUpdatedAt: UPDATED_AT.toISOString() }).success).toBe(false);
    expect(parse({ ...settingsInput, expectedUpdatedAt: new Date("x") }).success).toBe(false);
    expect(parse({ ...settingsInput, sharedDevice: "true" }).success).toBe(false);
    expect(parse({ ...settingsInput, holidaysClosed: 1 }).success).toBe(false);
    expect(parse({ ...settingsInput, confirm: "yes" }).success).toBe(false);
  });

  it("address and e-mail may be null; phone and name may not", () => {
    expect(parse({ ...settingsInput, address: null, email: null }).success).toBe(true);
    expect(parse({ ...settingsInput, phone: null }).success).toBe(false);
    expect(parse({ ...settingsInput, name: null }).success).toBe(false);
  });

  it("an oversized text is refused early; the field rules themselves are the service's (bad_profile)", () => {
    expect(parse({ ...settingsInput, name: "n".repeat(501) }).success).toBe(false);
    expect(parse({ ...settingsInput, email: "e".repeat(501) }).success).toBe(false);
    // 81 characters breaks the name rule, but that answer is the service's bad_profile, not a zod message.
    expect(parse({ ...settingsInput, name: "n".repeat(81) }).success).toBe(true);
    expect(parse({ ...settingsInput, slotGridMinutes: 7 }).success).toBe(true);
    expect(parse({ ...settingsInput, slotGridMinutes: 7.5 }).success).toBe(false);
  });
});
