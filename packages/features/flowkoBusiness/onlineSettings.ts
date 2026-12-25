// Flowko U41: the owner's settings of the booking page („Spletne rezervacije“): the page's switch, which services are
// open on it, which workers a customer can choose there, how late and how far ahead customers may book, the deadline for
// cancelling and the salon's privacy notice. For the owner of a team and as long as the page is on (bookedByTheBusiness),
// else forbidden. Everything can be prepared while the page is off. A save is one transaction under the business row lock
// and writes all of it or nothing: with the page on it needs a phone number, one open service that an online worker does
// and a privacy notice, otherwise the answer names what is missing (the page would send people to no number, show an
// empty list or not say who gets their details). Staff see and book everybody regardless of these choices. Server only.
import { ONLINE_HORIZON_DAYS, ONLINE_NOTICE_MINUTES } from "@calcom/lib/flowkoBusiness/online";
import type { CancelHours } from "@calcom/lib/flowkoBusiness/onlineCancel";
import { storedPriceCents } from "@calcom/lib/flowkoBusiness/price";
import { type PrivacyNotice, privacyNoticeSchema } from "@calcom/lib/flowkoBusiness/privacyNotice";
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
  privacyNotice: PrivacyNotice | null;
  noticeMinutes: number;
  horizonDays: number;
  /** A later cancellation by the customer still counts and is called „Pozna odpoved“. */
  selfCancelHours: number;
  /** The form sends it back as expectedUpdatedAt. */
  updatedAt: Date;
};

export type UpdateOnlineSettingsInput = {
  on: boolean;
  /** The rows of the form; a service or worker that is not listed stays as it is. */
  services: { id: number; open: boolean }[];
  workers: { memberId: number; online: boolean }[];
  visitEmail: boolean;
  /** null = none; a link and a text are never kept beside each other. */
  privacyNotice: PrivacyNotice | null;
  /** One of ONLINE_NOTICE_MINUTES and one of ONLINE_HORIZON_DAYS; the next question for free times uses them. */
  noticeMinutes: number;
  horizonDays: number;
  selfCancelHours: CancelHours;
  /** updatedAt of the settings the form loaded; another value stored = settings_changed. */
  expectedUpdatedAt: Date;
};
/** What the page cannot be on without. */
export type OnlinePageNeed = "phone" | "service" | "privacyNotice";
export type UpdateOnlineSettingsResult =
  | { status: "saved" }
  | { status: "missing"; missing: OnlinePageNeed[] };

const businessSelect = {
  id: true,
  slug: true,
  phone: true,
  email: true,
  onlineVisitEmail: true,
  privacyNoticeUrl: true,
  privacyNoticeText: true,
  onlineNoticeMinutes: true,
  onlineHorizonDays: true,
  selfCancelHours: true,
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

type StoredNotice = { privacyNoticeUrl: string | null; privacyNoticeText: string | null };

function noticeFrom({ privacyNoticeUrl: url, privacyNoticeText: text }: StoredNotice): PrivacyNotice | null {
  if (url !== null) return { kind: "link", url };
  return text === null ? null : { kind: "text", text };
}

function noticeColumns(notice: PrivacyNotice | null): StoredNotice {
  const parsed = privacyNoticeSchema.nullable().safeParse(notice);
  if (!parsed.success) throw new FlowkoBusinessError("bad_profile");
  return {
    privacyNoticeUrl: parsed.data?.kind === "link" ? parsed.data.url : null,
    privacyNoticeText: parsed.data?.kind === "text" ? parsed.data.text : null,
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
    privacyNotice: noticeFrom(business),
    noticeMinutes: business.onlineNoticeMinutes,
    horizonDays: business.onlineHorizonDays,
    selfCancelHours: business.selfCancelHours,
    updatedAt: business.updatedAt,
  };
}

/** The stored values with the form's rows on top; a row the salon does not have (any more) is settings_changed. */
function withChanges<T>(stored: Map<number, T>, changes: [number, T][]): Map<number, T> {
  if (changes.some(([id]) => !stored.has(id))) throw new FlowkoBusinessError("settings_changed");
  return new Map([...Array.from(stored), ...changes]);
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
  const notice = noticeColumns(input.privacyNotice);
  if (
    !ONLINE_NOTICE_MINUTES.includes(input.noticeMinutes) ||
    !ONLINE_HORIZON_DAYS.includes(input.horizonDays)
  ) {
    throw new FlowkoBusinessError("bad_profile");
  }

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
      if (input.privacyNotice === null) missing.push("privacyNotice");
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
        ...notice,
        onlineNoticeMinutes: input.noticeMinutes,
        onlineHorizonDays: input.horizonDays,
        selfCancelHours: input.selfCancelHours,
        // Always after the stored value, so a form that holds the old stamp is told that the settings changed.
        updatedAt: new Date(Math.max(Date.now(), stored.updatedAt.getTime() + 1)),
      },
      select: { id: true },
    });
    return { status: "saved" };
  });
}
