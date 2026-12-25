// Flowko U42: a customer looks for another time on „Vaš termin“, whole screens with the server's answers supplied: the
// free times for this visit, back and forward, nothing free, times that did not load, and a visit that has changed
// meanwhile. Confirming it is in move-save.test.tsx. The calendar and the times themselves are those of the booking page (DayAndTimes.test.tsx).
import { act, screen, within } from "@testing-library/react";
import { readdirSync, readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  button,
  daysWithTimes,
  goBack,
  heading,
  ok,
  plain,
  tap,
  times,
} from "../flowko-online/booking.fixture";
import { localeStrings, localeT } from "../flowko-settings/settings.fixture";
import {
  answers,
  asked,
  DAY,
  FROM,
  OVERVIEW,
  openLink,
  page,
  present,
  show,
  UID,
  VISIT,
} from "./move.fixture";

const mocks = vi.hoisted(() => ({ lang: "sl" as "sl" | "en", refresh: vi.fn() }));
vi.mock("@calcom/lib/hooks/useLocale", () => ({
  useLocale: () => ({ t: localeT(mocks.lang), i18n: { language: mocks.lang } }),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mocks.refresh }) }));

beforeEach(() => {
  mocks.lang = "sl";
  mocks.refresh.mockReset();
  openLink();
});

const buttons = () => screen.getAllByRole("button").map(plain);
const chosenDay = () => plain(screen.getAllByRole("heading", { level: 3 })[1]);
const NONE = { ...OVERVIEW, dates: [] };

describe("„Prestavi termin“ opens the free times (U42)", () => {
  it("for this visit: what, with whom, the time it has now, the calendar and the times", async () => {
    show();
    expect(asked).toEqual([]);
    await tap("Prestavi termin");
    expect(heading()).toHaveTextContent("Izberite nov čas");
    expect(heading()).toHaveFocus();
    expect(screen.getByText("Striženje, Barvanje & nega · Maja")).toBeVisible();
    expect(present()).toBe(
      "Dosedanji termin: petek, 15. januar, ob 13:00. Velja, dokler ne potrdite novega."
    );
    expect(screen.getByRole("grid", { name: "januar 2027" })).toBeInTheDocument();
    expect(times()).toEqual(["09:00", "13:30"]);
    expect(asked).toEqual([
      { path: "pregled", input: { uid: UID, from: FROM } },
      { path: "dan", input: { uid: UID, from: FROM, date: "2027-01-15" } },
    ]);
  });

  it.each([
    ["the day of the visit", ["2027-01-13", "2027-01-15", "2027-01-19"], "petek, 15. januar"],
    ["the next day after it", ["2027-01-13", "2027-01-19", "2027-02-02"], "torek, 19. januar"],
    ["the first of all when nothing later is free", ["2027-01-13", "2027-01-14"], "sreda, 13. januar"],
  ])("the calendar opens on %s", async (_name, dates, day) => {
    answers.overview = () => ok({ ...OVERVIEW, dates });
    show();
    await tap("Prestavi termin");
    expect(chosenDay()).toBe(day);
  });

  it("another day has its own times; a tap on a time shows from when to when", async () => {
    answers.day = ({ date }) =>
      ok(date === "2027-01-19" ? { code: "ok", starts: ["2027-01-19T09:00:00.000Z"] } : DAY);
    const { container } = show();
    await tap("Prestavi termin");
    await tap("torek, 19. januar");
    expect(times()).toEqual(["10:00"]);
    await tap("10:00");
    expect(heading()).toHaveTextContent("Potrdite novi termin");
    expect(heading()).toHaveFocus();
    expect(Array.from(container.querySelectorAll("dt, dd")).map(plain)).toEqual([
      "Dosedanji termin",
      "petek, 15. januar, ob 13:00",
      "Novi termin",
      "torek, 19. januar, ob 10:00",
      "Storitve",
      "Striženje, Barvanje & nega 45 min · 25 €",
      "Izvajalec",
      "Maja",
    ]);
    expect(buttons()).toEqual(["Nazaj", "Potrdi prestavitev"]);
    // Showing it has saved nothing.
    expect(asked.map(({ path }) => path)).toEqual(["pregled", "dan", "dan"]);
  });

  it("speaks English", async () => {
    mocks.lang = "en";
    show();
    await tap("Move appointment");
    expect(heading()).toHaveTextContent("Choose a new time");
    expect(plain(screen.getByText(/^Current appointment:/))).toBe(
      "Current appointment: Friday 15 January at 13:00. It stays yours until you confirm a new one."
    );
    await tap("13:30");
    expect(heading()).toHaveTextContent("Confirm the new appointment");
    expect(button("Confirm the move")).toBeVisible();
  });
});

