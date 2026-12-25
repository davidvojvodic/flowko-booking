// Flowko U41: when a customer may book online, from the business's two limits. Pure and client-safe.
import { dayBounds, type Interval, type LocalDate } from "@calcom/lib/flowkoSalon";
import { addDays, todayIn } from "./roster";

const MINUTE_MS = 60_000;

/** The shortest notice in minutes and how many days ahead of today customers may book. */
export type OnlineLimits = { noticeMinutes: number; horizonDays: number };
/** `bookable` = the time in which an online visit may start; the dates are its first and last day. */
export type OnlineWindow = { bookable: Interval; firstDate: LocalDate; lastDate: LocalDate };

/**
 * Notice: a visit may start `noticeMinutes` after `now`, counted from the whole minute, so at 10:00 with 2 hours of
 * notice 12:00 stays open until the clock shows 10:01. Horizon: today plus `horizonDays` calendar days in the
 * business's time zone; that last day counts in full, whatever the time is now.
 */
export function onlineWindow(now: Date, limits: OnlineLimits, timeZone: string): OnlineWindow {
  const firstDate = todayIn(timeZone, now);
  const lastDate = addDays(firstDate, limits.horizonDays);
  const minute = Math.floor(now.getTime() / MINUTE_MS) * MINUTE_MS;
  return {
    bookable: { start: minute + limits.noticeMinutes * MINUTE_MS, end: dayBounds(lastDate, timeZone).end },
    firstDate,
    lastDate,
  };
}
