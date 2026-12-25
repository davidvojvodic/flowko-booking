// @vitest-environment node
// Flowko U40: an owner takes visits on the old public page while working alone, then a second worker joins, then the
// owner is alone again. The public requests, Cal's booking service and the owner's own actions on a real Postgres: as a
// team there are no free times, nothing is saved, moved or asked to move, the visits stay on the calendar untouched and
// can be cancelled; alone again everything works as before. E-mail is the one thing replaced. Runs only with
// VITEST_MODE=integration against the throwaway database.
import { getRegularBookingService } from "@calcom/features/bookings/di/RegularBookingService.container";
import handleCancelBooking from "@calcom/features/bookings/lib/handleCancelBooking";
import { createBusiness } from "@calcom/features/flowkoBusiness/business";
import { getDeskDay } from "@calcom/features/flowkoBusiness/desk";
import { lockMember } from "@calcom/features/flowkoBusiness/lock";
import { addDeskWorker } from "@calcom/features/flowkoBusiness/workers";
import prisma from "@calcom/prisma";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { createCallerFactory } from "../../../trpc";
import { publicViewerRouter } from "../../publicViewer/_router";
import { bookingsRouter } from "../bookings/_router";
import { slotsRouter } from "../slots/_router";

vi.mock("@calcom/emails/email-manager");

const RUN = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const TIME_ZONE = "Europe/Ljubljana";
const SLUG = `posvet-${RUN}`;
const CODE = "flowko_business_booking";
const time = (hhmm: string) => new Date(`1970-01-01T${hhmm}:00Z`);

/** The Tuesday at least two weeks ahead: a working day inside every booking window. */
const DAY = (() => {
  const day = new Date();
  day.setUTCDate(day.getUTCDate() + 14);
  while (day.getUTCDay() !== 2) day.setUTCDate(day.getUTCDate() + 1);
  return day.toISOString().slice(0, 10);
})();
const at = (hhmm: string) => `${DAY}T${hhmm}:00.000Z`;

let olga: number;
let eventTypeId: number;
let toStay: string;
let toCancel: string;

const anonymous = () => createCallerFactory(slotsRouter)({ prisma, req: { cookies: {} } } as never);
const window = { startTime: at("00:00"), endTime: at("23:59"), timeZone: TIME_ZONE };
const freeTimes = async () => {
  const byId = await anonymous().getSchedule({ ...window, eventTypeId });
  const bySlug = await anonymous().getSchedule({
    ...window,
    usernameList: [`olga-${RUN}`],
    eventTypeSlug: SLUG,
  });
  expect(bySlug).toEqual(byId);
  return Object.values(byId.slots).flat().length;
};

/** What a visitor may read about the event type. */
const publicData = () =>
  createCallerFactory(publicViewerRouter)({ prisma, req: { cookies: {} } } as never).event({
    username: `olga-${RUN}`,
    eventSlug: SLUG,
    org: null,
  });

/** What the public booking form sends; `rescheduleUid` when the customer moves a visit. */
async function save(from: string, to: string, rescheduleUid?: string): Promise<{ uid: string }> {
  const bookingData = {
    eventTypeId,
    start: at(from),
    end: at(to),
    timeZone: TIME_ZONE,
    language: "sl",
    metadata: {},
    rescheduleUid,
    responses: { name: "Ana", email: `ana-${RUN}@example.com`, location: { value: "", optionValue: "" } },
  };
  const { uid } = await getRegularBookingService().createBooking({
    bookingData,
    bookingMeta: { userId: -1 },
  });
  return { uid: String(uid) };
}

async function askForANewTime(bookingUid: string) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: olga } });
  const ctx = { prisma, user, session: { user: { id: olga }, upId: `usr-${olga}` } };
  return createCallerFactory(bookingsRouter)(ctx as never).requestReschedule({ bookingUid });
}

const cancelAsCustomer = (uid: string) =>
  handleCancelBooking({ bookingData: { uid, cancellationReason: "Ne morem" }, userId: -1 });

/** Every visit of Olga, whole, as the database has it. */
const visitsOfOlga = () =>
  prisma.booking.findMany({
    where: { userId: olga },
    include: { attendees: true },
    orderBy: { id: "asc" },
  });
const statusOf = async (uid: string) => (await prisma.booking.findUniqueOrThrow({ where: { uid } })).status;

