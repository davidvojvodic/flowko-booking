// @vitest-environment node
// Flowko U41: what a visitor gets at /<business> on a real Postgres, through the services that change the business: open
// services with who does them, closed ones by name, the page switched off, and when there is no page at all. Every
// answer is read by a strict list of the allowed fields, so a field added later fails here first. Runs only with
// VITEST_MODE=integration against the throwaway database.
import prisma from "@calcom/prisma";
import { FlowkoBusinessRole } from "@calcom/prisma/enums";
import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { addLoginMember, addStaffWithoutLogin, createBusiness } from "./business";
import { lockMember } from "./lock";
import { onlinePageExists, readOnlinePage, readPrivacyNotice } from "./onlinePage";
import { saveService } from "./services";
import { addDeskWorker } from "./workers";

const RUN = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const NOW = new Date("2026-12-28T08:00:00Z");
let seq = 0;

/** Everything the page may know about a business (spec, "What the public page may know"). */
const salon = z
  .object({ name: z.string(), address: z.string().nullable(), phone: z.string().nullable() })
  .strict();
const service = z
  .object({
    id: z.number(),
    name: z.string(),
    category: z.string().nullable(),
    minutes: z.number(),
    priceCents: z.number().nullable(),
    workerIds: z.array(z.number()),
  })
  .strict();
const allowed = z.union([
  z.object({ on: z.literal(false), salon }).strict(),
  z
    .object({
      on: z.literal(true),
      salon,
      privacyHref: z.string().nullable(),
      cancelHours: z.number(),
      services: z.array(service),
      closedServices: z.array(z.string()),
    })
    .strict(),
]);
const read = async (slug: string) => {
  const page = await readOnlinePage(prisma, slug);
  return page === null ? null : allowed.parse(page);
};

async function realUser(name: string): Promise<number> {
  seq += 1;
  const username = `${name.toLowerCase()}${seq}-${RUN}`;
  const user = await prisma.user.create({
    data: { email: `${username}@example.com`, username, name, completedOnboarding: true },
    select: { id: true },
  });
  return user.id;
}

let olga: number;
let businessId: number;
let slug: string;
let me: { owner: number; ana: number; cene: number };
let ids: Record<"cut" | "color" | "nails" | "massage", number>;

const page = (on: boolean) =>
  prisma.flowkoBusiness.update({
    where: { id: businessId },
    data: { onlinePageOn: on },
    select: { id: true },
  });
const open = (...serviceIds: number[]) =>
  prisma.flowkoService.updateMany({ where: { id: { in: serviceIds } }, data: { openOnline: true } });
const online = (memberId: number, on: boolean) =>
  prisma.flowkoBusinessMember.update({ where: { id: memberId }, data: { online: on }, select: { id: true } });

/** Salon Lina: Olga (owner), Ana (login), Cene (no login) and reception. */
beforeEach(async () => {
  olga = await realUser("Olga");
  slug = `salon-page-${seq}-${RUN}`;
  ({ businessId } = await createBusiness(prisma, {
    ownerUserId: olga,
    name: "Salon Lina",
    slug,
    templateId: null,
    phone: "040 000 123",
    address: "Lipova ulica 8, Celje",
    openingHours: {
      mon: [{ from: "08:00", to: "16:00" }],
      tue: [],
      wed: [],
      thu: [],
      fri: [],
      sat: [],
      sun: [],
    },
  }));
  const ana = await addLoginMember(prisma, businessId, await realUser("Ana"), FlowkoBusinessRole.WORKER);
  const cene = await addDeskWorker(prisma, olga, { displayName: "Cene" });
  await addStaffWithoutLogin(prisma, businessId, "Recepcija");
  const owner = await prisma.flowkoBusinessMember.findUniqueOrThrow({
    where: { userId: olga },
    select: { id: true },
  });
  me = { owner: owner.id, ana: ana.memberId, cene: cene.memberId };
  const busy = (minutes: number) => ({ kind: "busy" as const, minutes });
  const add = async (
    name: string,
    category: string | null,
    steps: { kind: "busy" | "processing"; minutes: number }[],
    priceCents: number | null,
    workerMemberIds: number[]
  ) => (await saveService(prisma, olga, { name, category, steps, priceCents, workerMemberIds })).serviceId;
  ids = {
    cut: await add("Striženje", "Lasje", [busy(45)], 2500, [me.owner, me.ana]),
    color: await add("Barvanje", "Lasje", [busy(30), { kind: "processing", minutes: 45 }, busy(30)], 6000, [
      me.owner,
    ]),
    nails: await add("Manikura", "Nohti", [busy(60)], null, [me.cene]),
    massage: await add("Masaža", null, [busy(30)], 3000, []),
  };
});

