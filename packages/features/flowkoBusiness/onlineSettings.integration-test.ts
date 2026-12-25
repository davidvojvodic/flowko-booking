// @vitest-environment node
// Flowko U41: the owner's „Spletne rezervacije“ on a real Postgres: everything can be prepared while the page is off,
// one save writes all of it or nothing, switching on names what is missing, and a worker taken offline is still booked
// by the salon. Runs only with VITEST_MODE=integration against the throwaway database.
import { wallClockToMs } from "@calcom/lib/flowkoSalon";
import prisma from "@calcom/prisma";
import { FlowkoBusinessRole } from "@calcom/prisma/enums";
import { beforeEach, describe, expect, it } from "vitest";
import { createBusinessBooking } from "./bookingWriter";
import { addLoginMember, addStaffWithoutLogin, createBusiness } from "./business";
import { FlowkoBusinessError } from "./errors";
import { lockMember } from "./lock";
import { readOnlineOffer } from "./onlineOffer";
import { readOnlinePage } from "./onlinePage";
import { getOnlineSettings, type UpdateOnlineSettingsInput, updateOnlineSettings } from "./onlineSettings";
import { setUsualWeek } from "./roster";
import { saveService } from "./services";
import { getBusinessSettings, updateBusinessSettings } from "./settings";

const RUN = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const NOW = new Date("2026-12-28T08:00:00Z");
const HOURS = [{ from: "08:00", to: "16:00" }];
const WEEK = { mon: HOURS, tue: HOURS, wed: HOURS, thu: HOURS, fri: HOURS, sat: [], sun: [] };
let seq = 0;

let olga: number;
let anaUser: number;
let staff: number;
let businessId: number;
let slug: string;
let owner: number;
let ana: number;
let cut: number;
let color: number;

async function realUser(name: string): Promise<number> {
  seq += 1;
  const username = `${name.toLowerCase()}${seq}-${RUN}`;
  const user = await prisma.user.create({
    data: { email: `${username}@example.com`, username, name, completedOnboarding: true },
    select: { id: true },
  });
  return user.id;
}

const loginOf = async (userId: number) =>
  (await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { email: true } })).email;

async function codeOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
    return "ok";
  } catch (e) {
    if (e instanceof FlowkoBusinessError) return e.code;
    throw e;
  }
}

/** Salon Lina: Olga (owner) cuts and colours, Ana (login) cuts; reception has a login too. */
beforeEach(async () => {
  olga = await realUser("Olga");
  slug = `salon-set-${seq}-${RUN}`;
  ({ businessId } = await createBusiness(prisma, {
    ownerUserId: olga,
    name: "Salon Lina",
    slug,
    templateId: null,
    phone: "040 000 123",
    openingHours: WEEK,
  }));
  anaUser = await realUser("Ana");
  ana = (await addLoginMember(prisma, businessId, anaUser, FlowkoBusinessRole.WORKER)).memberId;
  staff = await realUser("Rok");
  await addLoginMember(prisma, businessId, staff, FlowkoBusinessRole.STAFF);
  await addStaffWithoutLogin(prisma, businessId, "Recepcija");
  owner = (
    await prisma.flowkoBusinessMember.findUniqueOrThrow({ where: { userId: olga }, select: { id: true } })
  ).id;
  const add = async (name: string, minutes: number, priceCents: number | null, workerMemberIds: number[]) =>
    (
      await saveService(prisma, olga, {
        name,
        category: "Lasje",
        steps: [{ kind: "busy", minutes }],
        priceCents,
        workerMemberIds,
      })
    ).serviceId;
  cut = await add("Striženje", 45, 2500, [owner, ana]);
  color = await add("Barvanje", 90, null, [owner]);
});

/** What the owner's form sends: everything as stored, with `over` changed. */
async function form(over: Partial<UpdateOnlineSettingsInput> = {}): Promise<UpdateOnlineSettingsInput> {
  const s = await getOnlineSettings(prisma, olga);
  return {
    on: s.on,
    services: s.services.map(({ id, open }) => ({ id, open })),
    workers: s.workers.map(({ memberId, online }) => ({ memberId, online })),
    visitEmail: s.visitEmail,
    privacyNotice: s.privacyNotice,
    noticeMinutes: s.noticeMinutes,
    horizonDays: s.horizonDays,
    selfCancelHours: s.selfCancelHours,
    expectedUpdatedAt: s.updatedAt,
    ...over,
  };
}
const LINK = { kind: "link" as const, url: "https://salon-lina.si/zasebnost" };
const TEXT = { kind: "text" as const, text: "Kdo smo\n\nSalon Lina" };
const save = async (over: Partial<UpdateOnlineSettingsInput>) =>
  updateOnlineSettings(prisma, olga, await form(over));
