// Flowko U35: „Poišči stranko“ on the calendar: a customer by name or phone, with every upcoming visit, and the past
// ones on request. Reads only.
// Today's findCustomers (desk.ts, for „Nov termin“ and the notebook) answers with contact details and looks at the 200
// newest attendees; here the limit counts customers, so a regular never pushes anybody out. The calendar's own rule
// (`mayOnBooking`, "see") decides which appointments count, so every visit in the answer can be opened there. No price,
// history, reason, uid or user id leaves this module. It never asks Google and never reads the roster. Server only.
import {
  type CustomerSearch,
  foldName,
  PAST_VISITS_PAGE,
  parseCustomerSearch,
} from "@calcom/lib/flowkoBusiness/customerSearch";
import { escapeLikeValue } from "@calcom/lib/flowkoBusiness/desk";
import isSmsCalEmail from "@calcom/lib/isSmsCalEmail";
import type { Prisma } from "@calcom/prisma/client";
import type { BookingStatus } from "@calcom/prisma/enums";
import { type BusinessAccess, mayOnBooking, requireBusinessAccess } from "./access";
import { HOLDING_STATUSES } from "./bookingDay";
import type { FlowkoDb } from "./db";
import { businessTimeZone, type MemberRow, membersOf, organizerOf } from "./desk";
import { FlowkoBusinessError } from "./errors";

const MAX_CUSTOMERS = 8;
/** Postgres refuses a question with too many values, so a longer list of ids is asked for by the text again. */
const MAX_IDS = 10_000;

export type CustomerVisit = {
  bookingId: number;
  start: string;
  end: string;
  memberId: number;
  workerName: string;
  serviceNames: string[];
};
export type CustomerEntry = {
  /**
   * One appointment that stands for the customer when the past visits are asked for: the oldest, so it stays the same
   * while new ones are booked.
   */
  bookingId: number;
  name: string;
  phone: string | null;
  /** Only without a phone: then it is what tells two customers with the same name apart. */
  email: string | null;
  /** Nearest first; a visit is upcoming until it ends. */
  upcoming: CustomerVisit[];
  pastCount: number;
};
export type CustomerVisits = {
  timeZone: string;
  /** The server's clock: „danes“ and the year on the screen follow it. */
  now: string;
  customers: CustomerEntry[];
  /** More customers match than are returned. */
  hasMore: boolean;
};

/**
 * Where a list of past visits goes on: after this visit, among those that were over when the list was opened, so one
 * that ends between two taps does not appear in the middle of it.
 */
export type PastVisitsCursor = { start: string; bookingId: number; endedBy: string };
export type PastVisits = {
  /** At most PAST_VISITS_PAGE, newest first. */
  visits: CustomerVisit[];
  /** How many older ones follow. */
  olderCount: number;
  /** Null when there are no older ones. */
  next: PastVisitsCursor | null;
};

/** One appointment under a matching name or phone. */
type Match = {
  bookingId: number;
  name: string;
  phone: string | null;
  email: string | null;
  noShow: boolean;
};
type Appointment = { id: number; start: Date; end: Date; booked: boolean; worker: MemberRow };
type Customer = Pick<Match, "bookingId" | "name" | "phone" | "email"> & {
  matches: Match[];
  upcoming: Appointment[];
  past: Appointment[];
  /** The start of the newest appointment, cancelled and missed ones included. */
  newest: number;
};
type Found = { customers: Customer[]; hasMore: boolean };

/**
 * The attendees the database is asked for. A letter that equals another one (c č ć, s š, z ž, d đ) is left open with
 * `_`, which Prisma does not escape, so the answer holds every match and a few others: `matchesExactly` decides.
 */
function attendeeFilter(search: CustomerSearch): Prisma.AttendeeWhereInput {
  if ("phonePart" in search) {
    // NOT/OR as in findCustomers: prismock would run `contains` on a null phone.
    return { NOT: { OR: [{ phoneNumber: null }, { NOT: { phoneNumber: { contains: search.phonePart } } }] } };
  }
  return {
    AND: search.words.map((word) => ({
      name: { contains: escapeLikeValue(word).replace(/[cszd]/g, "_"), mode: "insensitive" },
    })),
  };
}

