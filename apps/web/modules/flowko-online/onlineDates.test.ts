// Flowko U41: days and times of the booking page. They are always those of the salon, whatever zone the visitor's phone
// is set to, so nothing here may read the device's own zone.
import { afterEach, describe, expect, it } from "vitest";
import {
  addDays,
  addMonths,
  dateText,
  localTime,
  monthDates,
  monthText,
  nearDateText,
  weekdayIndex,
  weekdayTexts,
} from "./onlineDates";

const plain = (text: string) => text.replaceAll("\u00a0", " ").replaceAll("\u202f", " ");
const ZONE = "Europe/Ljubljana";

afterEach(() => {
  process.env.TZ = "UTC";
});

describe("days and times of the booking page (U41)", () => {
  it.each([
    "UTC",
    "America/Los_Angeles",
    "Pacific/Auckland",
  ])("a visitor in %s reads the salon's time", (zone) => {
    process.env.TZ = zone;
    expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe(zone);
    expect(localTime("2027-01-15T12:00:00.000Z", ZONE)).toEqual({ date: "2027-01-15", time: "13:00" });
    expect(localTime("2027-07-15T06:05:00.000Z", ZONE)).toEqual({ date: "2027-07-15", time: "08:05" });
    expect(localTime("2027-01-14T23:00:00.000Z", ZONE)).toEqual({ date: "2027-01-15", time: "00:00" });
    expect(plain(dateText("2027-01-15", "sl"))).toBe("petek, 15. januar");
    expect(addDays("2027-03-27", 2)).toBe("2027-03-29"); // the clocks change in between
    expect(weekdayIndex("2027-01-18")).toBe(0);
  });

  it("dates as they are read in Slovene and in English", () => {
    expect(plain(dateText("2027-01-15", "en"))).toBe("Friday 15 January");
    expect(plain(nearDateText("2027-01-16", "sl"))).toBe("sob., 16. 1.");
    expect(plain(nearDateText("2027-01-16", "en"))).toBe("Sat 16 Jan");
    expect(plain(monthText("2027-02", "sl"))).toBe("februar 2027");
    expect(plain(monthText("2027-02", "en"))).toBe("February 2027");
  });

  it("the week starts on Monday in both languages", () => {
    expect(weekdayTexts("sl").map((day) => day.short)).toEqual([
      "pon",
      "tor",
      "sre",
      "čet",
      "pet",
      "sob",
      "ned",
    ]);
    expect(weekdayTexts("sl")[2].long).toBe("sreda");
    expect(weekdayTexts("en").map((day) => day.short)).toEqual([
      "Mon",
      "Tue",
      "Wed",
      "Thu",
      "Fri",
      "Sat",
      "Sun",
    ]);
  });

  it("months across the year, and their days", () => {
    expect(addMonths("2026-12", 1)).toBe("2027-01");
    expect(addMonths("2027-01", -1)).toBe("2026-12");
    expect(monthDates("2027-02")).toHaveLength(28);
    expect(monthDates("2028-02").at(-1)).toBe("2028-02-29");
    expect(monthDates("2027-01")[0]).toBe("2027-01-01");
  });
});