const lock = (memberId: number) =>
  lockMember({ db: prisma, disconnectGoogle: async () => "none" as const }, olga, memberId, NOW);
const withoutPhone = () =>
  prisma.flowkoBusiness.update({ where: { id: businessId }, data: { phone: null }, select: { id: true } });

describe("getOnlineSettings (U41)", () => {
  it("a team starts with the page off, every service closed, every worker online and 24 hours for cancelling", async () => {
    expect(await getOnlineSettings(prisma, olga)).toEqual({
      slug,
      on: false,
      phone: "040 000 123",
      services: [
        { id: cut, name: "Striženje", category: "Lasje", minutes: 45, priceCents: 2500, open: false },
        { id: color, name: "Barvanje", category: "Lasje", minutes: 90, priceCents: null, open: false },
      ],
      workers: [
        { memberId: owner, displayName: "Olga", online: true },
        { memberId: ana, displayName: "Ana", online: true },
      ],
      visitEmail: true,
      visitEmailTo: await loginOf(olga),
      privacyNotice: null,
      noticeMinutes: 120,
      horizonDays: 60,
      selfCancelHours: 24,
      updatedAt: expect.any(Date),
    });
  });

  it("names the address the mail about a new visit goes to: the business e-mail, else the owner's login", async () => {
    const email = "info@salon-lina.example";
    await prisma.flowkoBusiness.update({ where: { id: businessId }, data: { email }, select: { id: true } });
    expect((await getOnlineSettings(prisma, olga)).visitEmailTo).toBe(email);
  });

  it("a worker, reception and a stranger get neither the read nor the save", async () => {
    const input = await form({ on: true, services: [{ id: cut, open: true }], privacyNotice: LINK });
    for (const user of [anaUser, staff, await realUser("Tujec")]) {
      expect(await codeOf(getOnlineSettings(prisma, user))).toBe("forbidden");
      expect(await codeOf(updateOnlineSettings(prisma, user, input))).toBe("forbidden");
    }
    expect(await readOnlinePage(prisma, slug)).toMatchObject({ on: false });
  });

  it("an owner alone has it only as long as the page is on", async () => {
    await save({ on: true, services: [{ id: cut, open: true }], privacyNotice: LINK });
    await lock(ana);
    expect((await getOnlineSettings(prisma, olga)).workers.map((w) => w.displayName)).toEqual(["Olga"]);

    expect(await save({ on: false })).toEqual({ status: "saved" });
    expect(await codeOf(getOnlineSettings(prisma, olga))).toBe("forbidden");
    const input = {
      on: true,
      services: [],
      workers: [],
      visitEmail: true,
      privacyNotice: LINK,
      noticeMinutes: 120,
      horizonDays: 60,
      selfCancelHours: 24 as const,
      expectedUpdatedAt: new Date(),
    };
    expect(await codeOf(updateOnlineSettings(prisma, olga, input))).toBe("forbidden");
  });
});

