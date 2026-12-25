// @vitest-environment node
// Flowko U42: when a customer may move a visit by the link, on a real Postgres. Each condition alone takes the
// possibility away. Google is a stub. Runs only with VITEST_MODE=integration against the throwaway database.
import prisma from "@calcom/prisma";
import type { Prisma } from "@calcom/prisma/client";
import { FlowkoBookingActionKind, FlowkoMemberStatus } from "@calcom/prisma/enums";
import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { cancelBusinessBooking } from "./bookingChange";
import { createBusinessBooking } from "./bookingWriter";
import { answerMoveDay, answerMoveOverview } from "./moveAnswers";
import { saveOnlineVisit } from "./onlineBooking";
import {
  addWorker,
  at,
  iso,
  makeSalon,
  nothingInGoogle,
  openPage,
  type Person,
  type Salon,
  TZ,
} from "./onlineSalon.fixture";
import { visitToMove } from "./visitMove";
import { readVisitPage } from "./visitPage";

const NOW = new Date("2027-02-10T05:00:00Z"); // Wed 06:00 in Ljubljana
/** The visits are on this Tuesday at 13:00; the deadline is 24 hours. */
const DAY = "2027-02-16";
const HOUR_MS = 3_600_000;
const quiet = { googleBusy: nothingInGoogle, sendMails: false, syncGoogle: async () => undefined };

let count = 0;
let salon: Salon;
let ana: Person;

beforeEach(async () => {
  count += 1;
  salon = await makeSalon(`Prestavi${count}`);
  ana = await addWorker(salon, "Ana", [{ from: "08:00", to: "16:00" }]);
  await openPage(salon);
  await settings({ selfCancelHours: 24, onlineNoticeMinutes: 120, onlineHorizonDays: 30 });
});

type Visit = { bookingId: number; uid: string };
const settings = (data: Prisma.FlowkoBusinessUpdateInput) =>
  prisma.flowkoBusiness.update({ where: { id: salon.id }, data, select: { id: true } });
const service = (id: number, data: Prisma.FlowkoServiceUpdateInput) =>
  prisma.flowkoService.update({ where: { id }, data, select: { id: true } });
const member = (data: Prisma.FlowkoBusinessMemberUncheckedUpdateInput) =>
  prisma.flowkoBusinessMember.update({ where: { id: ana.memberId }, data, select: { id: true } });

/** The salon writes a visit down: a haircut and a colour with Ana. */
async function byStaff(serviceIds = [salon.services.cut, salon.services.colour]): Promise<Visit> {
  const saved = await createBusinessBooking(
    prisma,
    salon.ownerUserId,
    {
      workerMemberId: ana.memberId,
      serviceIds,
      start: new Date(at(DAY, "13:00")),
      customer: { name: "Katja Zupan", email: "katja@example.com", phone: "041 222 333" },
      confirmOverride: false,
    },
    NOW,
    quiet
  );
  if (saved.status !== "created") throw new Error(saved.status);
  return saved;
}

/** The customer books a haircut with Ana on the page. */
async function online(): Promise<Visit> {
  const input = {
    slug: salon.slug,
    serviceIds: [salon.services.cut],
    workerId: ana.memberId,
    start: iso(DAY, "13:00"),
    minutes: 30,
    priceCents: null,
    formKey: randomUUID(),
    name: "Marija Novak",
    phone: "040 111 222",
    email: `marija${count}@example.com`,
    website: "",
  };
  const { answer, bookingId } = await saveOnlineVisit(prisma, input, NOW, { googleBusy: nothingInGoogle });
  if (bookingId === null) throw new Error(answer.code);
  return prisma.booking
    .findUniqueOrThrow({ where: { id: bookingId }, select: { uid: true } })
    .then(({ uid }) => ({ bookingId, uid }));
}

/** Can the customer move it? „Vaš termin“ and both reads of the free times have to say the same as the rule. */
async function canMove({ uid }: Visit, now = NOW): Promise<boolean> {
  const can = (await visitToMove(prisma, uid, now)) !== null;
  const page = await readVisitPage(prisma, { uid, sessionUserId: null }, now);
  expect(page?.moveFrom).toBe(can ? iso(DAY, "13:00") : null);
  const asked = { uid, from: iso(DAY, "13:00"), sessionUserId: null };
  const google = { googleBusy: nothingInGoogle };
  const overview = await answerMoveOverview(prisma, asked, now, google);
  const day = await answerMoveDay(prisma, { ...asked, date: DAY }, now, google);
  expect([overview.code, day.code]).toEqual(can ? ["ok", "ok"] : ["changed", "changed"]);
  return can;
}

