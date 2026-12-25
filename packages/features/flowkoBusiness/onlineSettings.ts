// Flowko U41: the owner's settings of the booking page („Spletne rezervacije“): the page's switch, which services are
// open on it and which workers a customer can choose there. For the owner of a team and as long as the page is on
// (bookedByTheBusiness), else forbidden. Everything can be prepared while the page is off. A save is one transaction
// under the business row lock and writes all of it or nothing: with the page on it needs a phone number and one open
// service that an online worker does, otherwise the answer names what is missing (the page would show an empty list or
// send people to no number). Staff see and book everybody regardless of these choices. Server only.
import { storedPriceCents } from "@calcom/lib/flowkoBusiness/price";
import { serviceStepsSchema } from "@calcom/lib/flowkoBusiness/schemas";
import { totalMinutes } from "@calcom/lib/flowkoSalon";
import type { Prisma } from "@calcom/prisma/client";
import { FlowkoBusinessRole, FlowkoMemberStatus } from "@calcom/prisma/enums";
import { mayManageBusiness, requireBusinessAccess } from "./access";
import { type FlowkoDb, withFlowkoTx } from "./db";
import { FlowkoBusinessError } from "./errors";
import { bookedByTheBusiness, bookedByTheBusinessSelect } from "./mirror";
import { salonMailAddress } from "./salonMail";

export type OnlineSettingsService = {
  id: number;
  name: string;
  category: string | null;
  minutes: number;
  priceCents: number | null;
  open: boolean;
};
export type OnlineSettingsWorker = { memberId: number; displayName: string; online: boolean };
export type OnlineSettingsView = {
  slug: string;
  on: boolean;
  phone: string | null;
  services: OnlineSettingsService[];
  /** The ACTIVE owner and workers, with and without a login. */
  workers: OnlineSettingsWorker[];
  /** The mail to the salon for a new online visit, and the address it goes to (null = nobody can get it). */
  visitEmail: boolean;
  visitEmailTo: string | null;
  /** The form sends it back as expectedUpdatedAt. */
  updatedAt: Date;
};

export type UpdateOnlineSettingsInput = {
  on: boolean;
  /** The rows of the form; a service or worker that is not listed stays as it is. */
  services: { id: number; open: boolean }[];
  workers: { memberId: number; online: boolean }[];
  visitEmail: boolean;
  /** updatedAt of the settings the form loaded; another value stored = settings_changed. */
  expectedUpdatedAt: Date;
};
/** What the page cannot be on without. */
export type OnlinePageNeed = "phone" | "service";
export type UpdateOnlineSettingsResult =
  | { status: "saved" }
  | { status: "missing"; missing: OnlinePageNeed[] };

const businessSelect = {
  id: true,
  slug: true,
  phone: true,
  email: true,
  onlineVisitEmail: true,
  updatedAt: true,
  ...bookedByTheBusinessSelect,
} satisfies Prisma.FlowkoBusinessSelect;

/** The business of an ACTIVE owner whose customers are booked through the business, else forbidden. */
async function requireOnlineBusiness(db: FlowkoDb, userId: number) {
  const access = await requireBusinessAccess(db, userId);
  if (!mayManageBusiness(access)) throw new FlowkoBusinessError("forbidden");
  const business = await db.flowkoBusiness.findUnique({
    where: { id: access.businessId },
    select: businessSelect,
  });
  if (!business || !bookedByTheBusiness(business)) throw new FlowkoBusinessError("forbidden");
  return business;
}