function matchesExactly(search: CustomerSearch, name: string): boolean {
  if ("phonePart" in search) return true;
  const folded = foldName(name);
  return search.words.every((word) => folded.includes(word));
}

/** One customer = the same name and phone; without a phone the e-mail decides, without both the name. */
const customerKey = (m: Match) =>
  JSON.stringify([m.name.toLowerCase(), m.phone, m.email?.toLowerCase() ?? null]);

const MATCH_FIELDS = { bookingId: true, name: true, email: true, phoneNumber: true, noShow: true } as const;

function toMatch(
  bookingId: number,
  attendee: { name: string; email: string; phoneNumber: string | null; noShow: boolean | null }
): Match {
  const phone = attendee.phoneNumber || null;
  return {
    bookingId,
    name: attendee.name.trim(),
    phone,
    email: phone || isSmsCalEmail(attendee.email) ? null : attendee.email,
    noShow: attendee.noShow === true,
  };
}

/** The matches of each customer. */
async function findMatches(
  db: FlowkoDb,
  ofBusiness: Prisma.BookingWhereInput,
  search: CustomerSearch
): Promise<Match[][]> {
  const attendees = await db.attendee.findMany({
    where: { booking: ofBusiness, ...attendeeFilter(search) },
    select: MATCH_FIELDS,
    // Two customers with the same nearest time keep their places from one answer to the next.
    orderBy: { id: "asc" },
  });
  const customers = new Map<string, Match[]>();
  for (const attendee of attendees) {
    if (attendee.bookingId === null || !matchesExactly(search, attendee.name)) continue;
    const match = toMatch(attendee.bookingId, attendee);
    const key = customerKey(match);
    const known = customers.get(key);
    if (known) known.push(match);
    else customers.set(key, [match]);
  }
  return Array.from(customers.values());
}

/** The appointments in `where` that the calendar shows to this user, in any state, by id. */
async function readAppointments(
  db: FlowkoDb,
  access: BusinessAccess,
  workers: Map<number, MemberRow>,
  where: Prisma.BookingWhereInput
): Promise<Map<number, Appointment>> {
  const bookings = await db.booking.findMany({
    where,
    select: {
      id: true,
      eventTypeId: true,
      userId: true,
      status: true,
      startTime: true,
      endTime: true,
      createdAt: true,
    },
  });
  const appointments = new Map<number, Appointment>();
  for (const b of bookings) {
    const worker = b.eventTypeId === null ? undefined : workers.get(b.eventTypeId);
    if (!worker || b.userId === null) continue;
    if (!mayOnBooking(access, organizerOf(access, worker, b.userId), b, "see")) continue;
    const booked = (HOLDING_STATUSES as BookingStatus[]).includes(b.status);
    appointments.set(b.id, { id: b.id, start: b.startTime, end: b.endTime, booked, worker });
  }
  return appointments;
}

/** Two that start at the same time keep one order in every answer, or a list read in parts would skip one. */
const newestFirst = (a: Pick<Appointment, "id" | "start">, b: Pick<Appointment, "id" | "start">) =>
  b.start.getTime() - a.start.getTime() || b.id - a.id;

/** Undefined when none of the customer's appointments was read. */
function toCustomer(
  matches: Match[],
  appointments: Map<number, Appointment>,
  now: Date
): Customer | undefined {
  const own = matches
    .flatMap((match) => {
      const appointment = appointments.get(match.bookingId);
      return appointment ? [{ match, appointment }] : [];
    })
    .sort((a, b) => newestFirst(a.appointment, b.appointment));
  if (own.length === 0) return undefined;
  const { name, phone, email } = own[0].match;
  const visits = own.filter((o) => o.appointment.booked && !o.match.noShow).map((o) => o.appointment);
  const isUpcoming = (a: Appointment) => a.end.getTime() > now.getTime();
  return {
    bookingId: own[own.length - 1].match.bookingId,
    name,
    phone,
    email,
    matches,
    upcoming: visits.filter(isUpcoming).reverse(),
    past: visits.filter((v) => !isUpcoming(v)),
    newest: own[0].appointment.start.getTime(),
  };
}