/** Moves in the visit's history, `hoursAgo` before NOW. */
const moved = ({ bookingId }: Visit, hoursAgo: number[], by: "customer" | "staff" = "customer") =>
  prisma.flowkoBookingAction.createMany({
    data: hoursAgo.map((hours) => ({
      bookingId,
      businessId: salon.id,
      action: FlowkoBookingActionKind.RESCHEDULED,
      actorName: by === "customer" ? "Katja Zupan" : "Olga",
      actorMemberId: by === "customer" ? null : salon.ownerMemberId,
      details: {
        fromStart: iso(DAY, "12:00"),
        toStart: iso(DAY, "13:00"),
        ...(by === "customer" && { by: "customer" }),
      },
      createdAt: new Date(NOW.getTime() - hours * HOUR_MS),
    })),
  });

describe("can this visit be moved by the link now? (U42)", () => {
  it("yes, whoever wrote it down; it is answered with all that a move needs", async () => {
    const visit = await byStaff();
    expect(await visitToMove(prisma, visit.uid, NOW)).toEqual({
      bookingId: visit.bookingId,
      businessId: salon.id,
      timeZone: TZ,
      limits: { noticeMinutes: 120, horizonDays: 30 },
      worker: { memberId: ana.memberId, userId: ana.userId },
      start: at(DAY, "13:00"),
      deadlineHours: 24,
      rows: await prisma.flowkoBookingStep.findMany({
        where: { bookingId: visit.bookingId },
        select: { index: true, kind: true, startTime: true, endTime: true },
        orderBy: { index: "asc" },
      }),
    });
    await cancelBusinessBooking(prisma, salon.ownerUserId, { bookingId: visit.bookingId }, NOW, quiet);
    expect(await canMove(await online())).toBe(true);
  });

  it("inside a transaction it sees what the transaction has written", async () => {
    const visit = await byStaff();
    const inside = await prisma.$transaction(async (tx) => {
      const before = await visitToMove(tx, visit.uid, NOW);
      await tx.flowkoBusiness.update({ where: { id: salon.id }, data: { onlinePageOn: false } });
      return [before !== null, await visitToMove(tx, visit.uid, NOW)];
    });
    expect(inside).toEqual([true, null]);
  });

  it("not without a visit, and not a cancelled one", async () => {
    expect(await visitToMove(prisma, "no-such-visit", NOW)).toBeNull();
    const visit = await byStaff();
    await cancelBusinessBooking(prisma, salon.ownerUserId, { bookingId: visit.bookingId }, NOW, quiet);
    expect(await canMove(visit)).toBe(false);
  });

  it("up to the minute of the deadline, whatever deadline the owner has chosen", async () => {
    const visit = await byStaff();
    expect(await canMove(visit, new Date(at("2027-02-15", "13:00")))).toBe(true);
    expect(await canMove(visit, new Date(at("2027-02-15", "13:01")))).toBe(false);
    await settings({ selfCancelHours: 2 });
    expect(await canMove(visit, new Date(at(DAY, "11:00")))).toBe(true);
    expect(await canMove(visit, new Date(at(DAY, "11:01")))).toBe(false);
    expect(await canMove(visit, new Date(at(DAY, "13:00")))).toBe(false);
  });

  it("only while the booking page is on", async () => {
    const visit = await byStaff();
    await settings({ onlinePageOn: false });
    expect(await canMove(visit)).toBe(false);
  });

  it("only if every one of its services is still there and open online", async () => {
    const visit = await byStaff();
    await service(salon.services.colour, { openOnline: false });
    expect(await canMove(visit)).toBe(false);
    await service(salon.services.colour, { openOnline: true });
    expect(await canMove(visit)).toBe(true);
    await prisma.flowkoService.delete({ where: { id: salon.services.colour } });
    expect(await canMove(visit)).toBe(false);
  });

  it("only if its worker is active, online and does all of it", async () => {
    const visit = await byStaff();
    // Bor does everything and is online; the visit is not his.
    await addWorker(salon, "Bor", [{ from: "08:00", to: "16:00" }]);
    await member({ online: false });
    expect(await canMove(visit)).toBe(false);
    await member({ online: true, status: FlowkoMemberStatus.LOCKED });
    expect(await canMove(visit)).toBe(false);
    await member({ status: FlowkoMemberStatus.ACTIVE });
    expect(await canMove(visit)).toBe(true);
    await prisma.flowkoServiceWorker.deleteMany({
      where: { memberId: ana.memberId, serviceId: salon.services.colour },
    });
    expect(await canMove(visit)).toBe(false);
  });

  it("fewer than 5 moves by the customer within 24 hours; moves by the salon and older ones do not count", async () => {
    const visit = await byStaff();
    await moved(visit, [0, 1, 2, 3], "staff");
    await moved(visit, [24, 25, 100]);
    await moved(visit, [0, 1, 5, 23]);
    expect(await canMove(visit)).toBe(true);
    await moved(visit, [23.9]);
    expect(await canMove(visit)).toBe(false);
    // The oldest of the five is a day old a little later.
    expect(await canMove(visit, new Date(NOW.getTime() + 0.2 * HOUR_MS))).toBe(true);
  });
});
