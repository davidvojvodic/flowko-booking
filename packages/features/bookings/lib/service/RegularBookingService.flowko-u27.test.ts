// Flowko U27 (G1): Cal's booking service never writes a business booking. It refuses a worker mirror, an event type
// owned by a worker or staff member of a business, and a reschedule of a business booking, each with HttpError 400
// flowko_business_booking and before any write.
// Flowko U40: the same for the owner of a team (Olga): no new visit on her own event types, and a visit made there
// before the team stays where it is. An owner who works alone (Sonja) books and moves as before.
import prismaMock from "@calcom/testing/lib/__mocks__/prisma";

import { addLoginMember, createBusiness } from "@calcom/features/flowkoBusiness/business";
import type { FlowkoDb } from "@calcom/features/flowkoBusiness/db";
import { ensureWorkerMirror } from "@calcom/features/flowkoBusiness/mirror";
import type { Prisma } from "@calcom/prisma/client";
import { BookingStatus, FlowkoBusinessRole } from "@calcom/prisma/enums";
import {
  createBookingScenario,
  getBooker,
  getDate,
  getGoogleCalendarCredential,
  getOrganizer,
  getScenarioData,
  mockCalendarToHaveNoBusySlots,
  TestData,
} from "@calcom/testing/lib/bookingScenario/bookingScenario";
import { getMockRequestDataForBooking } from "@calcom/testing/lib/bookingScenario/getMockRequestDataForBooking";
import { setupAndTeardown } from "@calcom/testing/lib/bookingScenario/setupAndTeardown";
import { test } from "@calcom/testing/lib/fixtures/fixtures";
import { describe, expect } from "vitest";

import { getNewBookingHandler } from "../handleNewBooking/test/getNewBookingHandler";

const refusal = { statusCode: 400, message: "flowko_business_booking" };

const OLGA = 101; // business owner with a team
const ANA = 102; // worker
const SONJA = 103; // business owner who works alone

const booker = getBooker({ email: "booker@example.com", name: "Booker" });
const bookerResponses = {
  email: booker.email,
  name: booker.name,
  location: { optionValue: "" as const, value: "inPerson" },
};

function user(id: number, name: string) {
  return getOrganizer({
    name,
    email: `${name.toLowerCase()}@example.com`,
    id,
    schedules: [TestData.schedules.IstWorkHours],
    credentials: [getGoogleCalendarCredential()],
    selectedCalendars: [TestData.selectedCalendars.google],
  });
}

const BUSINESS_UID = "flowko-business-booking";
const OLD_VISIT_UID = "olga-visit-from-before-the-team";
const OLD_VISIT_WITHOUT_TYPE_UID = "olga-visit-whose-event-type-is-gone";
const SONJA_UID = "sonja-visit";

/**
 * Olga's event type 1, Ana's own event type 2 and Sonja's event type 3 (ordinary Cal event types) with visits of Olga
 * and Sonja, then business A (owner Olga, worker Ana) with Ana's mirror and one business booking on it, and business B
 * (owner Sonja, nobody else).
 */
async function setUp(): Promise<{ mirrorEventTypeId: number; plus2DateString: string }> {
  const { dateString: plus1DateString } = getDate({ dateIncrement: 1 });
  const { dateString: plus2DateString } = getDate({ dateIncrement: 2 });
  await createBookingScenario(
    getScenarioData({
      eventTypes: [
        {
          id: 1,
          slotInterval: 30,
          length: 30,
          userId: OLGA,
          locations: [{ type: "inPerson", address: "Ljubljana" }],
          users: [{ id: OLGA }],
        },
        {
          id: 2,
          slotInterval: 30,
          length: 30,
          userId: ANA,
          locations: [{ type: "inPerson", address: "Ljubljana" }],
          users: [{ id: ANA }],
        },
        {
          id: 3,
          slotInterval: 30,
          length: 30,
          userId: SONJA,
          locations: [{ type: "inPerson", address: "Ljubljana" }],
          users: [{ id: SONJA }],
        },
      ],
      bookings: [
        {
          uid: OLD_VISIT_UID,
          eventTypeId: 1,
          userId: OLGA,
          status: BookingStatus.ACCEPTED,
          startTime: `${plus1DateString}T05:00:00.000Z`,
          endTime: `${plus1DateString}T05:30:00.000Z`,
        },
        {
          uid: SONJA_UID,
          eventTypeId: 3,
          userId: SONJA,
          status: BookingStatus.ACCEPTED,
          startTime: `${plus1DateString}T05:00:00.000Z`,
          endTime: `${plus1DateString}T05:30:00.000Z`,
        },
      ],
      organizer: user(OLGA, "Olga"),
      usersApartFromOrganizer: [user(ANA, "Ana"), user(SONJA, "Sonja")],
      apps: [TestData.apps["google-calendar"]],
    })
  );

  const db = prismaMock as unknown as FlowkoDb;
  const created = await createBusiness(db, {
    ownerUserId: OLGA,
    name: "Salon A",
    slug: "salon-a",
    templateId: "hair-salon",
  });
  // Prismock does not apply @default([]) to scalar lists (test-only).
  await prismaMock.flowkoBusiness.update({ where: { id: created.businessId }, data: { openHolidays: [] } });
  const ana = await addLoginMember(db, created.businessId, ANA, FlowkoBusinessRole.WORKER);
  const mirror = await ensureWorkerMirror(prismaMock as unknown as Prisma.TransactionClient, ana.memberId);
  await prismaMock.booking.create({
    data: {
      uid: BUSINESS_UID,
      title: "Salon A",
      startTime: new Date(`${plus1DateString}T07:00:00.000Z`),
      endTime: new Date(`${plus1DateString}T07:30:00.000Z`),
      eventTypeId: mirror.eventTypeId,
      userId: ANA,
      status: BookingStatus.ACCEPTED,
    },
  });
  await prismaMock.booking.create({
    data: {
      uid: OLD_VISIT_WITHOUT_TYPE_UID,
      title: "Posvet",
      startTime: new Date(`${plus1DateString}T08:00:00.000Z`),
      endTime: new Date(`${plus1DateString}T08:30:00.000Z`),
      eventTypeId: null,
      userId: OLGA,
      status: BookingStatus.ACCEPTED,
    },
  });
  const alone = await createBusiness(db, {
    ownerUserId: SONJA,
    name: "Salon Sonja",
    slug: "salon-sonja",
    templateId: "hair-salon",
  });
  await prismaMock.flowkoBusiness.update({ where: { id: alone.businessId }, data: { openHolidays: [] } });
  return { mirrorEventTypeId: mirror.eventTypeId, plus2DateString };
}