describe("back and forward (U42)", () => {
  it("the page's button and the phone's own back go one screen back, and the choice stays", async () => {
    show();
    await tap("Prestavi termin");
    await tap("torek, 19. januar");
    await tap("09:00");
    await goBack(() => button("Nazaj").click());
    expect(chosenDay()).toBe("torek, 19. januar");
    expect(button("09:00")).toHaveAttribute("aria-pressed", "true");
    await goBack();
    expect(buttons()).toEqual(["Prestavi termin", "Odpovej termin"]);
    expect(heading()).toHaveFocus();
    await goBack(() => window.history.forward());
    expect(chosenDay()).toBe("torek, 19. januar");
  });

  it("nothing that is chosen stands in the address or in the history; a reload starts at „Vaš termin“", async () => {
    const { unmount } = show();
    const address = window.location.href;
    await tap("Prestavi termin");
    await tap("13:30");
    expect([window.location.href, window.history.state]).toEqual([address, { flowkoStep: "confirm" }]);
    expect([localStorage.length, sessionStorage.length]).toEqual([0, 0]);
    unmount();
    asked.length = 0;
    await goBack(() => void show());
    expect(heading()).toHaveTextContent("Vaš termin");
    expect(window.history.state).toBeNull();
    // Forward leads nowhere without a choice.
    await goBack(() => window.history.go(2));
    expect(heading()).toHaveTextContent("Vaš termin");
    expect(asked).toEqual([]);
  });
});

describe("nothing free, and times that did not load (U42)", () => {
  it("nothing free: the visit still stands, and whom to call", async () => {
    answers.overview = () => ok(NONE);
    show();
    await tap("Prestavi termin");
    expect(heading()).toHaveTextContent("Ni prostih terminov");
    expect(heading()).toHaveFocus();
    expect(present()).toBe("Dosedanji termin: petek, 15. januar, ob 13:00. Še vedno velja.");
    expect(plain(screen.getByText(/Če želite termin prestaviti/))).toBe(
      "Če želite termin prestaviti, pokličite 040 000 123."
    );
    expect(screen.queryByRole("grid")).toBeNull();
    expect(screen.queryByText(/ni bilo mogoče/)).toBeNull();
  });

  it.each([
    ["the server says so", ok({ code: "failed" })],
    ["too many requests", { status: 429, body: { code: "too_many" } }],
    ["a server error", { status: 500, body: { code: "server_error" } }],
    ["no connection", new TypeError("Failed to fetch")],
  ])("the days did not load (%s): a message and „Poskusi znova“, never that nothing is free", async (_name, answer) => {
    answers.overview = () => answer;
    show();
    await tap("Prestavi termin");
    expect(screen.getByRole("alert")).toHaveTextContent("Prostih terminov ni bilo mogoče naložiti.");
    expect(heading()).toHaveTextContent("Izberite nov čas");
    expect(screen.queryByText("Ni prostih terminov")).toBeNull();
    expect(present()).toContain("Velja, dokler ne potrdite novega.");
    answers.overview = () => ok(OVERVIEW);
    await tap("Poskusi znova");
    expect(times()).toEqual(["09:00", "13:30"]);
    expect(heading()).toHaveFocus();
  });

  it("the times of one day did not load: the calendar stays, and they are asked for again", async () => {
    answers.day = () => ok({ code: "failed" });
    show();
    await tap("Prestavi termin");
    expect(screen.getByRole("alert")).toHaveTextContent("Prostih terminov ni bilo mogoče naložiti.");
    expect(screen.getByRole("grid")).toBeInTheDocument();
    answers.day = () => ok(DAY);
    await tap("Poskusi znova");
    expect(times()).toEqual(["09:00", "13:30"]);
  });
});

describe("the visit has changed meanwhile (U42)", () => {
  const NOTICE = "Termin se je medtem spremenil. Veljajo spodnji podatki.";

  it.each([
    "overview",
    "day",
  ] as const)("the %s says so: back to „Vaš termin“, which is read again and says what holds now", async (read) => {
    const { rerender } = show();
    answers[read] = () => ok({ code: "changed" });
    await goBack(() => void tap("Prestavi termin"));
    expect(heading()).toHaveTextContent("Vaš termin");
    expect(mocks.refresh).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(NOTICE)).toBeNull();

    await act(async () =>
      rerender(page({ date: "2027-01-18", time: "10:00", moveFrom: "2027-01-18T09:00:00.000Z" }))
    );
    expect(screen.getByRole("status")).toHaveTextContent(NOTICE);
    expect(daysWithTimes()).toEqual(["ponedeljek, 18. januar, ob 10:00"]);

    // From here on it is moved from its new time.
    asked.length = 0;
    answers[read] = () => ok(read === "overview" ? OVERVIEW : DAY);
    await tap("Prestavi termin");
    expect(asked[0].input).toEqual({ uid: UID, from: "2027-01-18T09:00:00.000Z" });
    expect(present()).toContain("ponedeljek, 18. januar, ob 10:00");
  });

  it("it stands where it was and cannot be moved any more: no notice, the page itself says whom to call", async () => {
    const { rerender } = show();
    answers.overview = () => ok({ code: "changed" });
    await goBack(() => void tap("Prestavi termin"));
    await act(async () => rerender(page({ moveFrom: null })));
    expect(screen.queryByText(NOTICE)).toBeNull();
    expect(buttons()).toEqual(["Odpovej termin"]);
    expect(screen.getByText(/Če želite termin prestaviti/)).toBeVisible();
  });

  it("it was cancelled: that and nothing else", async () => {
    const { rerender } = show();
    answers.overview = () => ok({ code: "changed" });
    await goBack(() => void tap("Prestavi termin"));
    await act(async () =>
      rerender(page({ state: { is: "cancelled" }, date: "2027-01-18", time: "10:00", moveFrom: null }))
    );
    expect(heading()).toHaveTextContent("Termin je odpovedan");
    expect(screen.queryByText(NOTICE)).toBeNull();
  });
});

