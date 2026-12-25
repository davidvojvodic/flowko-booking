// Flowko U41: the month calendar of the step „Čas“: Monday first, only days with a free time can be chosen and the others
// say why not, and all of it works from the keyboard.
import { fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { localeT } from "../flowko-settings/settings.fixture";
import { MonthGrid } from "./MonthGrid";

vi.mock("@calcom/lib/hooks/useLocale", () => ({
  useLocale: () => ({ t: localeT("sl"), i18n: { language: "sl" } }),
}));

const FREE = ["2027-01-15", "2027-01-19", "2027-01-29", "2027-02-02"];
const onPick = vi.fn();
function Calendar({ value = "2027-01-15" }: { value?: string }) {
  const [date, setDate] = useState(value);
  const pick = (next: string) => {
    onPick(next);
    setDate(next);
  };
  return (
    <MonthGrid firstDate="2027-01-14" lastDate="2027-03-15" freeDates={FREE} value={date} onPick={pick} />
  );
}

beforeEach(() => {
  onPick.mockReset();
});

const plain = (text: string | null | undefined) => text?.replaceAll("\u00a0", " ");
const day = (name: string) => screen.getByRole("button", { name });
const press = (key: string) => fireEvent.keyDown(document.activeElement ?? document.body, { key });
const focused = () => plain(document.activeElement?.getAttribute("aria-label"));
const title = () => plain(screen.getByRole("heading").textContent);
const NONE = ", ni prostih terminov";

describe("the month calendar (U41)", () => {
  it("shows the month of the chosen day with the week from Monday", () => {
    render(<Calendar />);
    expect(title()).toBe("januar 2027");
    const grid = screen.getByRole("grid", { name: "januar 2027" });
    expect(
      within(grid)
        .getAllByRole("columnheader")
        .map((head) => head.textContent)
    ).toEqual(["pon", "tor", "sre", "čet", "pet", "sob", "ned"]);
    // 1 January 2027 is a Friday
    const [, firstWeek] = within(grid).getAllByRole("row");
    expect(
      within(firstWeek)
        .getAllByRole("gridcell")
        .map((cell) => cell.textContent)
    ).toEqual(["", "", "", "", "1", "2", "3"]);
    expect(within(grid).getAllByRole("button")).toHaveLength(31);
  });

  it("only days with a free time can be chosen; the others say that they have none", () => {
    render(<Calendar />);
    expect(day("petek, 15. januar").closest("td")).toHaveAttribute("aria-selected", "true");
    fireEvent.click(day("torek, 19. januar"));
    expect(onPick.mock.calls).toEqual([["2027-01-19"]]);
    expect(day("torek, 19. januar").closest("td")).toHaveAttribute("aria-selected", "true");
    expect(day("petek, 15. januar").closest("td")).toHaveAttribute("aria-selected", "false");

    const taken = day(`sobota, 16. januar${NONE}`);
    expect(taken).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(taken);
    expect(onPick).toHaveBeenCalledTimes(1);
  });

  it("goes from month to month within the time that can be booked", () => {
    render(<Calendar />);
    const [back, next] = [day("Prejšnji mesec"), day("Naslednji mesec")];
    expect(back).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(back);
    expect(title()).toBe("januar 2027");
    next.focus();
    fireEvent.click(next);
    expect(title()).toBe("februar 2027");
    fireEvent.click(next);
    expect(title()).toBe("marec 2027");
    expect(next).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(next);
    expect(title()).toBe("marec 2027");
    expect(next).toHaveFocus(); // the arrow keeps the focus, also at the end
    expect(back).not.toHaveAttribute("aria-disabled", "true");
  });

  it("one day of the grid takes the focus: the chosen one, else the first free one, else the first", () => {
    render(<Calendar />);
    const stops = () =>
      within(screen.getByRole("grid"))
        .getAllByRole("button")
        .filter((button) => button.tabIndex === 0)
        .map((button) => plain(button.getAttribute("aria-label")));
    expect(stops()).toEqual(["petek, 15. januar"]);
    fireEvent.click(day("Naslednji mesec"));
    expect(stops()).toEqual(["torek, 2. februar"]);
    fireEvent.click(day("Naslednji mesec"));
    expect(stops()).toEqual([`ponedeljek, 1. marec${NONE}`]);
  });

  it("arrows, Home, End and Page keys move the focus, across months too, and stay in the bookable time", () => {
    render(<Calendar />);
    day("petek, 15. januar").focus();
    const walk: [string, string][] = [
      ["ArrowRight", `sobota, 16. januar${NONE}`],
      ["ArrowLeft", "petek, 15. januar"],
      ["ArrowDown", `petek, 22. januar${NONE}`],
      ["ArrowUp", "petek, 15. januar"],
      ["Home", `četrtek, 14. januar${NONE}`], // Monday is before the first day that can be booked
      ["End", `nedelja, 17. januar${NONE}`],
      ["PageDown", `sreda, 17. februar${NONE}`],
      ["Home", `ponedeljek, 15. februar${NONE}`],
      ["PageDown", `ponedeljek, 15. marec${NONE}`],
      ["ArrowRight", `ponedeljek, 15. marec${NONE}`],
      ["PageDown", `ponedeljek, 15. marec${NONE}`],
      ["PageUp", `ponedeljek, 15. februar${NONE}`],
      ["PageUp", "petek, 15. januar"],
      ["PageUp", `četrtek, 14. januar${NONE}`],
    ];
    for (const [key, name] of walk) {
      press(key);
      expect([key, focused()]).toEqual([key, name]);
    }
    expect(title()).toBe("januar 2027");
    expect(onPick).not.toHaveBeenCalled();
  });

  it("from the 31st a shorter month ends at its last day; other keys are left to the browser", () => {
    render(<Calendar value="2027-01-29" />);
    day("petek, 29. januar").focus();
    press("ArrowRight");
    press("ArrowRight");
    expect(focused()).toBe(`nedelja, 31. januar${NONE}`);
    press("PageDown");
    expect(focused()).toBe(`nedelja, 28. februar${NONE}`);
    expect(fireEvent.keyDown(document.activeElement as Element, { key: "Tab" })).toBe(true);
    expect(fireEvent.keyDown(document.activeElement as Element, { key: "ArrowUp" })).toBe(false);
  });

  it("every day and arrow is at least 44 px high", () => {
    render(<Calendar />);
    for (const button of screen.getAllByRole("button")) expect(button.className).toMatch(/\bmin-h-11\b/);
  });
});
