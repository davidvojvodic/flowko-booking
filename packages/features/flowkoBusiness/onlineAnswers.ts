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
  // Everybody unread is "did not load"; with somebody read, only the read ones are listed.
  if (overview.people.length === 0) return { code: "failed" };
  const nameOf = new Map(offer.workers.map((worker) => [worker.memberId, worker.name]));
  return {
    code: "ok",
    timeZone: overview.timeZone,
    horizonDays: offer.limits.horizonDays,
    firstDate: overview.firstDate,
    lastDate: overview.lastDate,
    workers: overview.people.map(({ memberId, firstStart, dates }) => ({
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
  if (day.people.length === 0) return { code: "failed" };
  const starts = new Set<string>();
  day.people.forEach((person) => person.starts.forEach((start) => starts.add(start)));
  return { code: "ok", timeZone: day.timeZone, starts: Array.from(starts).sort() };
}
