import { describe, expect, it } from "vitest";
import { dateOfReceipt, fullVisitDate, shortVisitDate, visitDate } from "./visitDate";

// Flowko U41: the dates a customer and the salon read about one visit.
describe("the date of a visit in words (U41)", () => {
  it.each([
    ["2027-01-15", "petek, 15. januar", "petek, 15. januar 2027", "15. januarja 2027"],
    ["2026-12-31", "četrtek, 31. december", "četrtek, 31. december 2026", "31. decembra 2026"],
    ["2028-02-29", "torek, 29. februar", "torek, 29. februar 2028", "29. februarja 2028"],
    ["2027-05-02", "nedelja, 2. maj", "nedelja, 2. maj 2027", "2. maja 2027"],
    ["2027-08-07", "sobota, 7. avgust", "sobota, 7. avgust 2027", "7. avgusta 2027"],
  ])("%s in Slovene", (date, short, full, receipt) => {
    expect([visitDate(date, "sl"), fullVisitDate(date, "sl"), dateOfReceipt(date, "sl")]).toEqual([
      short,
      full,
      receipt,
    ]);
  });

  it("in English", () => {
    expect(visitDate("2027-01-15", "en")).toBe("Friday 15 January");
    expect([shortVisitDate("2027-01-05"), shortVisitDate("2027-12-31")]).toEqual(["5. 1.", "31. 12."]);
    expect(fullVisitDate("2027-01-15", "en")).toBe("Friday 15 January 2027");
    expect(dateOfReceipt("2027-01-14", "en")).toBe("14 January 2027");
  });
});