describe("readOnlinePage (U41)", () => {
  it("open services with length, waiting time included, price or nothing, and who does them; the others by name", async () => {
    await open(ids.cut, ids.color, ids.nails);
    await page(true);
    expect(await read(slug)).toEqual({
      on: true,
      salon: { name: "Salon Lina", address: "Lipova ulica 8, Celje", phone: "040 000 123" },
      privacyHref: null,
      cancelHours: 24,
      services: [
        {
          id: ids.cut,
          name: "Striženje",
          category: "Lasje",
          minutes: 45,
          priceCents: 2500,
          workerIds: [me.owner, me.ana],
        },
        {
          id: ids.color,
          name: "Barvanje",
          category: "Lasje",
          minutes: 105,
          priceCents: 6000,
          workerIds: [me.owner],
        },
        {
          id: ids.nails,
          name: "Manikura",
          category: "Nohti",
          minutes: 60,
          priceCents: null,
          workerIds: [me.cene],
        },
      ],
      closedServices: ["Masaža"],
    });
  });

  it("a new service starts closed", async () => {
    await open(ids.cut);
    await page(true);
    expect(await read(slug)).toMatchObject({ closedServices: ["Barvanje", "Manikura", "Masaža"] });
  });

  it("a service that no active online worker does counts as closed", async () => {
    await open(ids.cut, ids.color, ids.nails, ids.massage);
    await page(true);
    await online(me.owner, false);
    await lockMember({ db: prisma, disconnectGoogle: async () => "none" as const }, olga, me.cene, NOW);
    const answer = await read(slug);
    expect(answer).toMatchObject({ closedServices: ["Barvanje", "Manikura", "Masaža"] });
    expect(answer?.on === true && answer.services.map((s) => [s.id, s.workerIds])).toEqual([
      [ids.cut, [me.ana]],
    ]);
  });

  it("a service with steps that cannot be read counts as closed", async () => {
    await open(ids.cut, ids.color);
    await page(true);
    await prisma.flowkoService.update({
      where: { id: ids.color },
      data: { steps: [] },
      select: { id: true },
    });
    const answer = await read(slug);
    expect(answer?.on === true && answer.services.map((s) => s.name)).toEqual(["Striženje"]);
    expect(answer).toMatchObject({ closedServices: ["Barvanje", "Manikura", "Masaža"] });
  });

  it("switched off: name, address and phone, nothing about services", async () => {
    await open(ids.cut);
    expect(await read(slug)).toEqual({
      on: false,
      salon: { name: "Salon Lina", address: "Lipova ulica 8, Celje", phone: "040 000 123" },
    });
  });
});

describe("the salon's privacy notice (U41)", () => {
  const notice = (columns: { privacyNoticeUrl: string } | { privacyNoticeText: string }) =>
    prisma.flowkoBusiness.update({
      where: { id: businessId },
      data: { privacyNoticeUrl: null, privacyNoticeText: null, ...columns },
      select: { id: true },
    });

  it("the hours customers are asked to cancel in are the salon's own", async () => {
    await prisma.flowkoBusiness.update({ where: { id: businessId }, data: { selfCancelHours: 48 } });
    await page(true);
    expect(await read(slug)).toMatchObject({ cancelHours: 48 });
  });

  it("a link leads there; there is no page for it here", async () => {
    await notice({ privacyNoticeUrl: "https://salon-lina.si/zasebnost" });
    await page(true);
    expect(await read(slug)).toMatchObject({ privacyHref: "https://salon-lina.si/zasebnost" });
    expect(await readPrivacyNotice(prisma, slug)).toBeNull();
  });

  it("a text has its own page with the salon's name and address, also before the page is switched on", async () => {
    await notice({ privacyNoticeText: "Kdo smo\n\nSalon Lina" });
    expect(await readPrivacyNotice(prisma, slug)).toEqual({
      name: "Salon Lina",
      address: "Lipova ulica 8, Celje",
      text: "Kdo smo\n\nSalon Lina",
    });
    await page(true);
    expect(await read(slug)).toMatchObject({ privacyHref: `/${slug}/zasebnost` });
  });

  it("no notice, an unknown name and a business without a booking page have none", async () => {
    expect(await readPrivacyNotice(prisma, slug)).toBeNull();
    expect(await readPrivacyNotice(prisma, `nobody-${RUN}`)).toBeNull();
    await notice({ privacyNoticeText: "Kdo smo" });
    const lock = { db: prisma, disconnectGoogle: async () => "none" as const };
    for (const memberId of [me.ana, me.cene]) await lockMember(lock, olga, memberId, NOW);
    expect(await readPrivacyNotice(prisma, slug)).toBeNull();
  });
});

describe("whether there is a page (U41)", () => {
  const alone = async () => {
    const lock = { db: prisma, disconnectGoogle: async () => "none" as const };
    await lockMember(lock, olga, me.ana, NOW);
    await lockMember(lock, olga, me.cene, NOW);
  };
  const exists = async () => {
    const [found, answer] = [await onlinePageExists(prisma, slug), await read(slug)];
    expect(answer !== null).toBe(found);
    return found;
  };

  it("no team, page off and no online visit: there is none, as for an unknown name", async () => {
    expect(await exists()).toBe(true);
    await alone();
    expect(await exists()).toBe(false);
    expect(await readOnlinePage(prisma, `nobody-${RUN}`)).toBeNull();
    expect(await onlinePageExists(prisma, `nobody-${RUN}`)).toBe(false);
  });

  it("one worker is left and the page is on: it goes on working", async () => {
    await open(ids.cut);
    await page(true);
    await alone();
    expect(await exists()).toBe(true);
    expect(await read(slug)).toMatchObject({ on: true, services: [{ workerIds: [me.owner] }] });
  });

  it("a customer with an online visit never loses the page", async () => {
    await alone();
    const booking = await prisma.booking.create({
      data: {
        uid: `online-page-${seq}-${RUN}`,
        title: "Visit",
        startTime: new Date("2027-01-15T12:00:00Z"),
        endTime: new Date("2027-01-15T12:45:00Z"),
      },
      select: { id: true },
    });
    await prisma.flowkoOnlineVisit.create({
      data: { bookingId: booking.id, businessId, formKey: randomUUID(), totalPriceCents: 2500 },
    });
    expect(await exists()).toBe(true);
    expect(await read(slug)).toMatchObject({ on: false });
  });
});
