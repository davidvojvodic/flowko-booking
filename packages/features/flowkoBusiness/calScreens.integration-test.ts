// @vitest-environment node
// Flowko U40: the one rule that decides whether Cal's own screens (event types, availability, out of office) are
// closed for a person, on a real Postgres and through the services that change who works in a business: the desk-only
// worker, the invite, lock and unlock. Runs only with VITEST_MODE=integration against the throwaway database.
// Flowko U41: and through the switch of the booking page, which keeps them closed for an owner alone.
import prisma from "@calcom/prisma";
import { FlowkoBusinessRole } from "@calcom/prisma/enums";
import { describe, expect, it, vi } from "vitest";
import { addLoginMember, addStaffWithoutLogin, createBusiness } from "./business";
import { createInvite, type InviteDeps } from "./invites";
import { lockMember, unlockMember } from "./lock";
import { calScreensClosedFor } from "./mirror";
import { addDeskWorker } from "./workers";

const RUN = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const NOW = new Date("2026-12-28T08:00:00Z");
let seq = 0;

async function realUser(name: string): Promise<number> {
  seq += 1;
  const username = `${name.toLowerCase()}${seq}-${RUN}`;
  const user = await prisma.user.create({
    data: { email: `${username}@example.com`, username, name, completedOnboarding: true },
    select: { id: true },
  });
  return user.id;
}

async function ownerAlone(): Promise<{ owner: number; businessId: number; slug: string }> {
  const owner = await realUser("Olga");
  const slug = `salon-cal-${seq}-${RUN}`;
  const { businessId } = await createBusiness(prisma, {
    ownerUserId: owner,
    name: `Salon ${slug}`,
    slug,
    templateId: "hair-salon",
  });
  return { owner, businessId, slug };
}

const lockDeps = { db: prisma, disconnectGoogle: async () => "none" as const };

describe("calScreensClosedFor on Postgres (U40)", () => {
  it("an owner who works alone keeps the screens, also with reception and an open invite for a worker", async () => {
    const { owner, businessId } = await ownerAlone();
    expect(await calScreensClosedFor(prisma, owner)).toBeNull();

    await addLoginMember(prisma, businessId, await realUser("Rok"), FlowkoBusinessRole.STAFF);
    await addStaffWithoutLogin(prisma, businessId, "Recepcija");
    const inviteDeps: InviteDeps = {
      db: prisma,
      baseUrl: "http://localhost:3000",
      sendInvite: vi.fn(async () => "sent" as const),
    };
    await createInvite(
      inviteDeps,
      owner,
      { kind: "new", name: "Ana", email: `ana-invite-${RUN}@example.com`, role: "WORKER" },
      NOW
    );

    expect(await calScreensClosedFor(prisma, owner)).toBeNull();
  });

  it("a second worker closes them for the owner, with or without a login", async () => {
    const withLogin = await ownerAlone();
    await addLoginMember(prisma, withLogin.businessId, await realUser("Ana"), FlowkoBusinessRole.WORKER);
    expect(await calScreensClosedFor(prisma, withLogin.owner)).toEqual({ businessSlug: withLogin.slug });

    const deskOnly = await ownerAlone();
    await addDeskWorker(prisma, deskOnly.owner, { displayName: "Cene" });
    expect(await calScreensClosedFor(prisma, deskOnly.owner)).toEqual({ businessSlug: deskOnly.slug });
  });

  it("a locked colleague does not count: the last lock opens the screens, the unlock closes them", async () => {
    const { owner, businessId, slug } = await ownerAlone();
    const ana = await addLoginMember(prisma, businessId, await realUser("Ana"), FlowkoBusinessRole.WORKER);
    const cene = await addDeskWorker(prisma, owner, { displayName: "Cene" });

    await lockMember(lockDeps, owner, ana.memberId, NOW);
    expect(await calScreensClosedFor(prisma, owner)).toEqual({ businessSlug: slug });

    await lockMember(lockDeps, owner, cene.memberId, NOW);
    expect(await calScreensClosedFor(prisma, owner)).toBeNull();

    await unlockMember(prisma, owner, ana.memberId, NOW);
    expect(await calScreensClosedFor(prisma, owner)).toEqual({ businessSlug: slug });
  });

  it("with the booking page on they stay closed when one worker is left, until the page is off (U41)", async () => {
    const { owner, businessId, slug } = await ownerAlone();
    const ana = await addLoginMember(prisma, businessId, await realUser("Ana"), FlowkoBusinessRole.WORKER);
    const page = (onlinePageOn: boolean) =>
      prisma.flowkoBusiness.update({
        where: { id: businessId },
        data: { onlinePageOn },
        select: { id: true },
      });
    await page(true);
    await lockMember(lockDeps, owner, ana.memberId, NOW);
    expect(await calScreensClosedFor(prisma, owner)).toEqual({ businessSlug: slug });

    await page(false);
    expect(await calScreensClosedFor(prisma, owner)).toBeNull();
  });

  it("a worker and reception have them closed in any status, however many people work there", async () => {
    const { owner, businessId, slug } = await ownerAlone();
    const rok = await realUser("Rok");
    await addLoginMember(prisma, businessId, rok, FlowkoBusinessRole.STAFF);
    expect(await calScreensClosedFor(prisma, rok)).toEqual({ businessSlug: slug });

    const ana = await realUser("Ana");
    const { memberId } = await addLoginMember(prisma, businessId, ana, FlowkoBusinessRole.WORKER);
    expect(await calScreensClosedFor(prisma, ana)).toEqual({ businessSlug: slug });
    await lockMember(lockDeps, owner, memberId, NOW);
    expect(await calScreensClosedFor(prisma, ana)).toEqual({ businessSlug: slug });
  });

  it("another business's workers do not count, and a person in no business has the screens", async () => {
    const alone = await ownerAlone();
    const team = await ownerAlone();
    await addDeskWorker(prisma, team.owner, { displayName: "Cene" });

    expect(await calScreensClosedFor(prisma, alone.owner)).toBeNull();
    expect(await calScreensClosedFor(prisma, await realUser("Tujec"))).toBeNull();
  });
});
