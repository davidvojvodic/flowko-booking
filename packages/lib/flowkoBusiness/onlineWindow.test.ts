// Flowko U41: the shortest notice and the furthest day of online booking. Run with TZ=UTC.
import { wallClockToMs } from "@calcom/lib/flowkoSalon";
import { describe, expect, it } from "vitest";
import { onlineWindow } from "./onlineWindow";

const TZ = "Europe/Ljubljana";
const at = (date: string, time: string) => wallClockToMs(date, time, TZ);
const limits = { noticeMinutes: 120, horizonDays: 60 };

describe("onlineWindow", () => {
  it("2 hours of notice, asked at 10:00:59: 12:00 can still be booked; asked at 10:01 it cannot", () => {
    const start = (time: string) => onlineWindow(new Date(`2027-02-10T${time}Z`), limits, TZ).bookable.start; // 09:00Z = 10:00 in Ljubljana
    expect(start("09:00:59")).toBe(at("2027-02-10", "12:00"));
    expect(start("09:01:00")).toBe(at("2027-02-10", "12:01"));
  });

  it("60 days ahead: the 60th day after today counts in full, the day after it not at all", () => {
    const window = onlineWindow(new Date("2027-02-10T22:59:59Z"), limits, TZ); // 23:59:59 in Ljubljana
    expect(window.firstDate).toBe("2027-02-10");
    expect(window.lastDate).toBe("2027-04-11");
    expect(window.bookable.end).toBe(at("2027-04-11", "24:00"));
  });

  it("a new day opens at midnight in the salon's time zone, not in UTC", () => {
    const window = onlineWindow(new Date("2027-02-10T23:00:00Z"), limits, TZ); // 00:00 on the 11th in Ljubljana
    expect(window.firstDate).toBe("2027-02-11");
    expect(window.lastDate).toBe("2027-04-12");
  });

  it("the notice is real time across a change of the clock", () => {
    // 24 hours after Saturday 10:00 is Sunday 11:00, because the clock goes forward on 28 March 2027.
    const window = onlineWindow(
      new Date("2027-03-27T09:00:00Z"),
      { noticeMinutes: 1440, horizonDays: 14 },
      TZ
    );
    expect(window.bookable.start).toBe(at("2027-03-28", "11:00"));
    expect(window.bookable.end).toBe(at("2027-04-10", "24:00"));
  });
});
