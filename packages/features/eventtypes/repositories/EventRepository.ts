import { getPublicEvent } from "@calcom/features/eventtypes/lib/getPublicEvent";
import { calBookingClosedFor } from "@calcom/features/flowkoBusiness/mirror"; // Flowko U27, U40
import prisma from "@calcom/prisma";

export type GetPublicEventInput = {
  username: string;
  eventSlug: string;
  isTeamEvent?: boolean;
  org: string | null;
  fromRedirectOfNonOrgLink: boolean;
};

export class EventRepository {
  static async getPublicEvent(input: GetPublicEventInput, userId?: number) {
    const event = await getPublicEvent(
      input.username,
      input.eventSlug,
      input.isTeamEvent,
      input.org,
      prisma,
      input.fromRedirectOfNonOrgLink,
      userId
    );
    // Flowko U27: a worker mirror is no public event; every public page treats it as not found (or redirects first).
    // Flowko U40: nor is any other event type that is booked only through the business.
    if (event && (await calBookingClosedFor(prisma, { id: event.id, userId: event.owner?.id ?? null })))
      return null;
    return event;
  }
}
