// Flowko U41: from the services to the time on the booking page, whole screen with the two reads supplied: who can do the
// choice and from when, the days and times in the salon's zone, what stands there when nothing is free and when the
// times did not load, and the way back and forward with the page's buttons and with the phone's own.
import { act, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { localeT } from "../flowko-settings/settings.fixture";
import {
  MAJA,
  PETRA,
  NINE,
  OVERVIEW,
  DAY,
  PAGE,
  type Overview,
  type Answer,
  answers,
  asked,
  bar,
  button,
  choose,
  goBack,
  heading,
  ok,
  openSalon,
  people,
  plain,
  show,
  tap,
  times,
  toDetails,
  toPeople,
  toTimes,
} from "./booking.fixture";
import OnlinePageView from "./online-page-view";

const mocks = vi.hoisted(() => ({ lang: "sl" as "sl" | "en", refresh: vi.fn() }));
vi.mock("@calcom/lib/hooks/useLocale", () => ({
  useLocale: () => ({ t: localeT(mocks.lang), i18n: { language: mocks.lang } }),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mocks.refresh }) }));

beforeEach(() => {
  mocks.lang = "sl";
  mocks.refresh.mockReset();
  openSalon();
});
afterEach(() => {
  vi.unstubAllGlobals();
  process.env.TZ = "UTC";
});

describe("choosing a person (U41)", () => {
  it("asks who can do the choice, in the salon's order, and shows everybody's first free time", async () => {
    show();
    await toPeople("Barvanje", "Striženje");
    expect(asked).toEqual([{ path: "pregled", input: { slug: "salon-lina", serviceIds: [10, 11] } }]);
    expect(plain(heading())).toBe("Izberite izvajalca");
    expect(people()).toEqual([
      "Kdorkoli Prvi prosti termin: danes ob 15:15",
      "Maja Prvi prosti termin: jutri ob 08:00",
      "Petra Žagar-Novak Prvi prosti termin: danes ob 15:15",
      "Nejc Prvi prosti termin: sob., 16. 1., ob 09:00",
    ]);
    expect(bar()).toBe("Striženje, Barvanje & nega 2 h 30 min · 50 €");
    expect(screen.queryByRole("button", { name: "Naprej" })).toBeNull();
  });

  it("somebody without a free time says so; one person alone has no „Kdorkoli“ beside", async () => {
    const [, petra] = OVERVIEW.workers;
    answers.overview = () => ok({ ...OVERVIEW, workers: [{ ...petra, firstStart: null, dates: [] }] });
    show();
    await toPeople("Manikura"); // only Petra does it
    expect(people()).toEqual(["Petra Žagar-Novak Ni prostih terminov"]);
  });

  it("while the times are on their way nobody is offered", async () => {
    let arrive: (answer: Answer) => void = () => undefined;
    answers.overview = () =>
      new Promise((resolve) => {
        arrive = resolve;
      });
    show();
    await toPeople();
    expect(screen.queryByRole("list", { name: "Izberite izvajalca" })).toBeNull();
    expect(screen.getByTestId("flowko-online-loading")).toBeInTheDocument();
    await act(async () => arrive(ok(OVERVIEW)));
    expect(people()).toHaveLength(4);
    expect(screen.queryByTestId("flowko-online-loading")).toBeNull();
  });
});

