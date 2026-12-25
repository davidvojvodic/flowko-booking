// Flowko U42: the month calendar with the times of a day, as any page can use it: it knows days and times and nothing of
// services, people or a booking. How the booking page uses it is in booking-steps.test.tsx.
import { fireEvent, render, screen, within } from "@testing-library/react";
import type { ComponentProps } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { localeT } from "../flowko-settings/settings.fixture";
import { DayAndTimes } from "./DayAndTimes";

vi.mock("@calcom/lib/hooks/useLocale", () => ({
  useLocale: () => ({ t: localeT("sl"), i18n: { language: "sl" } }),
}));

const [NINE, ONE] = ["2027-01-19T08:00:00.000Z", "2027-01-19T12:00:00.000Z"];
const on = { onPickDay: vi.fn(), onAgain: vi.fn(), onPickTime: vi.fn() };
const show = (over: Partial<ComponentProps<typeof DayAndTimes>> = {}) =>
  render(
    <DayAndTimes
      timeZone="Europe/Ljubljana"
      firstDate="2027-01-14"
      lastDate="2027-03-15"
      freeDates={["2027-01-19", "2027-01-22"]}
      date="2027-01-19"
      starts={[NINE, ONE]}
      failed={false}
      chosen={null}
      {...on}
      {...over}
    />
  );
const times = (name: string) =>
  within(screen.getByRole("list", { name }))
    .getAllByRole("button")
    .map((time) => [time.textContent, time.getAttribute("aria-pressed")]);

beforeEach(() => {
  for (const heard of Object.values(on)) heard.mockReset();
});

describe("the calendar with the times of a day (U42)", () => {
  it("shows the day and its times in the salon's zone, and says what is tapped", () => {
    show({ chosen: ONE });
    expect(screen.getByRole("grid", { name: "januar 2027" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "torek, 19. januar" })).toBeVisible();
    expect(times("Dopoldne")).toEqual([["09:00", "false"]]);
    expect(times("Popoldne")).toEqual([["13:00", "true"]]);
    fireEvent.click(screen.getByRole("button", { name: "09:00" }));
    expect(on.onPickTime.mock.calls).toEqual([[NINE]]);
    fireEvent.click(screen.getByRole("button", { name: "petek, 22. januar" }));
    expect(on.onPickDay.mock.calls).toEqual([["2027-01-22"]]);
  });

  it("on their way, did not load, and none left are three different things", () => {
    const [failed, none] = ["Prostih terminov ni bilo mogoče naložiti.", "Ni prostih terminov"];
    const { unmount } = show({ starts: null });
    expect(screen.getByTestId("flowko-online-loading")).toBeInTheDocument();
    expect([screen.queryByText(failed), screen.queryByText(none)]).toEqual([null, null]);
    unmount();

    const { unmount: next } = show({ starts: null, failed: true });
    expect(screen.getByRole("alert")).toHaveTextContent(failed);
    expect([screen.queryByTestId("flowko-online-loading"), screen.queryByText(none)]).toEqual([null, null]);
    fireEvent.click(screen.getByRole("button", { name: "Poskusi znova" }));
    expect(on.onAgain).toHaveBeenCalledTimes(1);
    next();

    show({ starts: [] });
    expect(screen.getByText(none)).toBeVisible();
    expect([screen.queryByTestId("flowko-online-loading"), screen.queryByText(failed)]).toEqual([null, null]);
  });
});
