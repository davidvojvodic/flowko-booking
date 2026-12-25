// Flowko U41: a customer cancels her own visit: the owner's deadline and what „late“ means. The deadline never stops a
// cancellation; it only decides what it is called. Pure and client-safe.
import type { LocalDate } from "../flowkoSalon";
import { memberNameProblem } from "./memberName";
import type { OnlineSalon } from "./online";

/** The hours before a visit an owner can choose as the deadline (FlowkoBusiness.selfCancelHours). */
export const CANCEL_HOURS = [2, 12, 24, 48] as const;
export type CancelHours = (typeof CANCEL_HOURS)[number];

const HOUR_MS = 3_600_000;

/** Is less than `hours` left until `start`? */
export function isLateCancel(start: number, now: number, hours: number): boolean {
  return start - now < hours * HOUR_MS;
}

export type VisitState =
  | { is: "open" | "started" | "cancelled" }
  /** Less than the owner's `hours` left; it can still be cancelled. */
  | { is: "late"; hours: number };

/** All that the page behind the link in the mail („Vaš termin“) gets to know. */
export type VisitPage = {
  salon: OnlineSalon;
  /** The name of the booking page, only while it is on. */
  bookAgain: string | null;
  state: VisitState;
  /** On the salon's clock: the day and „13:00“. */
  date: LocalDate;
  time: string;
  services: string[];
  minutes: number;
  worker: string;
  /** What the customer saw when booking; null = nothing, or the salon made the visit. */
  priceCents: number | null;
  /** Flowko U42: the visit's exact start (ISO) if the customer can move it by the link now; null = only by calling. */
  moveFrom: string | null;
};

/** All that the page for cancelling without the e-mail gets to know. */
export type CancelFormPage = {
  salon: OnlineSalon;
  /** Where the salon's privacy notice is; null = it has none. */
  privacyHref: string | null;
};

/**
 * The name on the form without the e-mail. Wider than the booking form's rule (onlineNameProblem) on purpose: a customer
 * has to be able to type the name the salon wrote down, also „janez.novak“ or „Ana/Maja“, because with several visits at
 * one time the name decides. The name stands only in the salon's mail, never in one to the customer.
 */
export const isCancelName = (name: string): boolean =>
  memberNameProblem(name) === null && !/:\/\/|www\./i.test(name);

/** Enough to catch a slip while typing; the server has the last word. */
export const looksLikeEmail = (email: string): boolean =>
  email.length <= 254 && /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@.,;<>]{2,}$/.test(email);