describe("choosing a time (U41)", () => {
  it("the first free day is chosen on arrival, its times stand under „Dopoldne“ and „Popoldne“", async () => {
    show();
    await toTimes();
    expect(plain(heading())).toBe("Izberite čas");
    expect(screen.getByText("Striženje · Maja")).toBeVisible();
    expect(asked.at(-1)).toEqual({
      path: "dan",
      input: { slug: "salon-lina", serviceIds: [10], workerId: MAJA, date: "2027-01-15" },
    });
    await tap("torek, 19. januar");
    expect(asked.at(-1)?.input).toMatchObject({ workerId: MAJA, date: "2027-01-19" });
    expect(screen.getByRole("heading", { name: "torek, 19. januar" })).toBeVisible();
    const part = (name: string) =>
      within(screen.getByRole("list", { name })).getAllByRole("button").map(plain);
    expect(part("Dopoldne")).toEqual(["09:00", "11:45"]);
    expect(part("Popoldne")).toEqual(["13:00"]);
    expect(button("sobota, 16. januar, ni prostih terminov")).toHaveAttribute("aria-disabled", "true");
  });

  it("a half of the day without a time is not named", async () => {
    answers.day = () => ok({ ...DAY, starts: [NINE] });
    show();
    await toTimes();
    expect(screen.getByText("Dopoldne")).toBeVisible();
    expect(screen.queryByText("Popoldne")).toBeNull();
  });

  it("„Kdorkoli“ has the days of everybody", async () => {
    show();
    await toTimes(/^Kdorkoli/);
    expect(asked.at(-1)?.input).toMatchObject({ workerId: null, date: "2027-01-14" });
    for (const name of ["petek, 15. januar", "sobota, 16. januar", "torek, 19. januar"]) {
      expect(button(name)).not.toHaveAttribute("aria-disabled");
    }
    await tap("torek, 19. januar");
    await tap("09:00");
    expect(screen.getByText("Kdorkoli, ime izvajalca bo v potrdilu")).toBeVisible();
  });

  it("a visitor whose phone is in another time zone sees the salon's days and times", async () => {
    process.env.TZ = "America/Los_Angeles";
    expect(new Date(NINE).getHours()).toBe(0);
    show();
    await toPeople();
    expect(people()[1]).toBe("Maja Prvi prosti termin: jutri ob 08:00");
    await tap(/^Maja/);
    await tap("torek, 19. januar");
    expect(times()).toEqual(["09:00", "11:45", "13:00"]);
    await tap("13:00");
    expect(plain(screen.getByText(/, ob 13:00$/))).toBe("torek, 19. januar, ob 13:00");
  });

  it("the time leads to the details: services, price, day, person, and the salon's privacy notice", async () => {
    show();
    await toDetails();
    expect(plain(heading())).toBe("Vaši podatki");
    const summary = screen.getByTestId("flowko-online-summary");
    expect(within(summary).getAllByRole("definition").map(plain)).toEqual([
      "25 €",
      "torek, 19. januar, ob 13:00",
      "Maja",
      "25 €",
    ]);
    expect(within(summary).getAllByRole("term").map(plain)).toEqual([
      "Striženje",
      "Čas",
      "Izvajalec",
      "Skupaj 45 min",
    ]);
    // a list of terms is read as one only with its rows directly inside
    for (const term of within(summary).getAllByRole("term")) {
      expect(term.parentElement?.parentElement).toBe(summary);
    }
    const notice = screen.getByRole("link", { name: "Obvestilo o zasebnosti" });
    expect(notice).toHaveAttribute("href", "/salon-lina/zasebnost");
    expect(notice).toHaveAttribute("target", "_blank");
    expect(notice).toHaveAttribute("rel", "noreferrer");
  });
});

