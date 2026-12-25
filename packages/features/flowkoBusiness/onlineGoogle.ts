// Flowko U41: Google busy time for the public free times (onlineTimes.ts). A customer taps through days and people, so
// an answer is kept in memory for a minute. Only those reads use it: the save asks googleBusyFor itself. Busy times
// only, never titles. Server only.
import type { Interval } from "@calcom/lib/flowkoSalon";
import { type GoogleBusy, googleBusyFor } from "./bookingDay";

/** How long an answer is used, counted from the question. */
const KEEP_MS = 60_000;
/** At most this many people's answers are kept. */
export const MAX_KEPT_ANSWERS = 200;

export type AskGoogle = (userId: number, range: Interval) => Promise<GoogleBusy>;
/** `forget` drops what is kept about one person: their calendar has just changed. */
export type KeptGoogle = AskGoogle & { forget: (userId: number) => void };
type Kept = { range: Interval; until: number; answer: Promise<GoogleBusy> };

/**
 * `ask` with a memory of 60 seconds per person, for any time inside the one asked about. Reads at the same moment
 * share one question, and an answer that comes after a read stopped waiting still serves the next one. A failure is
 * not kept.
 */
export function keepingGoogle(ask: AskGoogle): KeptGoogle {
  // Oldest question first: an entry is always deleted before it is set again.
  const kept = new Map<number, Kept>();

  const makeRoom = (now: number) => {
    for (const [userId, entry] of Array.from(kept)) {
      if (entry.until > now && kept.size < MAX_KEPT_ANSWERS) return;
      kept.delete(userId);
    }
  };

  const answerFor: AskGoogle = (userId, range) => {
    const now = Date.now();
    const known = kept.get(userId);
    if (known && known.until > now && known.range.start <= range.start && known.range.end >= range.end) {
      return known.answer;
    }
    kept.delete(userId);
    makeRoom(now);
    const entry: Kept = { range, until: now + KEEP_MS, answer: ask(userId, range) };
    kept.set(userId, entry);
    const forget = () => {
      if (kept.get(userId) === entry) kept.delete(userId);
    };
    entry.answer.then((answer) => {
      if (answer.unavailable) forget();
    }, forget);
    return entry.answer;
  };
  return Object.assign(answerFor, { forget: (userId: number) => void kept.delete(userId) });
}

/** Google busy time with one memory for the whole server process. */
export const keptGoogleBusyFor: KeptGoogle = keepingGoogle((userId, range) => googleBusyFor(userId, range));
