// Flowko U41: a customer cancels her own visit: the owner's deadline and what „late“ means. The deadline never stops a
// cancellation; it only decides what it is called. Pure and client-safe.

/** The hours before a visit an owner can choose as the deadline (FlowkoBusiness.selfCancelHours). */
export const CANCEL_HOURS = [2, 12, 24, 48] as const;
export type CancelHours = (typeof CANCEL_HOURS)[number];

const HOUR_MS = 3_600_000;

/** Is less than `hours` left until `start`? */
export function isLateCancel(start: number, now: number, hours: number): boolean {
  return start - now < hours * HOUR_MS;
}
