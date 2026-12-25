// Flowko U41: the free times of the booking page, for up to 90 days and the whole team at once. Hours, absences,
// holidays and bookings are read once for the whole stretch and Google is asked once per person; each day is then
// made and searched as the calendar does it (roster.ts, the U24 engine), with the stricter starts for customers
// (onlineStarts). No actor check: the caller has decided that the page is open and who and what can be booked on it,
// and builds the public answer itself. Server only.
import { addDays, localDateSchema } from "@calcom/lib/flowkoBusiness/roster";
import { type OnlineLimits, type OnlineWindow, onlineWindow } from "@calcom/lib/flowkoBusiness/onlineWindow";
import {
  dayBounds,
  type Interval,
  type LocalDate,
  type Ms,
  onlineStarts,
  type ServiceStep,
} from "@calcom/lib/flowkoSalon";
import {
  combinedSteps,
  googleWithTimeout,
  loadOnlineVisit,
  loadTeamBookings,
  type StepCopyRow,
  stepsFromCopy,
  type TeamBooking,
  withoutOwnGoogle,
} from "./bookingDay";
import type { FlowkoDb } from "./db";
import { FlowkoBusinessError } from "./errors";
import { type AskGoogle, keptGoogleBusyFor } from "./onlineGoogle";
import { businessDayOf, type LoadedBusinessDay, loadBusinessDays } from "./roster";

const DAY_MS = 86_400_000;

/** Flowko U42: a visit that is looking for another time: where it stands now, with the steps stored with it. */
export type MovingVisit = { bookingId: number; start: Ms; rows: StepCopyRow[] };

export type OnlineRequest = {
  businessId: number;
  /** Who may be booked online. Those who do not perform every service are left out here. */
  memberIds: number[];
  limits: OnlineLimits;
} & (
  | {
      /** 1 to 5 different services in any order; the visit follows the order of the business's own list. */
      serviceIds: number[];
    }
  | {
      /** Its own steps instead of its services, which may be others by now. The caller names its worker. */
      moving: MovingVisit;
    }
);

export type OnlineTimes = OnlineWindow & {
  timeZone: string;
  /** In calendar order; one entry per asked day, also when nothing is free. */
  people: Array<{ memberId: number; days: Array<{ date: LocalDate; starts: Ms[] }> }>;
  /**
   * People left out because their Google calendar could not be read just now. For the server only: with nobody in
   * `people` the times "did not load", which is not the same as nothing being free.
   */
  unreadMemberIds: number[];
};

export type OnlineOverview = {
  timeZone: string;
  /** The first and last day that can be booked. */
  firstDate: LocalDate;
  lastDate: LocalDate;
  /** `firstStart` = the first free time, null = none; `dates` = the days with at least one. */
  people: Array<{ memberId: number; firstStart: string | null; dates: LocalDate[] }>;
  unreadMemberIds: number[];
};

export type OnlineDay = {
  timeZone: string;
  date: LocalDate;
  people: Array<{ memberId: number; starts: string[] }>;
  unreadMemberIds: number[];
};

export type OnlineDeps = { googleBusy?: AskGoogle };

function datesBetween(first: LocalDate, last: LocalDate): LocalDate[] {
  const dates: LocalDate[] = [];
  for (let date = first; date <= last; date = addDays(date, 1)) dates.push(date);
  return dates;
}

async function timeZoneOf(db: FlowkoDb, businessId: number): Promise<string> {
  const business = await db.flowkoBusiness.findUnique({
    where: { id: businessId },
    select: { timeZone: true },
  });
  if (!business) throw new FlowkoBusinessError("forbidden");
  return business.timeZone;
}

/** How long the visit takes, step by step, and who performs it. */
async function visitAskedFor(
  db: FlowkoDb,
  request: OnlineRequest
): Promise<{ steps: ServiceStep[]; performs: (memberId: number) => boolean }> {
  if ("moving" in request) return { steps: stepsFromCopy(request.moving.rows), performs: () => true };
  const { services, performs } = await loadOnlineVisit(db, request.businessId, request.serviceIds);
  return { steps: combinedSteps(services), performs };
}

/**
 * What Google is asked about: always all days that can be booked, also when one day is wanted, so that the kept answer
 * serves every day tapped after it. Whole days of 24 hours: the calendar service splits what is longer than 90 of them
 * and rounds down, so 90 days and 23 hours (the clock goes forward) would go out as one question that is too long.
 */
function googleRange(window: OnlineWindow, timeZone: string): Interval {
  const { start } = dayBounds(window.firstDate, timeZone);
  return { start, end: start + Math.ceil((window.bookable.end - start) / DAY_MS) * DAY_MS };
}

