// Flowko U41: the answers of the two public reads of the step „Čas“, built field by field from onlineTimes.ts (the types
// in packages/lib/flowkoBusiness/onlineRequests.ts are all of it). Never a reason why a time is not free, nor whose
// times could not be read. Server only.
import type {
  OnlineDayAnswer,
  OnlineDayInput,
  OnlineOverviewAnswer,
  OnlineOverviewInput,
} from "@calcom/lib/flowkoBusiness/onlineRequests";
import type { FlowkoDb } from "./db";
import { type OnlineOffer, readOnlineOffer } from "./onlineOffer";
import { getOnlineDay, getOnlineOverview, type OnlineDeps, type OnlineRequest } from "./onlineTimes";

const requestFor = (offer: OnlineOffer): OnlineRequest => ({
  businessId: offer.businessId,
  memberIds: offer.workers.map((worker) => worker.memberId),
  serviceIds: offer.services.map((service) => service.id),
  limits: offer.limits,
});

export async function answerOnlineOverview(
  db: FlowkoDb,
  input: OnlineOverviewInput,
  now: Date,
  deps: OnlineDeps = {}
): Promise<OnlineOverviewAnswer> {
  const offer = await readOnlineOffer(db, { ...input, workerId: null });
  if (typeof offer === "string") return { code: offer };
  const overview = await getOnlineOverview(db, requestFor(offer), now, deps);
  // Only the people whose times could be read are listed. When none of them has a free time and somebody is missing,
  // it is not known that nothing is free: that did not load.
  const { people } = overview;
  if (people.length < offer.workers.length && people.every((person) => person.firstStart === null)) {
    return { code: "failed" };
  }
  const nameOf = new Map(offer.workers.map((worker) => [worker.memberId, worker.name]));
  return {
    code: "ok",
    timeZone: overview.timeZone,
    horizonDays: offer.limits.horizonDays,
    firstDate: overview.firstDate,
    lastDate: overview.lastDate,
    workers: people.map(({ memberId, firstStart, dates }) => ({
      id: memberId,
      name: nameOf.get(memberId) ?? "",
      firstStart,
      dates,
    })),
  };
}

export async function answerOnlineDay(
  db: FlowkoDb,
  input: OnlineDayInput,
  now: Date,
  deps: OnlineDeps = {}
): Promise<OnlineDayAnswer> {
  const offer = await readOnlineOffer(db, input);
  if (typeof offer === "string") return { code: offer };
  const day = await getOnlineDay(db, { ...requestFor(offer), date: input.date }, now, deps);
  const starts = new Set<string>();
  day.people.forEach((person) => person.starts.forEach((start) => starts.add(start)));
  if (starts.size === 0 && day.people.length < offer.workers.length) return { code: "failed" };
  return { code: "ok", timeZone: day.timeZone, starts: Array.from(starts).sort() };
}
