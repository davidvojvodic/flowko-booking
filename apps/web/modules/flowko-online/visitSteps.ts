// Flowko U41: the way of a booking through its four steps: services, person, time, details. Pure: a choice in, the new
// state out; the history of the browser is useSteps.ts. Every step needs the choices of the steps before it, so a
// visitor is never further than what is chosen. When the services change, the person stays if they do all of them; the
// time stays marked, but its step has to be passed again, because it may not fit the new length.
import type { OnlineService } from "@calcom/lib/flowkoBusiness/online";
import type { Way } from "./useSteps";

export const ONLINE_STEPS = ["services", "worker", "time", "details"] as const;
export type OnlineStep = (typeof ONLINE_STEPS)[number];
/** A member number, or „Kdorkoli“. */
export type WorkerChoice = number | "anyone";

export type VisitState = {
  step: OnlineStep;
  serviceIds: number[];
  worker: WorkerChoice | null;
  /** The day the visitor tapped, "YYYY-MM-DD"; null = the first free one. */
  date: string | null;
  /** The chosen start (ISO). */
  start: string | null;
  /** The time was chosen for exactly these services and this person. */
  settled: boolean;
};

const NO_TIME = { date: null, start: null, settled: false } as const;
export const START: VisitState = { step: "services", serviceIds: [], worker: null, ...NO_TIME };

export const indexOf = (step: OnlineStep): number => ONLINE_STEPS.indexOf(step);

/** The furthest step the choices lead to. */
function furthest(state: VisitState): OnlineStep {
  if (state.serviceIds.length === 0) return "services";
  if (state.worker === null) return "worker";
  return state.settled ? "details" : "time";
}

/** The step, or the furthest one before it that can be shown. */
export function moveTo(state: VisitState, step: OnlineStep): VisitState {
  const last = furthest(state);
  return { ...state, step: indexOf(step) > indexOf(last) ? last : step };
}

export const BOOKING: Way<OnlineStep, VisitState> = { steps: ONLINE_STEPS, start: START, moveTo };

const workersOfAll = (services: OnlineService[], ids: number[]): number[] => {
  const chosen = services.filter((service) => ids.includes(service.id));
  return chosen[0]?.workerIds.filter((id) => chosen.every((s) => s.workerIds.includes(id))) ?? [];
};

/** The chosen services that the salon's list still has and that one person does together, in the order of the list. */
export function chosenServices(services: OnlineService[], ids: number[]): number[] {
  const kept: number[] = [];
  for (const { id } of services) {
    if (ids.includes(id) && workersOfAll(services, [...kept, id]).length > 0) kept.push(id);
  }
  return kept;
}

function withServices(state: VisitState, services: OnlineService[], serviceIds: number[]): VisitState {
  const able = workersOfAll(services, serviceIds);
  const { worker } = state;
  const stays = worker === "anyone" ? able.length > 1 : worker !== null && able.includes(worker);
  if (!stays) return { ...state, serviceIds, worker: null, ...NO_TIME };
  return { ...state, serviceIds, settled: false };
}

export function toggleService(state: VisitState, services: OnlineService[], id: number): VisitState {
  const before = chosenServices(services, state.serviceIds);
  const after = before.includes(id) ? before.filter((other) => other !== id) : [...before, id];
  return withServices(state, services, after);
}

/** The salon's list was loaded again: what it no longer offers leaves the choice. */
export function fitTo(state: VisitState, services: OnlineService[]): VisitState {
  const kept = chosenServices(services, state.serviceIds);
  return kept.length === state.serviceIds.length ? state : withServices(state, services, kept);
}

export function pickWorker(state: VisitState, worker: WorkerChoice): VisitState {
  if (worker === state.worker) return { ...state, step: "time" };
  return { ...state, step: "time", worker, ...NO_TIME };
}

/** The time was taken by somebody else; the day stays. A time chosen since then is left alone. */
export const withoutTime = (state: VisitState, start: string): VisitState =>
  state.start === start ? moveTo({ ...state, start: null, settled: false }, state.step) : state;

/** The chosen person is not offered any more. */
export const withoutWorker = (state: VisitState): VisitState =>
  moveTo({ ...state, worker: null, ...NO_TIME }, state.step);

export function pickDay(state: VisitState, date: string): VisitState {
  return date === state.date ? state : { ...state, date, start: null, settled: false };
}

export const pickTime = (state: VisitState, date: string, start: string): VisitState => ({
  ...state,
  step: "details",
  date,
  start,
  settled: true,
});
