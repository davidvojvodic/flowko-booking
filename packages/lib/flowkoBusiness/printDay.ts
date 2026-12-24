// Flowko U32a: what the printed day („Natisni dan“) shows, from the desk's own day answer: one list per worker in
// roster order. Pure and client-safe like desk.ts. Cancelled bookings are left out; busy time and absences carry no
// reason. Flowko U32d: an e-mail address only tells whether there is any contact; it never reaches the rows.
import { dayBounds, type Interval, type LocalDate } from "@calcom/lib/flowkoSalon";
import { formatHm, visitLines } from "./desk";

/** The part of the desk's day answer (DeskView) the print needs. */
export type PrintDayInput = {
  timeZone: string;
  days: Array<{
    date: LocalDate;
    columns: Array<{
      memberId: number;
      displayName: string;
      locked: boolean;
      shifts: Interval[];
      timeOff: Interval[];
      otherBusy: Interval[];
      googleUnavailable: boolean;
    }>;
    bookings: Array<{
      bookingId: number;
      memberId: number;
      start: string;
      end: string;
      customer: { name: string; phone: string | null; email: string | null };
      serviceNames: string[];
      steps: Array<{ kind: "busy" | "processing"; start: string; end: string; serviceName: string }> | null;
      noShow: boolean;
      cancelled: object | null;
    }>;
  }>;
};

export type PrintRow =
  | {
      kind: "booking";
      key: string;
      time: string;
      customer: string;
      phone: string | null;
      /** Flowko U32d: neither a phone nor an e-mail, so this customer gets no reminder. */
      noContact: boolean;
      services: string;
      /** The waiting times inside the visit (a colouring): the worker may have another customer then. */
      waiting: Array<{ from: string; to: string }>;
      noShow: boolean;
    }
  /** `time` is null when it covers the whole day. */
  | { kind: "busy" | "time_off"; key: string; time: string | null };

export type PrintWorker = {
  memberId: number;
  name: string;
  locked: boolean;
  shifts: string[];
  rows: PrintRow[];
  /** Absent the whole day (the usual shift is not shown then). */
  absent: boolean;
  /** Not in and nobody booked: one line on paper. */
  away: boolean;
  googleUnavailable: boolean;
};

const SI_MOBILE = /^\+386(3[01]|4[01]|51|6[4589]|7[01])(\d{3})(\d{3})$/;
const SI_LANDLINE = /^\+386([1-57])(\d{3})(\d{2})(\d{2})$/;

/** A stored Slovenian number the way it is dialled at home ("041 123 456"); any other number stays as stored. */
export function printPhone(phone: string): string {
  return phone.replace(SI_MOBILE, "0$1 $2 $3").replace(SI_LANDLINE, "0$1 $2 $3 $4");
}

export function printDayModel(view: PrintDayInput): PrintWorker[] {
  const tz = view.timeZone;
  const day = view.days[0];
  if (!day) return [];
  const bounds = dayBounds(day.date, tz);
  const hm = (ms: number) => formatHm(ms, tz);
  const span = (i: Interval) => `${hm(i.start)}–${i.end === bounds.end ? "24:00" : hm(i.end)}`;
  const block = (kind: "busy" | "time_off", i: Interval) => ({
    start: i.start,
    row: {
      kind,
      key: `${kind}-${i.start}`,
      time: i.start <= bounds.start && i.end >= bounds.end ? null : span(i),
    } as PrintRow,
  });

  return day.columns.map((column) => {
    const bookings = day.bookings
      .filter((b) => b.memberId === column.memberId && !b.cancelled)
      .map((b) => {
        const interval = { start: Date.parse(b.start), end: Date.parse(b.end) };
        const row: PrintRow = {
          kind: "booking",
          key: `booking-${b.bookingId}`,
          time: span(interval),
          customer: b.customer.name,
          phone: b.customer.phone === null ? null : printPhone(b.customer.phone),
          noContact: !b.customer.phone && !b.customer.email, // Flowko U32d
          services: b.serviceNames.join(", "),
          // Flowko U36: joined like in the details, so one waiting time is one line on paper too.
          waiting: visitLines(b.steps ?? [])
            .filter((s) => s.kind === "processing")
            .map((s) => ({ from: hm(Date.parse(s.start)), to: hm(Date.parse(s.end)) })),
          noShow: b.noShow,
        };
        return { start: interval.start, row };
      });
    // A day of absence keeps the usual shift in the desk's answer; on paper only the absence counts.
    const absent = column.timeOff.some((i) => i.start <= bounds.start && i.end >= bounds.end);
    const rows = [
      ...(absent ? [] : column.timeOff.map((i) => block("time_off", i))),
      ...(absent ? [] : column.otherBusy.map((i) => block("busy", i))),
      ...bookings,
    ]
      .sort((a, b) => a.start - b.start)
      .map((entry) => entry.row);
    return {
      memberId: column.memberId,
      name: column.displayName,
      locked: column.locked,
      shifts: absent ? [] : column.shifts.map(span),
      rows,
      absent,
      away: (absent || column.shifts.length === 0) && rows.length === 0,
      googleUnavailable: column.googleUnavailable,
    };
  });
}