/**
 * One person's online starts on one day, from their bookings and Google busy time of that day or any longer time. The
 * save asks this too, on what it reads under the lock.
 */
export function onlineStartsOf(
  day: LoadedBusinessDay,
  memberId: number,
  taken: { bookings: TeamBooking[]; googleBusy: Interval[] },
  steps: ServiceStep[],
  bookable: Interval
): Ms[] {
  const column = day.workers.find((w) => w.memberId === memberId);
  if (!column) return [];
  const inDay = (i: Interval) => i.start < day.rules.day.end && i.end > day.rules.day.start;
  return onlineStarts(
    {
      shifts: column.shifts,
      timeOff: column.timeOff,
      bookings: taken.bookings.filter(inDay),
      externalBusy: taken.googleBusy.filter(inDay),
    },
    steps,
    { ...day.rules, bookable }
  );
}

/**
 * The online starts of everyone who performs the visit, for all days that can be booked or for the one day `date`
 * (outside those days nothing is free). A visit that is being moved does not stand in its own way, neither on the
 * calendar nor in Google, and its present start is not offered.
 */
export async function findOnlineTimes(
  db: FlowkoDb,
  request: OnlineRequest,
  now: Date,
  date: LocalDate | null,
  deps: OnlineDeps = {}
): Promise<OnlineTimes> {
  if (date !== null && !localDateSchema.safeParse(date).success) throw new FlowkoBusinessError("bad_booking");
  const { businessId } = request;
  const moving = "moving" in request ? request.moving : null;
  const [timeZone, { steps, performs }] = await Promise.all([
    timeZoneOf(db, businessId),
    visitAskedFor(db, request),
  ]);
  const window = onlineWindow(now, request.limits, timeZone);

  const from = date ?? window.firstDate;
  const to = date ?? window.lastDate;
  const roster = await loadBusinessDays(db, businessId, from, to);
  const days = datesBetween(from, to).map((day) => businessDayOf(roster, day));
  const team = roster.members.filter((m) => request.memberIds.includes(m.memberId) && performs(m.memberId));

  const googleBusy = deps.googleBusy ?? keptGoogleBusyFor;
  const googleTime = googleRange(window, timeZone);
  const [bookings, google] = await Promise.all([
    loadTeamBookings(
      db,
      businessId,
      team.map((m) => m.userId),
      { start: days[0].rules.day.start, end: days[days.length - 1].rules.day.end },
      moving?.bookingId
    ),
    Promise.all(team.map((m) => googleWithTimeout(googleBusy, m.userId, googleTime))),
  ]);

  const people: OnlineTimes["people"] = [];
  const unreadMemberIds: number[] = [];
  team.forEach((member, index) => {
    const { busy, unavailable } = moving ? withoutOwnGoogle(google[index], moving.rows) : google[index];
    if (unavailable) {
      unreadMemberIds.push(member.memberId);
      return;
    }
    const taken = { bookings: bookings.get(member.userId) ?? [], googleBusy: busy };
    people.push({
      memberId: member.memberId,
      days: days.map((day) => ({
        date: day.date,
        starts: onlineStartsOf(day, member.memberId, taken, steps, window.bookable).filter(
          (start) => start !== moving?.start
        ),
      })),
    });
  });
  return { ...window, timeZone, people, unreadMemberIds };
}

/** After the services: each person's first free time and the days with at least one. */
export async function getOnlineOverview(
  db: FlowkoDb,
  request: OnlineRequest,
  now: Date,
  deps: OnlineDeps = {}
): Promise<OnlineOverview> {
  const times = await findOnlineTimes(db, request, now, null, deps);
  return {
    timeZone: times.timeZone,
    firstDate: times.firstDate,
    lastDate: times.lastDate,
    people: times.people.map(({ memberId, days }) => {
      const free = days.filter((day) => day.starts.length > 0);
      return {
        memberId,
        firstStart: free.length > 0 ? new Date(free[0].starts[0]).toISOString() : null,
        dates: free.map((day) => day.date),
      };
    }),
    unreadMemberIds: times.unreadMemberIds,
  };
}

/** After a day is tapped: the starts of that day per person. „Kdorkoli“ is the union of them. */
export async function getOnlineDay(
  db: FlowkoDb,
  request: OnlineRequest & { date: LocalDate },
  now: Date,
  deps: OnlineDeps = {}
): Promise<OnlineDay> {
  const times = await findOnlineTimes(db, request, now, request.date, deps);
  return {
    timeZone: times.timeZone,
    date: request.date,
    people: times.people.map(({ memberId, days }) => ({
      memberId,
      starts: days.flatMap((day) => day.starts.map((start) => new Date(start).toISOString())),
    })),
    unreadMemberIds: times.unreadMemberIds,
  };
}