/** The services that can be opened (stored steps are readable) and the workers, both in the salon's order. */
async function readChoices(db: FlowkoDb, businessId: number) {
  const services = await db.flowkoService.findMany({
    where: { businessId },
    select: {
      id: true,
      name: true,
      category: true,
      steps: true,
      priceCents: true,
      openOnline: true,
      workers: { select: { memberId: true } },
    },
    orderBy: [{ position: "asc" }, { id: "asc" }],
  });
  const workers = await db.flowkoBusinessMember.findMany({
    where: {
      businessId,
      role: { in: [FlowkoBusinessRole.OWNER, FlowkoBusinessRole.WORKER] },
      status: FlowkoMemberStatus.ACTIVE,
    },
    select: { id: true, displayName: true, online: true },
    orderBy: [{ position: "asc" }, { id: "asc" }],
  });
  return {
    services: services.flatMap((row) => {
      const steps = serviceStepsSchema.safeParse(row.steps);
      if (!steps.success) return [];
      return [
        {
          id: row.id,
          name: row.name,
          category: row.category,
          minutes: totalMinutes(steps.data),
          priceCents: storedPriceCents(row.priceCents),
          open: row.openOnline,
          workerIds: row.workers.map((worker) => worker.memberId),
        },
      ];
    }),
    workers: workers.map((row) => ({
      memberId: row.id,
      displayName: row.displayName,
      online: row.online,
    })),
  };
}

export async function getOnlineSettings(db: FlowkoDb, userId: number): Promise<OnlineSettingsView> {
  const business = await requireOnlineBusiness(db, userId);
  const { services, workers } = await readChoices(db, business.id);
  return {
    slug: business.slug,
    on: business.onlinePageOn,
    phone: business.phone?.trim() || null,
    services: services.map(({ workerIds: _workerIds, ...service }) => service),
    workers,
    visitEmail: business.onlineVisitEmail,
    visitEmailTo: (await salonMailAddress(db, business))?.address ?? null,
    updatedAt: business.updatedAt,
  };
}

/** The stored values with the form's rows on top; a row the salon does not have (any more) is settings_changed. */
function withChanges<T>(stored: Map<number, T>, changes: [number, T][]): Map<number, T> {
  if (changes.some(([id]) => !stored.has(id))) throw new FlowkoBusinessError("settings_changed");
  return new Map([...stored, ...changes]);
}

const idsWith = (values: Map<number, boolean>, wanted: boolean): number[] =>
  Array.from(values)
    .filter(([, value]) => value === wanted)
    .map(([id]) => id);

export async function updateOnlineSettings(
  db: FlowkoDb,
  actorUserId: number,
  input: UpdateOnlineSettingsInput
): Promise<UpdateOnlineSettingsResult> {
  const { id: businessId } = await requireOnlineBusiness(db, actorUserId);

  return withFlowkoTx(db, async (tx) => {
    await tx.$executeRaw`SELECT 1 FROM "FlowkoBusiness" WHERE "id" = ${businessId} FOR UPDATE`;
    const stored = await requireOnlineBusiness(tx, actorUserId);
    if (stored.updatedAt.getTime() !== input.expectedUpdatedAt.getTime()) {
      throw new FlowkoBusinessError("settings_changed");
    }

    const { services, workers } = await readChoices(tx, businessId);
    const open = withChanges(
      new Map(services.map((s) => [s.id, s.open])),
      input.services.map((s) => [s.id, s.open])
    );
    const online = withChanges(
      new Map(workers.map((w) => [w.memberId, w.online])),
      input.workers.map((w) => [w.memberId, w.online])
    );
    if (input.on) {
      const missing: OnlinePageNeed[] = [];
      if (!stored.phone?.trim()) missing.push("phone");
      if (!services.some((s) => open.get(s.id) && s.workerIds.some((id) => online.get(id)))) {
        missing.push("service");
      }
      if (missing.length > 0) return { status: "missing", missing };
    }

    for (const value of [true, false]) {
      await tx.flowkoService.updateMany({
        where: { businessId, id: { in: idsWith(open, value) }, openOnline: !value },
        data: { openOnline: value },
      });
      await tx.flowkoBusinessMember.updateMany({
        where: { businessId, id: { in: idsWith(online, value) }, online: !value },
        data: { online: value },
      });
    }
    await tx.flowkoBusiness.update({
      where: { id: businessId },
      data: {
        onlinePageOn: input.on,
        onlineVisitEmail: input.visitEmail,
        // Always after the stored value, so a form that holds the old stamp is told that the settings changed.
        updatedAt: new Date(Math.max(Date.now(), stored.updatedAt.getTime() + 1)),
      },
      select: { id: true },
    });
    return { status: "saved" };
  });
}