async function bookingCount(): Promise<number> {
  return prismaMock.booking.count();
}

async function statusOf(uid: string) {
  return (await prismaMock.booking.findUnique({ where: { uid }, select: { status: true } }))?.status;
}

describe("RegularBookingService refuses business bookings (Flowko U27 G1)", () => {
  setupAndTeardown();

  test("refuses a booking of a worker mirror, writes nothing", async () => {
    const handleNewBooking = getNewBookingHandler();
    const { mirrorEventTypeId } = await setUp();
    const before = await bookingCount();

    await expect(
      handleNewBooking({
        bookingData: getMockRequestDataForBooking({
          data: { eventTypeId: mirrorEventTypeId, responses: bookerResponses },
        }),
      })
    ).rejects.toMatchObject(refusal);

    expect(await bookingCount()).toBe(before);
  });

  test("refuses a booking of a worker's or a team owner's own event type, signed in or not", async () => {
    const handleNewBooking = getNewBookingHandler();
    await setUp();
    const before = await bookingCount();

    for (const eventTypeId of [1, 2]) {
      for (const userId of [undefined, OLGA, ANA]) {
        await expect(
          handleNewBooking({
            bookingData: getMockRequestDataForBooking({ data: { eventTypeId, responses: bookerResponses } }),
            userId,
          })
        ).rejects.toMatchObject(refusal);
      }
    }

    expect(await bookingCount()).toBe(before);
  });

  // Event type 3 is open (Sonja works alone), so here only the visit that is moved can be the reason.
  test.each([
    ["a business booking", BUSINESS_UID, 3],
    ["a team owner's visit from before the team", OLD_VISIT_UID, 1],
    ["the same visit through another person's event type", OLD_VISIT_UID, 3],
    ["such a visit whose event type is gone", OLD_VISIT_WITHOUT_TYPE_UID, 3],
  ])("refuses to move %s, and it stays", async (_name, rescheduleUid, eventTypeId) => {
    const handleNewBooking = getNewBookingHandler();
    const { plus2DateString } = await setUp();
    const before = await bookingCount();

    for (const userId of [undefined, OLGA]) {
      await expect(
        handleNewBooking({
          bookingData: getMockRequestDataForBooking({
            data: {
              eventTypeId,
              rescheduleUid,
              start: `${plus2DateString}T04:00:00.000Z`,
              end: `${plus2DateString}T04:30:00.000Z`,
              responses: bookerResponses,
            },
          }),
          userId,
        })
      ).rejects.toMatchObject(refusal);
    }

    expect(await statusOf(rescheduleUid)).toBe(BookingStatus.ACCEPTED);
    expect(await bookingCount()).toBe(before);
  });

  test("still books the event type of an owner who works alone", async () => {
    const handleNewBooking = getNewBookingHandler();
    await setUp();
    await mockCalendarToHaveNoBusySlots("googlecalendar", {});

    const createdBooking = await handleNewBooking({
      bookingData: getMockRequestDataForBooking({ data: { eventTypeId: 3, responses: bookerResponses } }),
    });

    expect(createdBooking).toEqual(
      expect.objectContaining({ uid: expect.any(String), status: BookingStatus.ACCEPTED })
    );
  });

  test("still moves the visit of an owner who works alone", async () => {
    const handleNewBooking = getNewBookingHandler();
    const { plus2DateString } = await setUp();
    await mockCalendarToHaveNoBusySlots("googlecalendar", {});

    const createdBooking = await handleNewBooking({
      bookingData: getMockRequestDataForBooking({
        data: {
          eventTypeId: 3,
          rescheduleUid: SONJA_UID,
          start: `${plus2DateString}T04:00:00.000Z`,
          end: `${plus2DateString}T04:30:00.000Z`,
          responses: bookerResponses,
        },
      }),
      userId: SONJA,
    });

    expect(createdBooking).toEqual(
      expect.objectContaining({ uid: expect.any(String), status: BookingStatus.ACCEPTED })
    );
    expect(createdBooking.uid).not.toBe(SONJA_UID);
    expect(await statusOf(SONJA_UID)).toBe(BookingStatus.CANCELLED);
    expect(await statusOf(BUSINESS_UID)).toBe(BookingStatus.ACCEPTED);
  });
});
