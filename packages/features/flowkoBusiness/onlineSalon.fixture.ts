// Flowko U41: salons for the Postgres tests of online booking: a business with the template's services and 15-minute
// grid, workers with the same hours every day, and bookings as the writer stores them, many at once.
import type { ShiftEntry, WeekHours } from "@calcom/lib/flowkoBusiness/roster";
import { type Ms, placeSteps, type ServiceStep, wallClockToMs } from "@calcom/lib/flowkoSalon";
import prisma from "@calcom/prisma";
import { BookingStatus, FlowkoBusinessRole } from "@calcom/prisma/enums";
import type { GoogleBusy } from "./bookingDay";
import { addLoginMember, createBusiness, createDeskOnlyWorker } from "./business";
import { ensureWorkerMirror } from "./mirror";

export const RUN = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
export const TZ = "Europe/Ljubljana";
export const at = (date: string, time: string): Ms => wallClockToMs(date, time, TZ);
export const iso = (date: string, time: string): string => new Date(at(date, time)).toISOString();
const wallClock = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
export const clock = (ms: Ms | string): string => wallClock.format(new Date(ms));

export const CUT: ServiceStep[] = [{ kind: "busy", minutes: 30 }];
export const COLOUR: ServiceStep[] = [
  { kind: "busy", minutes: 30 },
  { kind: "processing", minutes: 40 },
  { kind: "busy", minutes: 30 },
];

export const everyDay = (hours: ShiftEntry[]): WeekHours => ({
  mon: hours,
  tue: hours,
  wed: hours,
  thu: hours,
  fri: hours,
  sat: hours,
  sun: hours,
});

let seq = 0;
export async function realUser(name: string): Promise<number> {
  seq += 1;
  const username = `${name.toLowerCase()}-${seq}-${RUN}`;
  const user = await prisma.user.create({
    data: { email: `${username}@example.com`, username, name, timeZone: TZ, completedOnboarding: true },
    select: { id: true },
  });
  return user.id;
}

export type Person = { memberId: number; userId: number; eventTypeId: number };
export type Salon = {
  id: number;
  slug: string;
  ownerUserId: number;
  ownerMemberId: number;
  services: { cut: number; colour: number };
};

/** A salon with the template's 15-minute grid, open every day 07:00 to 20:00; its owner has no hours. */
export async function makeSalon(name: string, openHolidays: string[] = []): Promise<Salon> {
  const ownerUserId = await realUser("Olga");
  const slug = `${name.toLowerCase()}-${RUN}`;
  const { businessId, ownerMemberId } = await createBusiness(prisma, {
    ownerUserId,
    name: `${name} ${RUN}`,
    slug,
    phone: "040 000 123",
    address: "Lipova ulica 8, Celje",
    templateId: "hair-salon",
    openingHours: everyDay([{ from: "07:00", to: "20:00" }]),
  });
  await prisma.flowkoBusiness.update({ where: { id: businessId }, data: { openHolidays } });
  const services = await prisma.flowkoService.findMany({
    where: { businessId },
    select: { id: true, name: true },
  });
  const idOf = (service: string) => {
    const found = services.find((s) => s.name === service);
    if (!found) throw new Error(`fixture: service ${service} missing`);
    return found.id;
  };
  return {
    id: businessId,
    slug,
    ownerUserId,
    ownerMemberId,
    services: { cut: idOf("Moško striženje"), colour: idOf("Barvanje") },
  };
}

/** A worker of the salon who does both services, with these hours every day. */
export async function addWorker(
  salon: Salon,
  name: string,
  hours: ShiftEntry[],
  opts: { login?: boolean } = {}
): Promise<Person> {
  let userId: number;
  let memberId: number;
  if (opts.login === false) {
    ({ userId, memberId } = await createDeskOnlyWorker(prisma, salon.id, name));
  } else {
    userId = await realUser(name);
    ({ memberId } = await addLoginMember(prisma, salon.id, userId, FlowkoBusinessRole.WORKER));
  }
  await prisma.flowkoBusinessMember.update({
    where: { id: memberId },
    data: { usualWeek: everyDay(hours) },
  });
  await prisma.flowkoServiceWorker.createMany({
    data: [salon.services.cut, salon.services.colour].map((serviceId) => ({ serviceId, memberId })),
  });
  const mirror = await prisma.$transaction((tx) => ensureWorkerMirror(tx, memberId));
  return { memberId, userId, eventTypeId: mirror.eventTypeId };
}

export type Placed = { person: Person; start: Ms; steps: ServiceStep[]; notOnCalendar?: boolean };

/**
 * Bookings as the writer stores them, many at once; `notOnCalendar` = Cal's own booking of that person. Their ids, in the
 * same order.
 */
export async function place(visits: Placed[]): Promise<number[]> {
  const rows = visits.map((visit) => {
    seq += 1;
    const placed = placeSteps(visit.start, visit.steps);
    return { visit, placed, uid: `online-${seq}-${RUN}`, end: placed[placed.length - 1].end };
  });
  await prisma.booking.createMany({
    data: rows.map(({ visit, uid, end }) => ({
      uid,
      title: "Termin",
      startTime: new Date(visit.start),
      endTime: new Date(end),
      status: BookingStatus.ACCEPTED,
      userId: visit.person.userId,
      eventTypeId: visit.notOnCalendar ? null : visit.person.eventTypeId,
    })),
  });
  const saved = await prisma.booking.findMany({
    where: { uid: { in: rows.map((row) => row.uid) } },
    select: { id: true, uid: true },
  });
  const idByUid = new Map(saved.map((booking) => [booking.uid, booking.id]));
  await prisma.flowkoBookingStep.createMany({
    data: rows
      .filter(({ visit }) => !visit.notOnCalendar)
      .flatMap(({ placed, uid }) =>
        placed.map((step) => ({
          bookingId: idByUid.get(uid) ?? 0,
          index: step.index,
          kind: step.kind,
          startTime: new Date(step.start),
          endTime: new Date(step.end),
          serviceName: "Storitev",
        }))
      ),
  });
  return rows.map(({ uid }) => idByUid.get(uid) ?? 0);
}

export const nothingInGoogle = async (): Promise<GoogleBusy> => ({ busy: [], unavailable: false });

/** The booking page is on and both services are open; workers are online from the start, the owner without hours is not. */
export async function openPage(salon: Salon): Promise<void> {
  await prisma.flowkoBusinessMember.update({ where: { id: salon.ownerMemberId }, data: { online: false } });
  await prisma.flowkoBusiness.update({ where: { id: salon.id }, data: { onlinePageOn: true } });
  await prisma.flowkoService.updateMany({
    where: { id: { in: [salon.services.cut, salon.services.colour] } },
    data: { openOnline: true },
  });
}