/** The nearest upcoming visit first, then by the latest past one, then those with only cancelled or missed ones. */
function byNearestVisit(a: Customer, b: Customer): number {
  const group = (c: Customer) => (c.upcoming.length > 0 ? 0 : c.past.length > 0 ? 1 : 2);
  if (group(a) !== group(b)) return group(a) - group(b);
  if (group(a) === 0) return a.upcoming[0].start.getTime() - b.upcoming[0].start.getTime();
  const latest = (c: Customer) => c.past[0]?.start.getTime() ?? c.newest;
  return latest(b) - latest(a);
}

/** The business's appointments, and how this user reads them. */
async function calendarOf(db: FlowkoDb, access: BusinessAccess) {
  const { businessId } = access;
  const [members, mirrors] = await Promise.all([
    membersOf(db, businessId),
    db.flowkoWorkerMirror.findMany({ where: { businessId }, select: { eventTypeId: true, memberId: true } }),
  ]);
  const byId = new Map(members.map((m) => [m.memberId, m]));
  const workers = new Map<number, MemberRow>();
  for (const { eventTypeId, memberId } of mirrors) {
    const worker = byId.get(memberId);
    if (worker) workers.set(eventTypeId, worker);
  }
  const ofBusiness = { eventTypeId: { in: Array.from(workers.keys()) } };
  const read = (where: Prisma.BookingWhereInput) =>
    readAppointments(db, access, workers, { ...ofBusiness, ...where });
  return { ofBusiness, read };
}

const bookingsOf = (search: CustomerSearch): Prisma.BookingWhereInput => ({
  attendees: { some: attendeeFilter(search) },
});

/** The appointments of these matches, which `search` found. */
function bookingsOfMatches(search: CustomerSearch, matches: Match[]): Prisma.BookingWhereInput {
  if (matches.length > MAX_IDS) return bookingsOf(search);
  return { id: { in: matches.map((m) => m.bookingId) } };
}

/** The first customers for a search, in order, and whether there are more. */
async function searchCustomers(
  db: FlowkoDb,
  access: BusinessAccess,
  search: CustomerSearch,
  now: Date
): Promise<Found> {
  const { ofBusiness, read } = await calendarOf(db, access);
  const inOrder = (matches: Match[][], appointments: Map<number, Appointment>) =>
    matches.flatMap((own) => toCustomer(own, appointments, now) ?? []).sort(byNearestVisit);

  const [matches, upcoming] = await Promise.all([
    findMatches(db, ofBusiness, search),
    read({ ...bookingsOf(search), status: { in: HOLDING_STATUSES }, endTime: { gt: now } }),
  ]);
  // A broad text matches most of a salon's history. Customers with an upcoming visit come first, so when they fill the
  // list, only their own past is read.
  const withUpcoming = inOrder(matches, upcoming).filter((c) => c.upcoming.length > 0);
  const full = withUpcoming.length > MAX_CUSTOMERS;
  const wanted = full ? withUpcoming.slice(0, MAX_CUSTOMERS).map((c) => c.matches) : matches;
  const customers = inOrder(wanted, await read(bookingsOfMatches(search, wanted.flat())));
  return { customers: customers.slice(0, MAX_CUSTOMERS), hasMore: full || customers.length > MAX_CUSTOMERS };
}

