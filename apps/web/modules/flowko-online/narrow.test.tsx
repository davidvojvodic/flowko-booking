// Flowko U42: where a line may break on a narrow phone. A test sees no lines, so it reads what decides them: a full stop
// shares a box that never wraps with the phone number before it, and the spaces between a date and its time do not break.
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { localeT } from "../flowko-settings/settings.fixture";
import { PhoneText } from "./PhoneText";
import { useWhen } from "./useWhen";

const mocks = vi.hoisted(() => ({ lang: "sl" as "sl" | "en" }));
vi.mock("@calcom/lib/hooks/useLocale", () => ({
  useLocale: () => ({ t: localeT(mocks.lang), i18n: { language: mocks.lang } }),
}));

beforeEach(() => {
  mocks.lang = "sl";
});

describe("a phone number in a sentence (U42)", () => {
  const show = (sentence: (phone: string) => string) => {
    const { container } = render(<PhoneText phone="+38640000123" sentence={sentence} />);
    const box = screen.getByRole("link", { name: "040 000 123" }).parentElement;
    return { text: container.textContent, box: box?.textContent, wraps: !box?.className.includes("nowrap") };
  };

  it("keeps the full stop that follows it on its line", () => {
    expect(show((phone) => `Če želite termin prestaviti, pokličite ${phone}.`)).toEqual({
      text: "Če želite termin prestaviti, pokličite 040 000 123.",
      box: "040 000 123.",
      wraps: false,
    });
  });

  it("only the full stop: the next sentence may start on a new line", () => {
    expect(show((phone) => `Pokličite ${phone}. Termin lahko odpoveste tukaj.`)).toEqual({
      text: "Pokličite 040 000 123. Termin lahko odpoveste tukaj.",
      box: "040 000 123.",
      wraps: false,
    });
  });

  it("a sentence that ends with the number has nothing after it", () => {
    expect(show((phone) => `Rezervirajte po telefonu ${phone}`).box).toBe("040 000 123");
  });
});

describe("a day with its time (U42)", () => {
  function When({ date, time }: { date: string; time: string }) {
    return <p data-testid="when">{useWhen()(date, time)}</p>;
  }
  /** The text, cut where a line may break. */
  const pieces = () => screen.getByTestId("when").textContent?.split(" ");
  const plain = (text: string) => text.replaceAll("\u00a0", " ");

  it("breaks after the weekday only, never between the date and the time", () => {
    render(<When date="petek, 15. januar" time="13:00" />);
    expect(pieces()?.map(plain)).toEqual(["petek,", "15. januar, ob 13:00"]);
  });

  it("in English too", () => {
    mocks.lang = "en";
    render(<When date="Friday 15 January" time="13:00" />);
    expect(pieces()?.map(plain)).toEqual(["Friday", "15 January at 13:00"]);
  });
});
