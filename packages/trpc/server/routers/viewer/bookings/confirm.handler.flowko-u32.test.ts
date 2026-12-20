// Flowko U32m: confirm decides only a booking that still waits for a decision. A stale bookings page (or an old
// token link) used to accept a booking that was cancelled or rejected in the meantime and bring it back.
import { BookingAccessService } from "@calcom/features/bookings/services/BookingAccessService";
import { BookingStatus } from "@calcom/prisma/enums";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { findUniqueOrThrow, update, updateMany } = vi.hoisted(() => ({
  findUniqueOrThrow: vi.fn(),
  update: vi.fn(),
  updateMany: vi.fn(),
}));

vi.mock("@calcom/prisma", () => ({
  default: { booking: { findUniqueOrThrow, update, updateMany } },
  prisma: { booking: { findUniqueOrThrow, update, updateMany } },
}));
vi.mock("@calcom/features/bookings/services/BookingAccessService");
vi.mock("@calcom/features/flowkoBusiness/mirror", () => ({
  businessBookingById: vi.fn(async () => null),
  businessBookingByUid: vi.fn(async () => null),
  mirrorOfEventType: vi.fn(),
  nonOwnerMemberOf: vi.fn(),
}));

import { confirmHandler } from "./confirm.handler";

const confirm = (confirmed: boolean) =>
  confirmHandler({
    ctx: { user: { id: 101, email: "ana@example.com" } } as never,
    input: { bookingId: 42, confirmed } as never,
  });

function givenBooking(status: BookingStatus, hasAccess = true) {
  // Unpaid with a payment row: confirming writes at once (the earliest write in the handler).
  findUniqueOrThrow.mockResolvedValue({
    id: 42,
    uid: "booking-42",
    status,
    payment: [{ id: 1 }],
    paid: false,
    attendees: [],
    user: { id: 101 },
    userId: 101,
    eventType: null,
  });
  vi.mocked(BookingAccessService).mockImplementation(function () {
    return { doesUserIdHaveAccessToBooking: vi.fn(async () => hasAccess) } as never;
  });
}

describe("confirm decides only a pending booking (Flowko U32m)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    update.mockResolvedValue({});
  });

  it.each([
    [BookingStatus.CANCELLED, true, "booking_already_cancelled"],
    [BookingStatus.CANCELLED, false, "booking_already_cancelled"],
    [BookingStatus.REJECTED, true, "flowko_link_decided_heading"],
    [BookingStatus.REJECTED, false, "flowko_link_decided_heading"],
    [BookingStatus.AWAITING_HOST, true, "flowko_link_decided_heading"],
    [BookingStatus.ACCEPTED, true, "booking_already_confirmed"],
    [BookingStatus.ACCEPTED, false, "booking_already_confirmed"],
  ])("refuses a %s booking (confirmed=%s) before any write", async (status, confirmed, message) => {
    givenBooking(status);
    await expect(confirm(confirmed)).rejects.toMatchObject({ code: "BAD_REQUEST", message });
    expect(update).not.toHaveBeenCalled();
    expect(updateMany).not.toHaveBeenCalled();
  });

  it("tells a user without access nothing about the booking's status", async () => {
    givenBooking(BookingStatus.CANCELLED, false);
    await expect(confirm(true)).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });

  it("still confirms a pending booking", async () => {
    givenBooking(BookingStatus.PENDING);
    await expect(confirm(true)).resolves.toMatchObject({ status: BookingStatus.ACCEPTED });
    expect(update).toHaveBeenCalledTimes(1);
  });
});
