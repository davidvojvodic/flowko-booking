// Flowko U41: the starts offered to customers, stricter than the calendar's own (freeStarts). Run with TZ=UTC.
import { describe, expect, it } from "vitest";
import { freeStarts, type OnlineRules, type OnlineWorkerDay, onlineStarts } from "./availability";
import type { Interval, Ms } from "./intervals";
import { placeSteps, type ServiceStep } from "./steps";
import { dayBounds, localInterval, wallClockToMs } from "./time";

const TZ = "Europe/Ljubljana";
const D = "2027-02-10";
const t = (hm: string): Ms => wallClockToMs(D, hm, TZ);
const span = (from: string, to: string): Interval => localInterval(D, from, to, TZ);
const clock = (ms: Ms): string =>
  new Intl.DateTimeFormat("sl-SI", { timeZone: TZ, hour: "2-digit", minute: "2-digit" }).format(ms);

const CUT: ServiceStep[] = [{ kind: "busy", minutes: 30 }];
const COLOUR: ServiceStep[] = [
  { kind: "busy", minutes: 25 },
  { kind: "processing", minutes: 40 },
  { kind: "busy", minutes: 30 },
];

const rules = (over: Partial<OnlineRules> = {}): OnlineRules => ({
  opening: [span("08:00", "12:00")],
  slotStepMinutes: 30,
  day: dayBounds(D, TZ),
  bookable: { start: t("00:00"), end: t("24:00") },
  ...over,
});
const worker = (over: Partial<OnlineWorkerDay> = {}): OnlineWorkerDay => ({
  shifts: [span("08:00", "12:00")],
  timeOff: [],
  bookings: [],
  externalBusy: [],
  ...over,
});
const visit = (from: string, to: string) => ({ start: t(from), end: t(to), onCalendar: true });
const online = (day: OnlineWorkerDay, steps = CUT, r = rules()) => onlineStarts(day, steps, r).map(clock);
const forStaff = (day: OnlineWorkerDay, steps = CUT) =>
  freeStarts(day, steps, { ...rules(), minimumNoticeMinutes: 0, now: t("00:00") }).map(clock);

describe("onlineStarts: which starts a customer is offered", () => {
  it("offers the salon's grid inside the hours", () => {
    expect(online(worker())).toEqual([
      "08:00",
      "08:30",
      "09:00",
      "09:30",
      "10:00",
      "10:30",
      "11:00",
      "11:30",
    ]);
  });

  it("offers the moment a visit ends off the grid", () => {
    expect(online(worker({ bookings: [visit("08:00", "09:50")] }))).toEqual([
      "09:50",
      "10:00",
      "10:30",
      "11:00",
      "11:30",
    ]);
  });

  it("offers the moment the waiting time of a visit begins, and the grid inside it", () => {
    const start = t("08:00");
    const bookings = [
      { start, end: t("09:35"), steps: placeSteps(start, COLOUR), onCalendar: true }, // waits 08:25 to 09:05
    ];
    expect(online(worker({ bookings }))).toEqual([
      "08:25",
      "08:30",
      "09:35",
      "10:00",
      "10:30",
      "11:00",
      "11:30",
    ]);
  });

  it("does not offer the end of a private event, which staff are still offered", () => {
    const day = worker({ externalBusy: [span("08:00", "09:10")] });
    expect(forStaff(day)[0]).toBe("09:10");
    expect(online(day)[0]).toBe("09:30");
  });

  it("does not offer the end of an absence off the grid", () => {
    const day = worker({ timeOff: [span("08:00", "10:20")] });
    expect(forStaff(day)[0]).toBe("10:20");
    expect(online(day)[0]).toBe("10:30");
  });

  it("does not offer the beginning of a shift off the grid", () => {
    const day = worker({ shifts: [span("08:10", "12:00")] });
    expect(forStaff(day)[0]).toBe("08:10");
    expect(online(day)[0]).toBe("08:30");
  });

  it("does not offer the end of a booking that is not on the salon's calendar, but keeps its time taken", () => {
    const day = worker({ bookings: [{ ...visit("08:00", "09:50"), onCalendar: false }] });
    expect(forStaff(day)[0]).toBe("09:50");
    expect(online(day)[0]).toBe("10:00");
  });

  it("does not offer the end of a visit while a private event runs on, nor the end of that event", () => {
    const day = worker({ bookings: [visit("08:00", "09:10")], externalBusy: [span("09:00", "09:40")] });
    expect(online(day)[0]).toBe("10:00");
  });

  it("starts with the first minute that keeps the notice and stops at the end of the furthest day", () => {
    const from = (start: Ms) => online(worker(), CUT, rules({ bookable: { start, end: t("24:00") } }))[0];
    expect(from(t("09:30"))).toBe("09:30");
    expect(from(t("09:31"))).toBe("10:00");
    const until = (end: Ms) =>
      online(worker(), CUT, rules({ bookable: { start: t("00:00") - 60_000, end } }));
    expect(until(t("00:00"))).toEqual([]);
    expect(until(t("24:00"))).toHaveLength(8);
  });
});
