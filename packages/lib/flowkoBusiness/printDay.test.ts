// Flowko U32a: the printed day's model (pure). Run under TZ=UTC; the zone is explicit.
import { localInterval, wallClockToMs } from "@calcom/lib/flowkoSalon";
import { describe, expect, it } from "vitest";
import { type PrintDayInput, printDayModel, printPhone } from "./printDay";

const TZ = "Europe/Ljubljana";
const DATE = "2026-11-16";
const iso = (time: string, date = DATE) => new Date(wallClockToMs(date, time, TZ)).toISOString();
const iv = (from: string, to: string, date = DATE) => localInterval(date, from, to, TZ);
const wholeDay = (date = DATE, next = "2026-11-17") => ({
  start: wallClockToMs(date, "00:00", TZ),
  end: wallClockToMs(next, "00:00", TZ),
});

type Day = PrintDayInput["days"][number];
const column = (over: Partial<Day["columns"][number]> = {}): Day["columns"][number] => ({
  memberId: 1,
  displayName: "Ana",
  locked: false,
  shifts: [iv("08:00", "16:00")],
  timeOff: [],
  otherBusy: [],
  googleUnavailable: false,
  ...over,
});
const booking = (over: Partial<Day["bookings"][number]> = {}): Day["bookings"][number] => ({
  bookingId: 1,
  memberId: 1,
  start: iso("11:00"),
  end: iso("11:30"),
  customer: { name: "Luka Novak", phone: "+38640123456", email: null },
  serviceNames: ["Moško striženje"],
  steps: null,
  noShow: false,
  cancelled: null,
  ...over,
});
const model = (day: Partial<Day>, date = DATE) =>
  printDayModel({ timeZone: TZ, days: [{ date, columns: [column()], bookings: [], ...day }] });

