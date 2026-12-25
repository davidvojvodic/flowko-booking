// Flowko U40: the page of a visit (/booking/<uid>) on prismock. A visit made with the owner of a team before the team
// stays, and its page still offers to cancel it but not to move it (the page reads eventType.disableRescheduling). For
// an owner who works alone the page offers both, unless the event type itself says no.
import prismock from "@calcom/testing/lib/__mocks__/prisma";
import { addLoginMember, createBusiness } from "@calcom/features/flowkoBusiness/business";
import type { FlowkoDb } from "@calcom/features/flowkoBusiness/db";
import { BookingStatus, FlowkoBusinessRole } from "@calcom/prisma/enums";
import type { GetServerSidePropsContext } from "next";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getServerSideProps } from "./bookings-single-view.getServerSideProps";

vi.mock("@calcom/features/auth/lib/getServerSession", () => ({ getServerSession: vi.fn(async () => null) }));

let seq = 0;

async function makeUser(name: string): Promise<number> {
  seq += 1;
  const user = await prismock.user.create({
    data: { email: `${name}${seq}@example.com`, username: `${name}${seq}`, name },
    select: { id: true },
  });
  return user.id;
}

async function makeVisit(userId: number, over: { disableRescheduling?: boolean; ownType?: false } = {}) {
  seq += 1;
  const eventType = await prismock.eventType.create({
    data: {
      title: "Posvet",
      slug: `posvet-${seq}`,
      length: 30,
      userId,
      users: { connect: { id: userId } },
      disableRescheduling: over.disableRescheduling ?? false,
      disableCancelling: false,
    },
    select: { id: true },
  });
  const uid = `visit-${seq}`;
  await prismock.booking.create({
    data: {
      uid,
      title: "Posvet",
      startTime: new Date("2027-02-08T09:00:00Z"),
      endTime: new Date("2027-02-08T09:30:00Z"),
      status: BookingStatus.ACCEPTED,
      userId,
      eventTypeId: over.ownType === false ? null : eventType.id,
      attendees: { create: { email: "ana@example.com", name: "Ana", timeZone: "Europe/Ljubljana" } },
    },
  });
  return uid;
}

/** What the page offers the customer, who has no login. */
async function offered(uid: string) {
  const result = await getServerSideProps({
    query: { uid },
    req: {},
  } as unknown as GetServerSidePropsContext);
  const props = "props" in result ? result.props : undefined;
  if (!props || !("eventType" in props)) throw new Error("no page");
  const { eventType, bookingInfo } = props;
  return {
    move: !eventType.disableRescheduling,
    cancel: !eventType.disableCancelling,
    status: bookingInfo.status,
  };
}

let olga: number;
let sonja: number;

beforeEach(async () => {
  const db = prismock as unknown as FlowkoDb;
  olga = await makeUser("olga");
  sonja = await makeUser("sonja");
  const ana = await makeUser("ana");
  for (const [ownerUserId, slug] of [
    [olga, `salon-olga-${seq}`],
    [sonja, `salon-sonja-${seq}`],
  ] as const) {
    const { businessId } = await createBusiness(db, {
      ownerUserId,
      name: slug,
      slug,
      templateId: "hair-salon",
    });
    // Prismock does not apply @default([]) to scalar lists (test-only).
    await prismock.flowkoBusiness.update({ where: { id: businessId }, data: { openHolidays: [] } });
    if (ownerUserId === olga) await addLoginMember(db, businessId, ana, FlowkoBusinessRole.WORKER);
  }
});

describe("the page of a visit from before the team (Flowko U40)", () => {
  it("with the owner of a team: the visit is there and can be cancelled, not moved", async () => {
    const expected = { move: false, cancel: true, status: BookingStatus.ACCEPTED };
    expect(await offered(await makeVisit(olga))).toEqual(expected);
    expect(await offered(await makeVisit(olga, { ownType: false }))).toEqual(expected);
  });

  it("with an owner who works alone: as before, both, or what the event type says", async () => {
    expect(await offered(await makeVisit(sonja))).toMatchObject({ move: true, cancel: true });
    expect(await offered(await makeVisit(sonja, { disableRescheduling: true }))).toMatchObject({
      move: false,
      cancel: true,
    });
  });
});
