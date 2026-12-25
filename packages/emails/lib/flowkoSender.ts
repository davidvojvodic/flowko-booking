// Flowko U27: the sender display name of the customer's mails (E1). A business booking's mails come from the
// business, every other booking's from the organizer, as in Cal.
import type { CalendarEvent } from "@calcom/types/Calendar";

// RFC 5322 specials: a display name holding one must be a quoted string, or the From header splits.
const NEEDS_QUOTING = /[()<>[\]:;@\\,."]/;

/** A business's name as the display name of a From header. */
export function businessFromName(name: string): string {
  return NEEDS_QUOTING.test(name) ? `"${name.replace(/(["\\])/g, "\\$1")}"` : name;
}

/** The display name for an attendee mail's From: the business name ?? the organizer's name. */
export function attendeeFromName(calEvent: Pick<CalendarEvent, "organizer" | "flowkoBusiness">): string {
  const businessName = calEvent.flowkoBusiness?.name;
  return businessName ? businessFromName(businessName) : calEvent.organizer.name;
}

/**
 * Flowko U29a: the Reply-To of a business booking's customer mails (S6): the business e-mail when set, else none.
 * Spread after getReplyToHeader(...) in the four customer templates and in
 * flowko-cancel-not-found-email.ts (U41) only; the worker's mails never use it.
 */
export function flowkoReplyToHeader(calEvent: Pick<CalendarEvent, "flowkoBusiness">): { replyTo?: string } {
  const email = calEvent.flowkoBusiness?.email;
  return email ? { replyTo: email } : {};
}