describe("printDayModel (Flowko U32a)", () => {
  it("lists a worker's bookings by start, with times, customer, phone and services", () => {
    const [ana] = model({
      bookings: [
        booking({ bookingId: 2, start: iso("13:00"), end: iso("13:30") }),
        booking({ serviceNames: ["Moško striženje", "Brada"] }),
      ],
    });
    expect(ana.shifts).toEqual(["08:00–16:00"]);
    expect(ana.rows).toEqual([
      {
        kind: "booking",
        key: "booking-1",
        time: "11:00–11:30",
        customer: "Luka Novak",
        phone: "040 123 456",
        noContact: false,
        services: "Moško striženje, Brada",
        waiting: [],
        noShow: false,
      },
      expect.objectContaining({ key: "booking-2", time: "13:00–13:30" }),
    ]);
  });

  const step = (kind: "busy" | "processing", from: string, to: string) => ({
    kind,
    start: iso(from),
    end: iso(to),
    serviceName: "Barvanje",
  });

  it("a colouring with a customer in its gap is two rows, and the first names the gap", () => {
    const [ana] = model({
      bookings: [
        booking({ bookingId: 2, start: iso("09:30"), end: iso("10:00") }),
        booking({
          start: iso("09:00"),
          end: iso("10:40"),
          serviceNames: ["Barvanje"],
          steps: [
            step("busy", "09:00", "09:30"),
            step("processing", "09:30", "10:10"),
            step("busy", "10:10", "10:40"),
          ],
        }),
      ],
    });
    expect(ana.rows).toMatchObject([
      { key: "booking-1", time: "09:00–10:40", waiting: [{ from: "09:30", to: "10:10" }] },
      { key: "booking-2", time: "09:30–10:00", waiting: [] },
    ]);
  });

  // Flowko U36
  it("two waiting steps in a row are one waiting time, like in the details", () => {
    const [ana] = model({
      bookings: [
        booking({
          start: iso("09:00"),
          end: iso("10:40"),
          steps: [
            step("busy", "09:00", "09:30"),
            step("processing", "09:30", "09:50"),
            step("processing", "09:50", "10:10"),
            step("busy", "10:10", "10:40"),
          ],
        }),
      ],
    });
    expect(ana.rows).toMatchObject([{ waiting: [{ from: "09:30", to: "10:10" }] }]);
  });

  it("leaves out a cancelled booking and keeps a no-show with its mark", () => {
    const [ana] = model({
      bookings: [booking({ cancelled: { by: "customer" } }), booking({ bookingId: 2, noShow: true })],
    });
    expect(ana.rows).toMatchObject([{ key: "booking-2", noShow: true }]);
  });

  it("busy time and a short absence are rows with times only; busy all day has no times", () => {
    const [ana] = model({
      columns: [column({ otherBusy: [iv("12:00", "13:00")], timeOff: [iv("08:00", "09:00")] })],
    });
    expect(ana.rows).toEqual([
      { kind: "time_off", key: `time_off-${iv("08:00", "09:00").start}`, time: "08:00–09:00" },
      { kind: "busy", key: `busy-${iv("12:00", "13:00").start}`, time: "12:00–13:00" },
    ]);
    const [busy] = model({ columns: [column({ otherBusy: [wholeDay()] })] });
    expect(busy.rows).toMatchObject([{ kind: "busy", time: null }]);
  });

  it("a whole day of absence hides the usual shift: one line, or the bookings still on that day", () => {
    const absence = { timeOff: [wholeDay()], otherBusy: [iv("12:00", "13:00")] };
    const [away, booked] = model({
      columns: [column(absence), column({ ...absence, memberId: 2 })],
      bookings: [booking({ memberId: 2 })],
    });
    expect(away).toMatchObject({ absent: true, away: true, shifts: [], rows: [] });
    expect(booked).toMatchObject({ absent: true, away: false, shifts: [], rows: [{ key: "booking-1" }] });
  });

  it("an interval up to midnight ends at 24:00", () => {
    const evening = { start: wallClockToMs(DATE, "20:00", TZ), end: wholeDay().end };
    const [ana] = model({ columns: [column({ otherBusy: [evening] })] });
    expect(ana.rows).toMatchObject([{ time: "20:00–24:00" }]);
  });

  it("marks who is away: no shift and no rows is one line, a booking outside the shift still prints", () => {
    const [off, outside, empty] = model({
      columns: [column({ shifts: [] }), column({ memberId: 2, shifts: [] }), column({ memberId: 3 })],
      bookings: [booking({ memberId: 2 })],
    });
    expect(off).toMatchObject({ away: true, rows: [] });
    expect(outside).toMatchObject({ away: false });
    expect(outside.rows).toHaveLength(1);
    expect(empty).toMatchObject({ away: false, rows: [], shifts: ["08:00–16:00"] });
  });

  it("keeps the roster order of eight workers, a locked one and an unread Google calendar included", () => {
    const columns = [5, 3, 8, 1, 2, 7, 4, 6].map((memberId) =>
      column({
        memberId,
        displayName: `D${memberId}`,
        locked: memberId === 6,
        googleUnavailable: memberId === 3,
      })
    );
    const workers = model({ columns, bookings: [booking({ memberId: 6, steps: null })] });
    expect(workers.map((w) => w.name)).toEqual(["D5", "D3", "D8", "D1", "D2", "D7", "D4", "D6"]);
    expect(workers[7]).toMatchObject({ locked: true, rows: [{ key: "booking-1" }] });
    expect(workers[1].googleUnavailable).toBe(true);
  });

  it("uses wall-clock times on the day the clocks change", () => {
    const day = "2026-10-25";
    const [ana] = model(
      {
        columns: [column({ shifts: [iv("08:00", "16:00", day)], timeOff: [wholeDay(day, "2026-10-26")] })],
        bookings: [booking({ start: iso("09:00", day), end: iso("09:30", day) })],
      },
      day
    );
    expect(ana.absent).toBe(true);
    expect(ana.rows).toMatchObject([{ time: "09:00–09:30" }]);
  });
});

describe("printPhone (Flowko U32a)", () => {
  it.each([
    ["+38641123456", "041 123 456"],
    ["+38670123456", "070 123 456"],
    ["+38612345678", "01 234 56 78"],
    ["+38651123456", "051 123 456"],
    ["+385911234567", "+385911234567"],
    ["+3864112345", "+3864112345"],
  ])("%s prints as %s", (stored, printed) => {
    expect(printPhone(stored)).toBe(printed);
  });
});
