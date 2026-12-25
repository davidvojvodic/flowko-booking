// Flowko U41: whom a customer can choose, from the answer after the services. „Kdorkoli“ stands first, but only when
// there is somebody to choose from, and has everybody's days together.
import type { OnlineOverviewAnswer } from "@calcom/lib/flowkoBusiness/onlineRequests";
import type { WorkerChoice } from "./visitSteps";

export type OnlineOverviewOk = Extract<OnlineOverviewAnswer, { code: "ok" }>;
export type OnlinePerson = {
  choice: WorkerChoice;
  /** null for „Kdorkoli“. */
  name: string | null;
  /** The first free time (ISO), null = none in the time that can be booked. */
  firstStart: string | null;
  /** The days with a free time. */
  dates: string[];
};

/**
 * Whether the answer is no answer: nobody in it has a free time, and somebody who does the services is not in it,
 * because their times could not be read. „Nothing is free“ would then be more than is known.
 */
export const isUnsure = ({ workers }: OnlineOverviewOk, able: number[]): boolean =>
  workers.every((worker) => worker.firstStart === null) &&
  able.some((id) => workers.every((worker) => worker.id !== id));

export function peopleOf({ workers }: OnlineOverviewOk): OnlinePerson[] {
  const people = workers.map(({ id, name, firstStart, dates }) => ({ choice: id, name, firstStart, dates }));
  if (people.length < 2) return people;
  const starts = people.flatMap((person) => person.firstStart ?? []).sort();
  const dates = Array.from(new Set(people.flatMap((person) => person.dates))).sort();
  return [{ choice: "anyone", name: null, firstStart: starts[0] ?? null, dates }, ...people];
}
