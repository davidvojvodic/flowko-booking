// Flowko U27: Cal's own booking paths refuse business bookings (G1, G2). A business booking is written, moved and
// cancelled only by the Flowko services (step-aware, under the business lock); Cal's booking service, its cancel
// and its booking actions would bypass them. Flowko U40: Cal books and moves nothing for the owner of a team either.
// Uses the global client (P1 exception: the callers in Cal code have no `db`). The message is the code only, never an
// id or a slug. Server only.
import { HttpError } from "@calcom/lib/http-error";
import { prisma } from "@calcom/prisma";
import { TRPCError } from "@trpc/server";
import { businessBookingById, businessBookingByUid, calBookingClosedFor, calMovingClosedFor } from "./mirror";

type BookingRef = { id?: number; uid?: string };

function refusal(): HttpError {
  return new HttpError({ statusCode: 400, message: FLOWKO_BUSINESS_BOOKING });
}

async function isBusinessBooking(ref: BookingRef): Promise<boolean> {
  if (typeof ref.id === "number" && (await businessBookingById(prisma, ref.id))) return true;
  if (typeof ref.uid === "string" && ref.uid !== "" && (await businessBookingByUid(prisma, ref.uid)))
    return true;
  return false;
}

export const FLOWKO_BUSINESS_BOOKING = "flowko_business_booking";

/**
 * G1: Cal's booking service never books a worker mirror (only the business writer does), nor any other event type of a
 * person whose Cal screens are closed (calScreensClosedFor): a worker, reception and, since U40, the owner of a team.
 * The event types of an owner who works alone stay bookable.
 */
export async function assertOpenForCalBooking(eventType: {
  id: number;
  userId: number | null;
}): Promise<void> {
  if (await calBookingClosedFor(prisma, eventType)) throw refusal();
}

/** G1: Cal's booking service never moves a business booking nor, since U40, any other visit of such a person. */
export async function assertOpenForCalMoving(uid: string): Promise<void> {
  if (await calMovingClosedFor(prisma, uid)) throw refusal();
}

/** The same for „ask for a new time“, a booking action (tRPC): it would cancel the visit and mail a link to move it. */
export async function assertOpenForCalMovingTrpc(uid: string): Promise<void> {
  if (await calMovingClosedFor(prisma, uid))
    throw new TRPCError({ code: "FORBIDDEN", message: FLOWKO_BUSINESS_BOOKING });
}

/** W8: Cal's cancel refuses a business booking. */
export async function assertNotBusinessBooking(ref: BookingRef): Promise<void> {
  if (await isBusinessBooking(ref)) throw refusal();
}

/** G2: Cal's booking actions (tRPC) refuse a business booking. */
export async function assertNotBusinessBookingTrpc(ref: BookingRef): Promise<void> {
  if (await isBusinessBooking(ref))
    throw new TRPCError({ code: "FORBIDDEN", message: FLOWKO_BUSINESS_BOOKING });
}