describe("cancelling beside moving (U42)", () => {
  it("after a look at the times one tap cancels as ever, and nothing leads back to them", async () => {
    show();
    await tap("Prestavi termin");
    await goBack();
    asked.length = 0;
    await tap("Odpovej termin");
    expect(heading()).toHaveTextContent("Termin je odpovedan");
    expect(heading()).toHaveFocus();
    await goBack(() => window.history.forward());
    expect(heading()).toHaveTextContent("Termin je odpovedan");
    expect(asked).toEqual([]);
  });

  it("while the visit is being cancelled it is not moved", async () => {
    let finish: (response: Response) => void = () => undefined;
    answers.cancel = () =>
      new Promise((resolve) => {
        finish = resolve;
      });
    show();
    await tap("Odpovej termin");
    await tap("Prestavi termin");
    expect(heading()).toHaveTextContent("Vaš termin");
    await act(async () => finish(new Response("{}")));
    expect(heading()).toHaveTextContent("Termin je odpovedan");
  });
});

describe("the code of „Vaš termin“ (U42)", () => {
  const files = readdirSync(__dirname).filter(
    (file) => /\.tsx?$/.test(file) && !/\.(test|fixture)\./.test(file) && file !== "cancel-form-view.tsx"
  );
  const sources = files.map((file) => readFileSync(`${__dirname}/${file}`, "utf8"));

  it("loads nothing of the calendar, of the signed-in app or a database, and shares the booking page's parts", () => {
    const allowed = [
      /^\.\/\w/,
      /^\.\.\/flowko-online\/\w+$/,
      /^react$/,
      /^next\/navigation$/,
      /^@calcom\/lib\/(flowkoBusiness\/(online|visitDate)|hooks\/useLocale)$/,
      /^@coss\/ui\/icons$/,
      /^@calcom\/web\/lib\/flowko\/i18nRaw$/,
    ];
    // Types are free; the rules of the requests would bring the schema library to the visitor.
    const imports = sources.flatMap((source) =>
      Array.from(
        source
          .replace(/import type \{[^}]*\} from "[^"]+"/g, "")
          .matchAll(/(?:\bfrom\s+|\bimport\s*\(?\s*)"([^"]+)"/g),
        (match) => match[1]
      )
    );
    expect(imports.length).toBeGreaterThan(20);
    expect(imports.filter((path) => !allowed.some((rule) => rule.test(path)))).toEqual([]);
  });

  it("uses only texts the page is given", () => {
    const keys = sources.flatMap((source) =>
      Array.from(source.matchAll(/"(flowko_\w+)"/g), (match) => match[1])
    );
    expect(keys.length).toBeGreaterThan(10);
    for (const key of keys) {
      expect(key).toMatch(/^flowko_online_/);
      expect(localeStrings.sl[key] ?? localeStrings.sl[`${key}_other`], key).toBeDefined();
    }
  });
});

describe("on a small phone and with a keyboard (U42)", () => {
  it("everything that can be tapped is at least 44 px high, and there is a heading on every screen", async () => {
    const { container } = show();
    const check = () => {
      const targets = Array.from(container.querySelectorAll("a, button"));
      expect(targets.length).toBeGreaterThan(1);
      for (const target of targets) expect(target.className).toMatch(/\bmin-h-(11|12)(\s|$)/);
      expect(heading()).toBeVisible();
    };
    await tap("Prestavi termin");
    check();
    await tap("13:30");
    check();
    answers.save = () => ok({ code: "failed" });
    await tap("Potrdi prestavitev");
    check();
    answers.save = () => ok({ code: "taken" });
    await goBack(() => void tap("Potrdi prestavitev"));
    check();
    expect(within(container).getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(VISIT.moveFrom).toBe(FROM);
  });
});
