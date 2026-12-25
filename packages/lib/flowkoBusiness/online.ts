// Flowko U41: what the booking page of a team (/<business>) knows about the business, and the rules of choosing services
// for one visit. The types are the whole answer a visitor gets (packages/features/flowkoBusiness/onlinePage.ts builds it
// field by field). Pure and client-safe: no `node:` import, no server code.
import type { TFunction } from "i18next";
import { formatPriceCents, priceTotal } from "./price";

/** The most services in one visit, on the booking page and at the save. */
export const ONLINE_SERVICES_MAX = 5;

/** How long before a visit it can still be booked online, and how many days ahead: what the owner chooses from. */
export const ONLINE_NOTICE_MINUTES: readonly number[] = [60, 120, 240, 1440];
export const ONLINE_HORIZON_DAYS: readonly number[] = [14, 30, 60, 90];

const HOUR_MS = 3_600_000;
const NBSP = String.fromCharCode(0xa0);

export type OnlineSalon = { name: string; address: string | null; phone: string | null };
export type OnlineService = {
  id: number;
  name: string;
  category: string | null;
  /** The whole visit, waiting time included. */
  minutes: number;
  /** null = the salon shows no price for it. */
  priceCents: number | null;
  /** Member numbers of the workers who do it, in calendar order; never empty. */
  workerIds: number[];
};
export type OnlinePage =
  | { on: false; salon: OnlineSalon }
  | {
      on: true;
      salon: OnlineSalon;
      /** Where the salon's privacy notice is: its own link, or the page with its text; null = it has none. */
      privacyHref: string | null;
      /** The owner's deadline: how many hours before a visit customers are asked to move or cancel it at the latest. */
      cancelHours: number;
      services: OnlineService[];
      closedServices: string[];
    };
/** The page with the salon's own text (/<slug>/zasebnost). */
export type OnlinePrivacyNotice = { name: string; address: string | null; text: string };

export type OnlineVisitChoice = { services: OnlineService[]; minutes: number; priceCents: number | null };

/** True when nobody does this service together with the chosen ones, or the visit is full. Never for a chosen one. */
export function needsOwnVisit(services: OnlineService[], chosenIds: number[], id: number): boolean {
  if (chosenIds.includes(id) || chosenIds.length === 0) return false;
  if (chosenIds.length >= ONLINE_SERVICES_MAX) return true;
  const together = services.filter((service) => service.id === id || chosenIds.includes(service.id));
  return !together[0]?.workerIds.some((worker) => together.every((s) => s.workerIds.includes(worker)));
}

/** The chosen services in the salon's order, their length together and their price, null as soon as one has none. */
export function visitOf(services: OnlineService[], chosenIds: number[]): OnlineVisitChoice {
  const chosen = services.filter((service) => chosenIds.includes(service.id));
  const total = priceTotal(
    chosen,
    chosen.map((service) => service.id)
  );
  return {
    services: chosen,
    minutes: chosen.reduce((sum, service) => sum + service.minutes, 0),
    priceCents: total.unpriced > 0 ? null : total.cents,
  };
}

export type OnlineServiceGroup = { category: string | null; services: OnlineService[] };

/** The salon's categories in the order of its list. Services without one come first, so no heading claims them. */
export function groupServices(services: OnlineService[]): OnlineServiceGroup[] {
  const groups: OnlineServiceGroup[] = [];
  for (const service of services) {
    const group = groups.find((g) => g.category === service.category);
    if (group) group.services.push(service);
    else if (service.category === null) groups.unshift({ category: null, services: [service] });
    else groups.push({ category: service.category, services: [service] });
  }
  return groups;
}

/**
 * Is less than `hours`, the owner's deadline, left until `start`? Then a visit is not moved by the link any more and a
 * cancellation is a late one. The booking page, „Vaš termin“, the mails and the save all ask this.
 */
export function isLateCancel(start: number, now: number, hours: number): boolean {
  return start - now < hours * HOUR_MS;
}

/** „… da termin prestavite ali odpoveste vsaj 24 ur prej.“; only „odpoveste“ for a visit that the link cannot move. */
export const askInTime = (canMove: boolean, hours: number, t: TFunction): string =>
  t(canMove ? "flowko_mail_online_move" : "flowko_mail_online_cancel", { count: hours });

/** „45 min“, „1 h“, „1 h 45 min“; the same in every language. */
export function durationText(minutes: number): string {
  const [hours, rest] = [Math.floor(minutes / 60), minutes % 60];
  const parts = [hours > 0 ? `${hours}${NBSP}h` : "", rest > 0 || hours === 0 ? `${rest}${NBSP}min` : ""];
  return parts.filter((part) => part !== "").join(" ");
}

/** A price as a customer reads it: „25 €“, and „25,50 €“ only when there are cents. */
export function priceText(cents: number): string {
  return formatPriceCents(cents).replace(",00", "");
}

/** The paragraphs of a privacy notice are divided by empty lines; a single line break stays inside its paragraph. */
export function privacyParagraphs(text: string): string[] {
  return text
    .split(/\n[^\S\n]*(?:\n[^\S\n]*)+/)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph !== "");
}