/** What Olga's column on the salon's calendar holds that day beside the salon's own bookings. */
async function onTheCalendar() {
  const noGoogle = { googleBusy: async () => ({ busy: [], unavailable: false }) };
  const { days } = await getDeskDay(prisma, olga, { date: DAY }, new Date(), noGoogle);
  const mine = days[0].columns.find((column) => column.isMe);
  return mine?.otherBusy.map(({ start, end }) => [
    new Date(start).toISOString(),
    new Date(end).toISOString(),
  ]);
}

beforeAll(async () => {
  const user = await prisma.user.create({
    data: {
      email: `olga-${RUN}@example.com`,
      username: `olga-${RUN}`,
      name: "Olga",
      completedOnboarding: true,
      emailVerified: new Date(),
      timeZone: TIME_ZONE,
    },
    select: { id: true },
  });
  olga = user.id;
  await createBusiness(prisma, {
    ownerUserId: olga,
    name: "Salon Olga",
    slug: `salon-old-page-${RUN}`,
    templateId: "hair-salon",
  });
  const hours = await prisma.schedule.create({
    data: {
      userId: olga,
      name: "Delovni čas",
      timeZone: TIME_ZONE,
      availability: {
        create: [{ days: [1, 2, 3, 4, 5], startTime: time("08:00"), endTime: time("18:00") }],
      },
    },
    select: { id: true },
  });
  await prisma.user.update({ where: { id: olga }, data: { defaultScheduleId: hours.id } });
  const eventType = await prisma.eventType.create({
    data: {
      title: "Posvet",
      slug: SLUG,
      length: 30,
      locations: [{ type: "inPerson", address: "Slovenska cesta 1, Ljubljana" }],
      owner: { connect: { id: olga } },
      users: { connect: [{ id: olga }] },
    },
    select: { id: true },
  });
  eventTypeId = eventType.id;
});

describe("the owner's old public page, before, during and after a team (U40)", () => {
  it("alone: the page has free times, saves a visit, moves it, and the owner may ask for a new time", async () => {
    expect(await freeTimes()).toBeGreaterThan(0);
    expect(await publicData()).toMatchObject({ slug: SLUG, title: "Posvet" });
    const first = await save("08:00", "08:30");
    toStay = (await save("09:00", "09:30", first.uid)).uid;
    expect(await statusOf(first.uid)).toBe("CANCELLED");
    toCancel = (await save("10:00", "10:30")).uid;

    const asked = await save("11:00", "11:30");
    await askForANewTime(asked.uid);
    expect(await statusOf(asked.uid)).toBe("CANCELLED");

    expect(await onTheCalendar()).toEqual([
      [at("09:00"), at("09:30")],
      [at("10:00"), at("10:30")],
    ]);
  });

  it("as a team: no free times, nothing is saved or moved, the visits stay, cancelling works; alone again as before", async () => {
    const before = await visitsOfOlga();
    const { memberId } = await addDeskWorker(prisma, olga, { displayName: "Cene" });

    await expect(freeTimes()).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(await publicData()).toBeNull();
    await expect(save("12:00", "12:30")).rejects.toMatchObject({ statusCode: 400, message: CODE });
    await expect(save("12:00", "12:30", toStay)).rejects.toMatchObject({ statusCode: 400, message: CODE });
    await expect(askForANewTime(toStay)).rejects.toMatchObject({ code: "FORBIDDEN", message: CODE });
    expect(await visitsOfOlga()).toEqual(before);
    expect(await onTheCalendar()).toEqual([
      [at("09:00"), at("09:30")],
      [at("10:00"), at("10:30")],
    ]);

    expect(await cancelAsCustomer(toCancel)).toMatchObject({ success: true });
    expect(await statusOf(toCancel)).toBe("CANCELLED");
    expect(await onTheCalendar()).toEqual([[at("09:00"), at("09:30")]]);

    await lockMember({ db: prisma, disconnectGoogle: async () => "none" }, olga, memberId, new Date());
    expect(await freeTimes()).toBeGreaterThan(0);
    expect(await publicData()).toMatchObject({ slug: SLUG });
    const moved = await save("12:00", "12:30", toStay);
    expect(await statusOf(toStay)).toBe("CANCELLED");
    await askForANewTime(moved.uid);
    expect(await statusOf(moved.uid)).toBe("CANCELLED");
  });
});
