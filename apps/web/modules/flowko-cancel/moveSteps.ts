// Flowko U42: the screens with which a customer moves a visit, and what is chosen on the way. A step without the choice
// it needs is never shown. No screen and no request here; the browser's history is flowko-online/useSteps.ts.
import type { Way } from "../flowko-online/useSteps";

export type MoveStep = "visit" | "time" | "confirm";
export type MoveState = {
  step: MoveStep;
  /** Where the visit stood when „Prestavi termin“ was tapped (ISO); null = it was not. */
  from: string | null;
  /** The day the customer has tapped; null = the first one the calendar opens on. */
  date: string | null;
  /** The new start (ISO). */
  start: string | null;
};

const START: MoveState = { step: "visit", from: null, date: null, start: null };

function moveTo(state: MoveState, step: MoveStep): MoveState {
  if (state.from === null) return { ...state, step: "visit" };
  if (step === "confirm" && state.start === null) return { ...state, step: "time" };
  return { ...state, step };
}

export const MOVING: Way<MoveStep, MoveState> = { steps: ["visit", "time", "confirm"], start: START, moveTo };

/** „Prestavi termin“; the day and the time of before stay chosen while the visit stands where it stood then. */
export const openTimes = (state: MoveState, from: string): MoveState =>
  state.from === from ? { ...state, step: "time" } : { ...START, step: "time", from };

/** Another day: the time of the day before is no choice any more. */
export const pickDay = (state: MoveState, date: string): MoveState => ({ ...state, date, start: null });

export const pickTime = (state: MoveState, date: string, start: string): MoveState => ({
  ...state,
  step: "confirm",
  date,
  start,
});

/** Somebody else got this time: back to the times, unless the customer has chosen another one or gone further back since. */
export const withoutTime = (state: MoveState, start: string): MoveState =>
  state.start === start ? moveTo({ ...state, start: null }, state.step) : state;

/** The visit was moved, or read again: nothing chosen before counts. */
export const forget = (): MoveState => START;

/** The day the calendar opens on: near the visit, so its own day or the next one with a free time, else the first. */
export const firstDay = (dates: string[], visitDate: string): string | null =>
  dates.find((date) => date >= visitDate) ?? dates[0] ?? null;