describe("nothing free, and times that did not load (U41)", () => {
  const nobodyBut = (...free: number[]) => ({
    ...OVERVIEW,
    workers: OVERVIEW.workers.map((worker) =>
      free.includes(worker.id) ? worker : { ...worker, firstStart: null, dates: [] }
    ),
  });
  const FAILED = "Prostih terminov ni bilo mogoče naložiti.";
  const message = () => plain(screen.getByText(/^V naslednjih/));

  it("nothing free for one person: another person or a call", async () => {
    answers.overview = () => ok(nobodyBut(PETRA));
    show();
    await toTimes();
    expect(message()).toBe(
      "V naslednjih 60 dneh ni prostih terminov. Izberite drugega izvajalca ali pokličite 040 000 123."
    );
    expect(screen.queryByRole("grid")).toBeNull();
    expect(screen.queryByText(FAILED)).toBeNull();
    expect(asked.map(({ path }) => path)).toEqual(["pregled"]);
    await goBack(() => fireEvent.click(button("Izberi drugega izvajalca")));
    expect(plain(heading())).toBe("Izberite izvajalca");
  });

  it("nothing free for anybody: a call", async () => {
    answers.overview = () => ok(nobodyBut());
    show();
    await toTimes(/^Kdorkoli/);
    expect(message()).toBe("V naslednjih 60 dneh ni prostih terminov. Pokličite 040 000 123.");
    expect(screen.queryByRole("button", { name: "Izberi drugega izvajalca" })).toBeNull();
  });

  const failures: [string, Answer][] = [
    ["the server could not read the times", ok({ code: "failed" })],
    ["too many requests", { status: 429, body: { code: "too_many" } }],
    ["an error of the server", { status: 500, body: { code: "server_error" } }],
    ["no connection", new TypeError("Failed to fetch")],
    ["an answer that is none", ok("<html>")],
  ];
  it.each(failures)("%s: the people did not load, and trying again helps", async (_name, failure) => {
    answers.overview = () => failure;
    show();
    await toPeople();
    expect(screen.getByRole("alert")).toHaveTextContent(FAILED);
    expect(screen.queryByText(/ni prostih terminov/i)).toBeNull();
    answers.overview = () => ok(OVERVIEW);
    await tap("Poskusi znova");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(people()).toHaveLength(4);
  });

  it.each(failures)("%s: the times of a day did not load, the calendar stays", async (_name, failure) => {
    answers.day = () => failure;
    show();
    await toTimes();
    expect(screen.getByRole("alert")).toHaveTextContent(FAILED);
    expect(screen.getByRole("grid")).toBeInTheDocument();
    expect(screen.queryByText("Ni prostih terminov")).toBeNull();
    answers.day = () => ok(DAY);
    await tap("Poskusi znova");
    expect(times()).toHaveLength(3);
  });

  it("a day whose last time has just gone has none, which is no failure", async () => {
    answers.day = () => ok({ ...DAY, starts: [] });
    show();
    await toTimes();
    expect(screen.getByText("Ni prostih terminov")).toBeVisible();
    expect(screen.queryByText(FAILED)).toBeNull();
  });

  it("an old answer that arrives after a newer question is ignored", async () => {
    const waiting = new Map<string, (answer: Answer) => void>();
    answers.day = ({ date }) => new Promise((resolve) => waiting.set(date, resolve));
    show();
    await toTimes();
    await tap("torek, 19. januar");
    await act(async () => waiting.get("2027-01-19")?.(ok(DAY)));
    expect(times()).toEqual(["09:00", "11:45", "13:00"]);
    await act(async () => waiting.get("2027-01-15")?.(ok({ ...DAY, starts: ["2027-01-15T07:00:00.000Z"] })));
    expect(times()).toEqual(["09:00", "11:45", "13:00"]);
  });

  it("the offer changed meanwhile: the list is loaded again and says so", async () => {
    answers.overview = () => ok({ code: "changed" });
    const { rerender } = show();
    await choose("Striženje", "Barvanje");
    await goBack(() => fireEvent.click(button("Naprej")));
    expect(plain(heading())).toBe("Izberite storitve");
    expect(screen.getByRole("alert")).toHaveTextContent("Ponudba se je medtem spremenila. Preverite izbiro.");
    expect(mocks.refresh).toHaveBeenCalledTimes(1);

    rerender(<OnlinePageView page={{ ...PAGE, services: PAGE.services.slice(1) }} slug="salon-lina" />);
    expect(bar()).toBe("Barvanje & nega 1 h 45 min · 25 €");
    answers.overview = () => ok(OVERVIEW);
    await tap("Naprej");
    expect(asked.at(-1)?.input.serviceIds).toEqual([11]);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("switched off meanwhile: the phone", async () => {
    answers.overview = () => ok({ code: "off" });
    show();
    await choose("Striženje");
    await goBack(() => fireEvent.click(button("Naprej")));
    expect(plain(heading())).toBe("Rezervacija termina");
    expect(screen.getByRole("link", { name: "Pokliči 040 000 123" })).toBeVisible();
  });
});

describe("back and forward (U41)", () => {
  const current = () =>
    screen
      .getAllByRole("listitem")
      .filter((item) => item.getAttribute("aria-current") === "step")
      .map(plain);

  it("the phone's own back goes one step back with every choice kept, and forward again", async () => {
    show();
    await toDetails();
    await goBack();
    expect(plain(heading())).toBe("Izberite čas");
    expect(button("torek, 19. januar").closest("td")).toHaveAttribute("aria-selected", "true");
    expect(button("13:00")).toHaveAttribute("aria-pressed", "true");
    await goBack();
    expect(plain(heading())).toBe("Izberite izvajalca");
    expect(button(/^Maja/)).toHaveAttribute("aria-pressed", "true");
    await goBack();
    expect(plain(heading())).toBe("Izberite storitve");
    expect(button(/^Striženje/)).toHaveAttribute("aria-pressed", "true");
    for (const title of ["Izberite izvajalca", "Izberite čas", "Vaši podatki"]) {
      await goBack(() => window.history.forward());
      expect(plain(heading())).toBe(title);
    }
    expect(plain(screen.getByText(/, ob 13:00$/))).toBe("torek, 19. januar, ob 13:00");
  });

  it("back from the first step leaves the page as usual: it adds nothing to the history", async () => {
    const pushed = vi.spyOn(window.history, "pushState");
    show();
    await choose("Striženje");
    expect(pushed).not.toHaveBeenCalled();
    await tap("Naprej");
    expect(pushed).toHaveBeenCalledTimes(1);
    await goBack();
    expect(window.history.state?.flowkoStep).toBeUndefined();
    pushed.mockRestore();
  });

  it("„Nazaj“ and the finished steps lead back; steps ahead cannot be tapped", async () => {
    show();
    expect(screen.queryByRole("button", { name: "Nazaj" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Izvajalec" })).toBeNull();
    await toDetails();
    expect(current()).toEqual(["Podatki"]);
    await goBack(() => fireEvent.click(button("Nazaj")));
    expect(current()).toEqual(["Čas"]);
    expect(screen.queryByRole("button", { name: "Podatki" })).toBeNull();
    await goBack(() => fireEvent.click(button("Storitve")));
    expect(current()).toEqual(["Storitve"]);
    // and on again: the person and the time are still there
    await tap("Naprej");
    await tap("Naprej");
    expect(button("13:00")).toHaveAttribute("aria-pressed", "true");
    await tap("Naprej");
    expect(plain(heading())).toBe("Vaši podatki");
    await goBack();
    expect(current()).toEqual(["Čas"]);
  });

  it("a quick double tap on „Nazaj“ is one step back, and never leaves the page", async () => {
    show();
    await toTimes();
    const go = vi.spyOn(window.history, "go");
    for (const title of ["Izberite izvajalca", "Izberite storitve"]) {
      go.mockClear();
      await goBack(() => {
        fireEvent.click(button("Nazaj"));
        fireEvent.click(button("Nazaj"));
      });
      expect(go.mock.calls).toEqual([[-1]]);
      expect(plain(heading())).toBe(title);
    }
    go.mockRestore();
  });

  it("the offer changes while a step back is on its way: the visitor still hears of it", async () => {
    let arrive: (answer: Answer) => void = () => undefined;
    answers.day = () =>
      new Promise((resolve) => {
        arrive = resolve;
      });
    show();
    await toTimes();
    await act(async () => {
      fireEvent.click(button("Nazaj"));
      arrive(ok({ code: "changed" }));
    });
    expect(await screen.findByRole("alert")).toHaveTextContent("Ponudba se je medtem spremenila.");
    expect(plain(heading())).toBe("Izberite storitve");
    expect(mocks.refresh).toHaveBeenCalledTimes(1);
  });

  it("other services: the person and the time stay when they still fit", async () => {
    show();
    await toDetails();
    await goBack(() => fireEvent.click(button("Storitve")));
    await choose("Barvanje");
    await tap("Naprej");
    expect(button(/^Maja/)).toHaveAttribute("aria-pressed", "true");
    await tap("Naprej");
    expect(button("13:00")).toHaveAttribute("aria-pressed", "true");
    await tap("Naprej");
    expect(plain(heading())).toBe("Vaši podatki");
  });

  it("other services: a time that is too short now is gone, the day stays while it has another", async () => {
    show();
    await toDetails();
    await goBack(() => fireEvent.click(button("Storitve")));
    await choose("Barvanje");
    answers.day = () => ok({ ...DAY, starts: [NINE] });
    await tap("Naprej");
    await tap("Naprej");
    expect(button("torek, 19. januar").closest("td")).toHaveAttribute("aria-selected", "true");
    expect(button("09:00")).toHaveAttribute("aria-pressed", "false");
    expect(screen.queryByRole("button", { name: "Naprej" })).toBeNull();
  });

  it("other services: a person who does not do them all is not chosen any more", async () => {
    show();
    await toDetails();
    await goBack(() => fireEvent.click(button("Storitve")));
    await choose("Manikura");
    answers.overview = () => ok({ ...OVERVIEW, workers: [OVERVIEW.workers[1]] } satisfies Overview);
    await tap("Naprej");
    expect(button(/^Petra/)).toHaveAttribute("aria-pressed", "false");
    expect(screen.queryByRole("button", { name: "Naprej" })).toBeNull();
    // the browser's forward does not lead past what is chosen
    await goBack();
    await goBack(() => window.history.forward());
    expect(plain(heading())).toBe("Izberite izvajalca");
  });

  it("a person whose times cannot be read any more is not kept", async () => {
    show();
    await toDetails();
    await goBack(() => fireEvent.click(button("Storitve")));
    answers.overview = () => ok({ ...OVERVIEW, workers: OVERVIEW.workers.slice(1) } satisfies Overview);
    await tap("Naprej");
    expect(people()).toHaveLength(3);
    expect(screen.queryByRole("button", { name: "Naprej" })).toBeNull();
  });

  it.each([
    [2, "Izberite čas"],
    [3, "Vaši podatki"],
  ])("a jump of %i steps in the history waits for the times, and says when they did not load", async (steps, title) => {
    show();
    await toDetails();
    await goBack(() => fireEvent.click(button("Storitve")));
    answers.overview = () => ok({ code: "failed" });
    await goBack(() => window.history.go(steps));
    expect(plain(heading())).toBe(title);
    expect(heading()).toHaveFocus();
    expect(screen.getByRole("alert")).toHaveTextContent("Prostih terminov ni bilo mogoče naložiti.");
    answers.overview = () => ok(OVERVIEW);
    await tap("Poskusi znova");
    expect(plain(heading())).toBe(title);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByText(/Maja/)).toBeVisible();
  });

  it("nothing chosen stands in the address or stays on the device", async () => {
    show();
    await toDetails();
    expect(window.location.href).toBe(`${window.location.origin}/salon-lina`);
    expect(window.history.state).toEqual({ flowkoStep: "details" });
    expect([localStorage.length, sessionStorage.length, document.cookie]).toEqual([0, 0, ""]);
  });

  it("a reload starts again at the first step, and the next back leaves the page", async () => {
    const { unmount } = show();
    await toDetails();
    unmount();
    await goBack(() => show());
    expect(plain(heading())).toBe("Izberite storitve");
    expect(screen.queryAllByRole("button", { pressed: true })).toEqual([]);
    expect(window.history.state?.flowkoStep).toBeUndefined();
    expect(asked).toHaveLength(3); // the overview and two days, all from before
  });
});

describe("keyboard, screen reader and a small phone (U41)", () => {
  it("each new step puts the focus on its heading; the page does not when it opens", async () => {
    show();
    expect(heading()).not.toHaveFocus();
    await toPeople();
    expect(heading()).toHaveFocus();
    await tap(/^Maja/);
    expect(heading()).toHaveFocus();
    await tap("torek, 19. januar");
    await tap("13:00");
    expect(heading()).toHaveFocus();
    await goBack(() => fireEvent.click(button("Storitve")));
    expect(plain(heading())).toBe("Izberite storitve");
    expect(heading()).toHaveFocus();
  });

  it("on every step the salon can be called and everything that is tapped is at least 44 px high", async () => {
    show();
    const check = () => {
      expect(screen.getByRole("link", { name: "Pokliči 040 000 123" })).toBeVisible();
      for (const target of Array.from(document.querySelectorAll("a, button"))) {
        expect(target.className).toMatch(/\bmin-h-(11|12|\[60px\]|\[68px\])(\s|$)/);
      }
    };
    check();
    await toPeople();
    check();
    await tap(/^Maja/);
    await tap("torek, 19. januar");
    check();
    await tap("13:00");
    check();
  });

  it("speaks English", async () => {
    mocks.lang = "en";
    show();
    await choose("Striženje");
    await tap("Next");
    expect(plain(heading())).toBe("Choose a person");
    expect(plain(button(/^Nejc/))).toBe("Nejc First free time: Sat 16 Jan at 09:00");
    await tap(/^Anyone/);
    expect(screen.getByRole("grid", { name: "January 2027" })).toBeInTheDocument();
    await tap("Tuesday 19 January");
    await tap("13:00");
    expect(screen.getByText("Tuesday 19 January at 13:00")).toBeVisible();
    expect(screen.getByText("Anyone, the name will be in the confirmation")).toBeVisible();
  });
});