/** The visits as the list shows them, by appointment id. */
async function toVisits(db: FlowkoDb, appointments: Appointment[]): Promise<Map<number, CustomerVisit>> {
  const steps = await db.flowkoBookingStep.findMany({
    where: { bookingId: { in: appointments.map((a) => a.id) } },
    select: { bookingId: true, serviceName: true },
    orderBy: [{ bookingId: "asc" }, { index: "asc" }],
  });
  // A service with a waiting time has several steps and is named once.
  const services = new Map<number, Set<string>>(appointments.map(({ id }) => [id, new Set()]));
  for (const step of steps) services.get(step.bookingId)?.add(step.serviceName);
  const visits = new Map<number, CustomerVisit>();
  for (const { id, start, end, worker } of appointments) {
    visits.set(id, {
      bookingId: id,
      start: start.toISOString(),
      end: end.toISOString(),
      memberId: worker.memberId,
      workerName: worker.displayName,
      serviceNames: Array.from(services.get(id) ?? []),
    });
  }
  return visits;
}

/**
 * The customers of the actor's business whose name or phone matches the text (parseCustomerSearch; too short a text
 * finds nobody): at most 8, each with every upcoming visit and the number of past ones.
 */
export async function findCustomerVisits(
  db: FlowkoDb,
  actorUserId: number,
  input: { query: string },
  now: Date
): Promise<CustomerVisits> {
  const access = await requireBusinessAccess(db, actorUserId);
  const timeZone = await businessTimeZone(db, access.businessId);
  const search = parseCustomerSearch(input.query);
  const nobody: Found = { customers: [], hasMore: false };
  const { customers, hasMore } = search ? await searchCustomers(db, access, search, now) : nobody;
  const visits = await toVisits(
    db,
    customers.flatMap((c) => c.upcoming)
  );
  return {
    timeZone,
    now: now.toISOString(),
    customers: customers.map(({ bookingId, name, phone, email, upcoming, past }) => ({
      bookingId,
      name,
      phone,
      email,
      upcoming: upcoming.flatMap((a) => visits.get(a.id) ?? []),
      pastCount: past.length,
    })),
    hasMore,
  };
}

/**
 * The past visits of the customer of one appointment, 5 at a time, by the rules of the search. The appointment stands
 * for the customer, so no name or phone travels in the request; one of another business, or one this user may not see,
 * is refused like one that does not exist.
 */
export async function findPastVisits(
  db: FlowkoDb,
  actorUserId: number,
  input: { bookingId: number; after?: PastVisitsCursor },
  now: Date
): Promise<PastVisits> {
  const access = await requireBusinessAccess(db, actorUserId);
  const { ofBusiness, read } = await calendarOf(db, access);
  const { bookingId, after } = input;
  const [visible, attendee] = await Promise.all([
    read({ id: bookingId }),
    db.attendee.findFirst({ where: { bookingId }, select: MATCH_FIELDS, orderBy: { id: "asc" } }),
  ]);
  if (!attendee || !visible.has(bookingId)) throw new FlowkoBusinessError("forbidden");

  const asked = toMatch(bookingId, attendee);
  const search: CustomerSearch = asked.phone
    ? { phonePart: asked.phone }
    : { words: foldName(asked.name).split(/\s+/) };
  const found = await findMatches(db, ofBusiness, search);
  const matches = found.find(([match]) => customerKey(match) === customerKey(asked)) ?? [];
  const appointments = await read(bookingsOfMatches(search, matches));
  const endedBy = after ? new Date(Math.min(Date.parse(after.endedBy), now.getTime())) : now;
  const past = toCustomer(matches, appointments, endedBy)?.past ?? [];

  const shownLast = after && { id: after.bookingId, start: new Date(after.start) };
  const older = shownLast ? past.filter((visit) => newestFirst(shownLast, visit) < 0) : past;
  const page = older.slice(0, PAST_VISITS_PAGE);
  const olderCount = older.length - page.length;
  const last = page[page.length - 1];
  return {
    visits: Array.from((await toVisits(db, page)).values()),
    olderCount,
    next:
      olderCount > 0
        ? { start: last.start.toISOString(), bookingId: last.id, endedBy: endedBy.toISOString() }
        : null,
  };
}