describe("updateOnlineSettings (U41)", () => {
  it("everything is prepared while the page is off, and then switched on", async () => {
    expect(
      await save({
        services: [{ id: color, open: true }],
        workers: [{ memberId: ana, online: false }],
        privacyNotice: TEXT,
      })
    ).toEqual({ status: "saved" });
    expect(await getOnlineSettings(prisma, olga)).toMatchObject({
      on: false,
      services: [{ open: false }, { open: true }],
      workers: [{ online: true }, { online: false }],
      privacyNotice: TEXT,
    });
    expect(await readOnlinePage(prisma, slug)).toMatchObject({ on: false });

    expect(await save({ on: true })).toEqual({ status: "saved" });
    expect(await readOnlinePage(prisma, slug)).toMatchObject({
      on: true,
      services: [{ id: color, workerIds: [owner] }],
      closedServices: ["Striženje"],
    });
  });

  it("the deadline for cancelling is saved with the rest", async () => {
    expect(await save({ selfCancelHours: 48 })).toEqual({ status: "saved" });
    expect(await getOnlineSettings(prisma, olga)).toMatchObject({ on: false, selfCancelHours: 48 });
  });

  it("switching on names what is missing and writes nothing", async () => {
    expect(await save({ on: true, selfCancelHours: 2 })).toEqual({
      status: "missing",
      missing: ["service", "privacyNotice"],
    });
    expect((await getOnlineSettings(prisma, olga)).selfCancelHours).toBe(24);
    expect(await save({ on: true, privacyNotice: LINK })).toEqual({
      status: "missing",
      missing: ["service"],
    });

    const services = [{ id: color, open: true }];
    expect(await save({ on: true, services })).toEqual({ status: "missing", missing: ["privacyNotice"] });
    await save({ privacyNotice: LINK });
    await withoutPhone();
    expect(await save({ on: true, services })).toEqual({ status: "missing", missing: ["phone"] });
    const workers = [{ memberId: owner, online: false }];
    expect(await save({ on: true, services, workers })).toEqual({
      status: "missing",
      missing: ["phone", "service"],
    });
    expect(await getOnlineSettings(prisma, olga)).toMatchObject({
      on: false,
      services: [{ open: false }, { open: false }],
      workers: [{ online: true }, { online: true }],
    });
  });

  it("an open service of a locked worker is not enough to switch on", async () => {
    const third = (await addLoginMember(prisma, businessId, await realUser("Eva"), FlowkoBusinessRole.WORKER))
      .memberId;
    const steps = [{ kind: "busy" as const, minutes: 30 }];
    const fields = { category: null, steps, priceCents: null };
    const nails = (await saveService(prisma, olga, { ...fields, name: "Manikura", workerMemberIds: [third] }))
      .serviceId;
    await lock(third);
    expect(await save({ on: true, services: [{ id: nails, open: true }], privacyNotice: LINK })).toEqual({
      status: "missing",
      missing: ["service"],
    });
  });

  it("the page that is on cannot be saved empty; switched off it can", async () => {
    await save({ on: true, services: [{ id: cut, open: true }], privacyNotice: LINK });
    const services = [{ id: cut, open: false }];
    expect(await save({ services })).toEqual({ status: "missing", missing: ["service"] });
    expect(await save({ on: false, services })).toEqual({ status: "saved" });
  });

  it("the mail about a new visit is switched off and on with the rest", async () => {
    await save({ visitEmail: false });
    expect(await getOnlineSettings(prisma, olga)).toMatchObject({ on: false, visitEmail: false });
    await save({ workers: [{ memberId: ana, online: false }] });
    expect(await getOnlineSettings(prisma, olga)).toMatchObject({ visitEmail: false });
    await save({ visitEmail: true });
    expect(await getOnlineSettings(prisma, olga)).toMatchObject({ visitEmail: true });
  });

  it("switching off needs nothing", async () => {
    await save({ on: true, services: [{ id: cut, open: true }], privacyNotice: LINK });
    await withoutPhone();
    expect(await save({ on: false })).toEqual({ status: "saved" });
  });

  it("the notice is a link or a text, checked and stored as one of the two", async () => {
    await save({ privacyNotice: { kind: "link", url: " HTTPS://salon-lina.si " } });
    const stored = async () => (await getOnlineSettings(prisma, olga)).privacyNotice;
    expect(await stored()).toEqual({ kind: "link", url: "https://salon-lina.si" });
    await save({ privacyNotice: { kind: "text", text: "Kdo smo\r\n\r\n<b>Salon</b> Lina\u0000 " } });
    expect(await stored()).toEqual({ kind: "text", text: "Kdo smo\n\n<b>Salon</b> Lina" });
    for (const privacyNotice of [
      { kind: "link" as const, url: "http://salon-lina.si" },
      { kind: "text" as const, text: "a".repeat(20_001) },
      { kind: "text" as const, text: " " },
    ]) {
      expect(await codeOf(save({ privacyNotice }))).toBe("bad_profile");
    }
    expect(await stored()).toMatchObject({ kind: "text" });
    await save({ privacyNotice: null });
    expect(await stored()).toBeNull();
  });

  it("how late and how far ahead customers may book: one of the offered values, and it counts at once", async () => {
    await save({ on: true, services: [{ id: cut, open: true }], privacyNotice: LINK });
    const limits = async () => {
      const offer = await readOnlineOffer(prisma, { slug, serviceIds: [cut], workerId: null });
      return typeof offer === "string" ? offer : offer.limits;
    };
    expect(await limits()).toEqual({ noticeMinutes: 120, horizonDays: 60 });

    for (const [noticeMinutes, horizonDays] of [
      [60, 14],
      [240, 30],
      [1440, 90],
    ]) {
      expect(await save({ noticeMinutes, horizonDays })).toEqual({ status: "saved" });
      expect(await limits()).toEqual({ noticeMinutes, horizonDays });
    }
    for (const other of [
      { noticeMinutes: 0 },
      { noticeMinutes: 90 },
      { horizonDays: 7 },
      { horizonDays: 365 },
    ]) {
      expect(await codeOf(save(other))).toBe("bad_profile");
    }
    expect(await getOnlineSettings(prisma, olga)).toMatchObject({ noticeMinutes: 1440, horizonDays: 90 });
  });

  it("while the page is on, the notice and the phone can be changed but not emptied", async () => {
    await save({ on: true, services: [{ id: cut, open: true }], privacyNotice: LINK });
    expect(await save({ privacyNotice: null })).toEqual({ status: "missing", missing: ["privacyNotice"] });
    expect(await save({ privacyNotice: TEXT })).toEqual({ status: "saved" });

    const phone = async (value: string) => {
      const {
        slug: _slug,
        timeZone: _zone,
        callPagePath: _path,
        updatedAt,
        ...fields
      } = await getBusinessSettings(prisma, olga);
      const input = { ...fields, phone: value, expectedUpdatedAt: updatedAt, confirm: false };
      return codeOf(updateBusinessSettings(prisma, olga, input, NOW));
    };
    expect(await phone(" ")).toBe("bad_profile");
    expect(await phone("040 000 456")).toBe("ok");
    expect(await getOnlineSettings(prisma, olga)).toMatchObject({
      on: true,
      phone: "040 000 456",
      privacyNotice: TEXT,
    });
  });

  it("the profile shows the page to call only while the booking page is off", async () => {
    expect((await getBusinessSettings(prisma, olga)).callPagePath).toBe(`/poklicite/${slug}`);
    await save({ on: true, services: [{ id: cut, open: true }], privacyNotice: LINK });
    expect((await getBusinessSettings(prisma, olga)).callPagePath).toBeNull();
  });

  it("a stale form, and a service or worker that is gone or another salon's, change nothing", async () => {
    const stale = await form({ services: [{ id: cut, open: true }] });
    await save({ workers: [{ memberId: ana, online: false }] });
    expect(await codeOf(updateOnlineSettings(prisma, olga, stale))).toBe("settings_changed");

    const other = { olga, cut, ana };
    olga = await realUser("Irena");
    ({ businessId } = await createBusiness(prisma, {
      ownerUserId: olga,
      name: "Drug salon",
      slug: `salon-other-${seq}-${RUN}`,
      templateId: "hair-salon",
      phone: "040 000 456",
    }));
    await addLoginMember(prisma, businessId, await realUser("Maja"), FlowkoBusinessRole.WORKER);
    expect(await codeOf(save({ services: [{ id: other.cut, open: true }] }))).toBe("settings_changed");
    expect(await codeOf(save({ workers: [{ memberId: other.ana, online: true }] }))).toBe("settings_changed");
    expect(await getOnlineSettings(prisma, other.olga)).toMatchObject({
      services: [{ open: false }, { open: false }],
      workers: [{ online: true }, { online: false }],
    });
  });

  it("two saves of one form at once: one is saved, the other hears that the settings changed", async () => {
    const input = await form({ services: [{ id: cut, open: true }] });
    const codes = await Promise.all([
      codeOf(updateOnlineSettings(prisma, olga, input)),
      codeOf(updateOnlineSettings(prisma, olga, input)),
    ]);
    expect(codes.sort()).toEqual(["ok", "settings_changed"]);
  });

  it("the salon still books a worker who is not online", async () => {
    await save({
      on: true,
      services: [{ id: cut, open: true }],
      workers: [{ memberId: ana, online: false }],
      privacyNotice: LINK,
    });
    await setUsualWeek(prisma, olga, { memberId: ana, usualWeek: WEEK, confirmOutsideOpening: false });
    const result = await createBusinessBooking(
      prisma,
      olga,
      {
        workerMemberId: ana,
        serviceIds: [cut],
        start: new Date(wallClockToMs("2027-01-15", "13:00", "Europe/Ljubljana")),
        customer: { name: "Katja Novak", phone: "041 123 456", email: null },
        confirmOverride: false,
      },
      NOW,
      { googleBusy: async () => ({ busy: [], unavailable: false }), sendMails: false }
    );
    expect(result.status).toBe("created");
  });
});
