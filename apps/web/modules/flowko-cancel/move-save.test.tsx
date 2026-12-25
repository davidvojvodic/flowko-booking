// Flowko U42: „Potrdi prestavitev“ on whole screens, with the server's answers supplied: one tap moves the visit, and every
// other answer leads to the screen that says what is true. Without a clear answer the page asks once more by itself and
// never claims that the visit was not moved. Choosing the time is in move-steps.test.tsx.
import { act, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type Answer,
  button,
  daysWithTimes,
  goBack,
  heading,
  ok,
  plain,
  tap,
  times,
} from "../flowko-online/booking.fixture";
import { localeT } from "../flowko-settings/settings.fixture";
import {
  answers,
  asked,
  DAY,
  FROM,
  openLink,
  page,
  present,
  SAVED,
  show,
  toConfirm,
  UID,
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
afterEach(() => vi.useRealTimers());

const MOVE = { path: "termin", input: { uid: UID, from: FROM, to: "2027-01-15T12:30:00.000Z" } };
const FAILED = "Termin ni prestavljen. Poskusite znova.";
const UNKNOWN = "Ni znano, ali je termin prestavljen. Preverite internetno povezavo in poskusite znova.";
const saves = () => asked.filter(({ path }) => path === "termin");
/** The save answers these, one after the other. */
const answerInTurn = (...replies: Answer[]) => {
  answers.save = () => replies.shift() ?? new Error("asked too often");
};
/** The save is on its way until `arrive`. */
const onItsWay = () => {
  let arrive: (answer: Answer) => void = () => undefined;
  answers.save = () =>
    new Promise((resolve) => {
      arrive = resolve;
    });
  return (answer: Answer) => act(async () => arrive(answer));
};
/** The answer leads back in the browser's history. */
const confirmAndGoBack = () => goBack(() => void tap("Potrdi prestavitev"));

describe("one tap moves the visit (U42)", () => {
  it("while it is on its way the button says so and a second tap sends nothing; then the new day and time", async () => {
    const { container } = await toConfirm();
    const arrive = onItsWay();
    await tap("Potrdi prestavitev");
    expect(button("Prestavljam …")).toHaveAttribute("aria-disabled", "true");
    await tap("Prestavljam …");
    expect(asked).toEqual([MOVE]);
    // The server's word counts, not what was tapped.
    await goBack(() => void arrive(ok({ ...SAVED, date: "2027-01-18", time: "10:00" })));
    expect(heading()).toHaveTextContent("Termin je prestavljen");
    expect(heading()).toHaveFocus();
    expect(screen.getByText("Potrdilo prejmete po e-pošti.")).toBeVisible();
    expect(Array.from(container.querySelectorAll("dt, dd")).map(plain)).toEqual([
      "Čas",
      "ponedeljek, 18. januar, ob 10:00",
      "Storitve",
      "Striženje, Barvanje & nega 45 min · 25 €",
      "Izvajalec",
      "Maja",
      "Naslov",
      "Lipova ulica 8, Celje",
    ]);
    expect(screen.queryAllByRole("button")).toEqual([]);
    expect(asked).toEqual([MOVE]);
  });

  it("back from there leaves the page, and forward leads to no screen of before", async () => {
    await toConfirm();
    await confirmAndGoBack();
    expect(window.history.state).toBeNull();
    await goBack(() => window.history.forward());
    expect(heading()).toHaveTextContent("Termin je prestavljen");
  });

  it("speaks English", async () => {
    mocks.lang = "en";
    show();
    await tap("Move appointment");
    await tap("13:30");
    await goBack(() => void tap("Confirm new time"));
    expect(heading()).toHaveTextContent("Your appointment has been moved");
    expect(screen.getByText("We will send the confirmation by e-mail.")).toBeVisible();
  });
});

describe("the second tap of a double tap on a time (U42)", () => {
  it("lands where „Potrdi prestavitev“ has just appeared and moves nothing", async () => {
    vi.useFakeTimers({ toFake: ["performance"] });
    await toConfirm();
    const finger = () => act(async () => void fireEvent.click(button("Potrdi prestavitev"), { detail: 1 }));
    vi.advanceTimersByTime(300);
    await finger();
    expect(saves()).toEqual([]);
    vi.advanceTimersByTime(200);
    await finger();
    expect(saves()).toHaveLength(1);
  });
});

describe("somebody was faster (U42)", () => {
  const TAKEN = "Termin ob 13:30 je bil pravkar zaseden. Izberite drug čas.";
  beforeEach(async () => {
    await toConfirm();
    answers.save = () => ok({ code: "taken" });
    answers.day = () => ok({ ...DAY, starts: ["2027-01-15T08:00:00.000Z"] });
    await confirmAndGoBack();
  });

  it("back to the times, which are read anew, with a word about it; the visit stands where it stood", async () => {
    expect(heading()).toHaveTextContent("Izberite nov čas");
    expect(heading()).toHaveFocus();
    expect(screen.getByRole("alert")).toHaveTextContent(TAKEN);
    expect(present()).toContain("petek, 15. januar, ob 13:00. Velja, dokler ne potrdite novega.");
    expect(asked.map(({ path }) => path)).toEqual(["termin", "pregled", "dan"]);
    expect(times()).toEqual(["09:00"]);
    expect(screen.queryByText(FAILED)).toBeNull();
  });

  it("another time is moved to as before, and the word about the first one is gone", async () => {
    answers.save = () => ok({ ...SAVED, time: "09:00" });
    await tap("09:00");
    await goBack(() => button("Nazaj").click());
    expect(screen.queryByText(TAKEN)).toBeNull();
    await tap("09:00");
    await confirmAndGoBack();
    expect(heading()).toHaveTextContent("Termin je prestavljen");
    expect(saves()[1].input.to).toBe("2027-01-15T08:00:00.000Z");
  });

  it("it goes with another day too", async () => {
    await tap("torek, 19. januar");
    expect(screen.queryByText(TAKEN)).toBeNull();
  });
});

describe("the visit has changed until the tap (U42)", () => {
  it("back to „Vaš termin“, read again: its time now and a word about it", async () => {
    const { rerender } = await toConfirm();
    answers.save = () => ok({ code: "changed" });
    await confirmAndGoBack();
    expect(mocks.refresh).toHaveBeenCalledTimes(1);
    await act(async () =>
      rerender(page({ date: "2027-01-18", time: "10:00", moveFrom: "2027-01-18T09:00:00.000Z" }))
    );
    expect(heading()).toHaveTextContent("Vaš termin");
    expect(screen.getByRole("status")).toHaveTextContent(
      "Termin se je medtem spremenil. Veljajo spodnji podatki."
    );
    expect(daysWithTimes()).toEqual(["ponedeljek, 18. januar, ob 10:00"]);
  });

  it("cancelled meanwhile: that and nothing else", async () => {
    const { rerender } = await toConfirm();
    answers.save = () => ok({ code: "changed" });
    await confirmAndGoBack();
    await act(async () => rerender(page({ state: { is: "cancelled" }, moveFrom: null })));
    expect(heading()).toHaveTextContent("Termin je odpovedan");
    expect(heading()).toHaveFocus();
  });
});

describe("it did not work (U42)", () => {
  it.each([
    ["the server says so", ok({ code: "failed" })],
    ["too many requests, and nothing was sent before", { status: 429, body: { code: "too_many" } }],
  ])("%s: said above the button, which works again", async (_name, answer) => {
    await toConfirm();
    answers.save = () => answer;
    await tap("Potrdi prestavitev");
    expect(screen.getByRole("alert")).toHaveTextContent(FAILED);
    expect(heading()).toHaveTextContent("Potrdite novi termin");
    expect(saves()).toHaveLength(1);
    const arrive = onItsWay();
    await tap("Potrdi prestavitev");
    expect(screen.queryByRole("alert")).toBeNull();
    await goBack(() => void arrive(ok(SAVED)));
    expect(heading()).toHaveTextContent("Termin je prestavljen");
  });
});

const LOST: [string, Answer][] = [
  ["no connection", new TypeError("Failed to fetch")],
  ["a server error", { status: 500, body: { code: "server_error" } }],
  ["an error page of the way between", { status: 502, body: "Bad gateway" }],
];

describe("no clear answer (U42)", () => {
  it.each(
    LOST
  )("%s: the page asks the same once more by itself, and the answer counts", async (_name, lost) => {
    await toConfirm();
    answerInTurn(lost, ok(SAVED));
    await confirmAndGoBack();
    expect(heading()).toHaveTextContent("Termin je prestavljen");
    expect(asked).toEqual([MOVE, MOVE]);
  });

  it.each([
    ...LOST,
    ["then too many requests", { status: 429, body: { code: "too_many" } }] satisfies [string, Answer],
  ])("and the second time %s: nobody knows, and it is safe to tap again", async (_name, again) => {
    await toConfirm();
    answerInTurn(LOST[0][1], again, ok(SAVED));
    await tap("Potrdi prestavitev");
    expect(screen.getByRole("alert")).toHaveTextContent(UNKNOWN);
    expect(screen.queryByText(FAILED)).toBeNull();
    expect(asked).toEqual([MOVE, MOVE]);
    await confirmAndGoBack();
    expect(heading()).toHaveTextContent("Termin je prestavljen");
    expect(asked).toEqual([MOVE, MOVE, MOVE]);
  });

  it("after a lost answer neither „it did not work“ nor too many requests say anything about that one, until the visit's own answer", async () => {
    const [many, failed]: Answer[] = [{ status: 429, body: { code: "too_many" } }, ok({ code: "failed" })];
    await toConfirm();
    answerInTurn(LOST[0][1], failed);
    await tap("Potrdi prestavitev");
    for (const next of [many, failed]) {
      expect(screen.getByRole("alert")).toHaveTextContent(UNKNOWN);
      answers.save = () => next;
      await tap("Potrdi prestavitev");
    }
    expect(screen.getByRole("alert")).toHaveTextContent(UNKNOWN);
    answers.save = () => ok({ code: "taken" });
    await confirmAndGoBack();
    await tap("09:00");
    answers.save = () => failed;
    await tap("Potrdi prestavitev");
    expect(screen.getByRole("alert")).toHaveTextContent(FAILED);
  });

  it("an answer that does not come is waited for 20 seconds, twice", async () => {
    await toConfirm();
    vi.useFakeTimers();
    answers.save = () => new Promise(() => undefined);
    const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
    await tap("Potrdi prestavitev");
    await wait(19_900);
    expect(saves()).toHaveLength(1);
    await wait(200);
    expect(asked).toEqual([MOVE, MOVE]);
    expect(button("Prestavljam …")).toBeVisible();
    expect(screen.queryByRole("alert")).toBeNull();
    await wait(20_000);
    expect(screen.getByRole("alert")).toHaveTextContent(UNKNOWN);
    expect(asked).toEqual([MOVE, MOVE]);
  });
});

describe("back while it is on its way (U42)", () => {
  it("moved all the same: the page says so wherever the customer is", async () => {
    await toConfirm();
    const arrive = onItsWay();
    await tap("Potrdi prestavitev");
    await goBack(() => button("Nazaj").click());
    expect(heading()).toHaveTextContent("Izberite nov čas");
    await goBack(() => void arrive(ok(SAVED)));
    expect(heading()).toHaveTextContent("Termin je prestavljen");
    expect(heading()).toHaveFocus();
  });

  it("not moved: said about that time only, not about another one", async () => {
    await toConfirm();
    const arrive = onItsWay();
    await tap("Potrdi prestavitev");
    await goBack(() => button("Nazaj").click());
    await tap("09:00");
    // One at a time: the button waits for the first one.
    expect(button("Prestavljam …")).toHaveAttribute("aria-disabled", "true");
    await arrive(ok({ code: "failed" }));
    expect(button("Potrdi prestavitev")).toBeVisible();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("somebody was faster: the customer who has gone on to „Vaš termin“ is not taken away from there", async () => {
    await toConfirm();
    const arrive = onItsWay();
    await tap("Potrdi prestavitev");
    await goBack(() => button("Nazaj").click());
    await goBack(() => button("Nazaj").click());
    await arrive(ok({ code: "taken" }));
    expect(heading()).toHaveTextContent("Vaš termin");
  });

  it("nobody knows: the visit is read again, so no screen goes on showing a time that may be over", async () => {
    await toConfirm();
    answerInTurn(LOST[0][1], LOST[0][1]);
    await tap("Potrdi prestavitev");
    expect(mocks.refresh).not.toHaveBeenCalled();
    await goBack(() => button("Nazaj").click());
    await goBack(() => undefined);
    expect(heading()).toHaveTextContent("Vaš termin");
    expect(mocks.refresh).toHaveBeenCalledTimes(1);
  });

  it("nobody knows and there is still no connection: „Vaš termin“ says so and is read again once there is one", async () => {
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    const { rerender } = await toConfirm();
    answerInTurn(LOST[0][1], LOST[0][1]);
    await tap("Potrdi prestavitev");
    await goBack(() => button("Nazaj").click());
    await goBack(() => undefined);
    expect(heading()).toHaveTextContent("Vaš termin");
    const unsure = "Spodnji termin morda ne velja več. Preverite internetno povezavo.";
    expect(screen.getByRole("status")).toHaveTextContent(unsure);
    expect(mocks.refresh).not.toHaveBeenCalled();
    online.mockReturnValue(true);
    await act(async () => void window.dispatchEvent(new Event("online")));
    expect(mocks.refresh).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(unsure)).toBeNull();
    await act(async () => rerender(page({ time: "13:30", moveFrom: "2027-01-15T12:30:00.000Z" })));
    expect(screen.getByRole("status")).toHaveTextContent("Termin se je medtem spremenil.");
    online.mockRestore();
  });

  it("cancelled meanwhile: the page says cancelled, with the time the visit had last", async () => {
    await toConfirm();
    const arrive = onItsWay();
    await tap("Potrdi prestavitev");
    await goBack(() => button("Nazaj").click());
    await goBack(() => button("Nazaj").click());
    await tap("Odpovej termin");
    await arrive(ok(SAVED));
    expect(heading()).toHaveTextContent("Termin je odpovedan");
    expect(daysWithTimes()).toEqual(["petek, 15. januar, ob 13:30"]);
  });
});
