// Flowko U42: the answers of the two public reads with which a customer looks for another time for a visit, built field by
// field from onlineTimes.ts (the types in packages/lib/flowkoBusiness/moveRequests.ts are all of it). Never a reason why
// a time is not free, and nothing about the customer. Server only.
import type {
  MoveDayAnswer,
  MoveDayInput,
  MoveOverviewAnswer,
  MoveOverviewInput,
} from "@calcom/lib/flowkoBusiness/moveRequests";
import { getBusinessAccess } from "./access";
import type { FlowkoDb } from "./db";
import { getOnlineDay, getOnlineOverview, type OnlineDeps, type OnlineRequest } from "./onlineTimes";
import { type VisitToMove, visitToMove } from "./visitMove";

/** Who asks: a customer, with or without a login of their own, or a member of the business (`isMember`). */
export type Asker = { sessionUserId: number | null };

const requestFor = (visit: VisitToMove): OnlineRequest => ({
  businessId: visit.businessId,
  memberIds: [visit.worker.memberId],
  limits: visit.limits,
  moving: { bookingId: visit.bookingId, start: visit.start, rows: visit.rows },
});

/** A signed-in member of the business: visits are moved on the calendar, and nothing is answered here. */
export async function isMember(
  db: FlowkoDb,
  sessionUserId: Asker["sessionUserId"],
  businessId: number
): Promise<boolean> {
  if (sessionUserId === null) return false;
  return (await getBusinessAccess(db, sessionUserId))?.businessId === businessId;
}

/** The visit the customer sees, if it still stands there and may be moved, else null. */
export async function visitAskedAbout(
  db: FlowkoDb,
  { uid, from, sessionUserId }: MoveOverviewInput & Asker,
  now: Date
): Promise<VisitToMove | null> {
  const visit = await visitToMove(db, uid, now);
  if (!visit || visit.start !== Date.parse(from)) return null;
  return (await isMember(db, sessionUserId, visit.businessId)) ? null : visit;
}

export async function answerMoveOverview(
  db: FlowkoDb,
  input: MoveOverviewInput & Asker,
  now: Date,
  deps: OnlineDeps = {}
): Promise<MoveOverviewAnswer> {
  const visit = await visitAskedAbout(db, input, now);
  if (!visit) return { code: "changed" };
  const { timeZone, firstDate, lastDate, people } = await getOnlineOverview(db, requestFor(visit), now, deps);
  // Nobody in the answer: the worker's calendar could not be read.
  if (people.length === 0) return { code: "failed" };
  return { code: "ok", timeZone, firstDate, lastDate, dates: people[0].dates };
}

export async function answerMoveDay(
  db: FlowkoDb,
  input: MoveDayInput & Asker,
  now: Date,
  deps: OnlineDeps = {}
): Promise<MoveDayAnswer> {
  const visit = await visitAskedAbout(db, input, now);
  if (!visit) return { code: "changed" };
  const { people } = await getOnlineDay(db, { ...requestFor(visit), date: input.date }, now, deps);
  return people.length === 0 ? { code: "failed" } : { code: "ok", starts: people[0].starts };
}
