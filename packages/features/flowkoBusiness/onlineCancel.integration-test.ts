// @vitest-environment node
// Flowko U41: a customer's own cancellation on a real Postgres, through the services the page and the calendar use: late or
// in time by the owner's deadline, who gets which mail, and the time that is free again. Online visits are written as rows
// here; saving one has its own tests. Runs only with VITEST_MODE=integration against the throwaway database.
import { wallClockToMs } from "@calcom/lib/flowkoSalon";
import prisma from "@calcom/prisma";
import { FlowkoBusinessRole } from "@calcom/prisma/enums";
import { beforeEach, describe, expect, it } from "vitest";
import { cancelBusinessBooking, cancelBusinessBookingAsCustomer, moveBusinessBooking } from "./bookingChange";
import { createBusinessBooking } from "./bookingWriter";
import { addLoginMember, createBusiness } from "./business";
import { type DeskCancelled, getDeskDay } from "./desk";
import { saveService } from "./services";

const RUN = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const TZ = "Europe/Ljubljana";
const at = (date: string, time: string) => new Date(wallClockToMs(date, time, TZ));
/** A Friday; the visit is at 13:00. */
const DAY = "2027-01-15";
const quiet = { sendMails: false, syncGoogle: async () => undefined };
const HOURS = [{ from: "08:00", to: "20:00" }];
let seq = 0;

async function realUser(name: string): Promise<{ id: number; email: string }> {
  seq += 1;
  const username = `${name.toLowerCase()}${seq}-${RUN}`;
  return prisma.user.create({
    data: { email: `${username}@example.com`, username, name, timeZone: TZ, completedOnboarding: true },
    select: { id: true, email: true },
  });
}

let olga: number;
let ana: number;
let businessId: number;
let anaMemberId: number;
let cut: number;

const settings = (data: { onlinePageOn?: boolean; selfCancelHours?: number }) =>
  prisma.flowkoBusiness.update({ where: { id: businessId }, data, select: { id: true } });

async function visit(time = "13:00"): Promise<{ bookingId: number; uid: string }> {
  const saved = await createBusinessBooking(
    prisma,
    olga,
    {
      workerMemberId: anaMemberId,
      serviceIds: [cut],
      start: at(DAY, time),
      customer: { name: "Katja Zupan", email: "katja@example.com", phone: "041 123 456" },
      confirmOverride: true,
    },
    at("2027-01-04", "08:00"),
    { ...quiet, googleBusy: async () => ({ busy: [], unavailable: false }) }
  );
  if (saved.status !== "created") throw new Error(`not created: ${saved.status}`);
  return saved;
}

/** What the calendar's day says about the cancelled visit. */
async function onTheCalendar(bookingId: number): Promise<DeskCancelled | null | undefined> {
  const day = await getDeskDay(prisma, olga, { date: DAY }, at(DAY, "19:00"), {
    googleBusy: async () => ({ busy: [], unavailable: false }),
  });
  return day.days[0].bookings.find((b) => b.bookingId === bookingId)?.cancelled;
}

const byLink = (uid: string, now: Date, sessionUserId: number | null = null) =>
  cancelBusinessBookingAsCustomer(prisma, { uid, sessionUserId }, now, quiet);

beforeEach(async () => {
  olga = (await realUser("Olga")).id;
  ana = (await realUser("Ana")).id;
  ({ businessId } = await createBusiness(prisma, {
    ownerUserId: olga,
    name: "Salon Lina",
    slug: `salon-cancel-${seq}-${RUN}`,
    templateId: null,
    phone: "040 000 123",
    address: "Lipova ulica 8, Celje",
    openingHours: { mon: HOURS, tue: HOURS, wed: HOURS, thu: HOURS, fri: HOURS, sat: [], sun: [] },
  }));
  anaMemberId = (await addLoginMember(prisma, businessId, ana, FlowkoBusinessRole.WORKER)).memberId;
  cut = (
    await saveService(prisma, olga, {
      name: "Striženje",
      category: null,
      steps: [{ kind: "busy", minutes: 45 }],
      priceCents: 2500,
      workerMemberIds: [anaMemberId],
    })
  ).serviceId;
  await settings({ onlinePageOn: true, selfCancelHours: 24 });
});

describe("late or in time (U41)", () => {
  it("a customer's cancellation is late once less than the deadline is left, and stays late when the deadline changes", async () => {
    const [late, inTime] = [await visit("13:00"), await visit("14:00")];
    await byLink(late.uid, at("2027-01-14", "13:01"));
    await byLink(inTime.uid, at("2027-01-14", "14:00"));
    const expected = [
      { by: "customer", at: expect.any(String), late: true },
      { by: "customer", at: expect.any(String) },
    ];
    expect([await onTheCalendar(late.bookingId), await onTheCalendar(inTime.bookingId)]).toEqual(expected);

    await settings({ selfCancelHours: 2 });
    expect(await onTheCalendar(late.bookingId)).toEqual(expected[0]);
    await settings({ selfCancelHours: 48 });
    expect(await onTheCalendar(inTime.bookingId)).toEqual(expected[1]);
  });

  it("nobody is late while the page is off, and a cancellation by the business never is", async () => {
    const minutesBefore = at(DAY, "12:50");
    const [byStaff, bySignedIn, pageOff] = [await visit("13:00"), await visit("14:00"), await visit("15:00")];
    const desk = { by: "desk", at: expect.any(String) };

    await cancelBusinessBooking(prisma, olga, { bookingId: byStaff.bookingId }, minutesBefore, quiet);
    await byLink(bySignedIn.uid, minutesBefore, ana);
    expect(await onTheCalendar(byStaff.bookingId)).toEqual(desk);
    expect(await onTheCalendar(bySignedIn.bookingId)).toEqual(desk);

    await settings({ onlinePageOn: false });
    await byLink(pageOff.uid, minutesBefore);
    expect(await onTheCalendar(pageOff.bookingId)).toEqual({ by: "customer", at: expect.any(String) });
  });

  it("late is counted from the time the visit has now, not from the one it was moved from", async () => {
    const { bookingId, uid } = await visit("13:00");
    const moved = await moveBusinessBooking(
      prisma,
      olga,
      { bookingId, start: at("2027-01-18", "13:00"), confirmOverride: true },
      at("2027-01-04", "08:00"),
      { ...quiet, googleBusy: async () => ({ busy: [], unavailable: false }) }
    );
    expect(moved.status).toBe("moved");
    await byLink(uid, at(DAY, "12:00"));
    const actions = await prisma.flowkoBookingAction.findMany({
      where: { bookingId, action: "CANCELLED" },
      select: { details: true },
    });
    expect(actions).toEqual([{ details: { by: "customer" } }]);
  });

  it("the link works to the minute of the start, once; two taps at the same moment cancel one time", async () => {
    const started = await visit("13:00");
    await expect(byLink(started.uid, at(DAY, "13:00"))).rejects.toThrow("booking_not_active");
    await byLink(started.uid, at(DAY, "12:59"));
    await expect(byLink(started.uid, at(DAY, "12:59"))).rejects.toThrow("booking_not_active");

    const twice = await visit("15:00");
    const taps = await Promise.allSettled([1, 2].map(() => byLink(twice.uid, at(DAY, "12:00"))));
    expect(taps.map((tap) => tap.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(
      await prisma.flowkoBookingAction.count({ where: { bookingId: twice.bookingId, action: "CANCELLED" } })
    ).toBe(1);
  });
});
