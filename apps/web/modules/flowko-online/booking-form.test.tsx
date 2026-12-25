// Flowko U41: the last step of the booking page, whole screen with the save's answers supplied: the three details and
// what is wrong with them, the button that books once, the visit that is booked, and each answer that is a no, with the
// details kept.
import { onlineSaveSchema } from "@calcom/lib/flowkoBusiness/onlineRequests";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { localeT } from "../flowko-settings/settings.fixture";
import {
  type Answer,
  answers,
  asked,
  bar,
  button,
  choose,
  daysWithTimes,
  goBack,
  heading,
  MAJA,
  NINE,
  ok,
  ONE,
  openSalon,
  OVERVIEW,
  PAGE,
  plain,
  show,
  tap,
  times,
  toDetails,
  toTimes,
} from "./booking.fixture";
import OnlinePageView from "./online-page-view";

const mocks = vi.hoisted(() => ({ lang: "sl" as "sl" | "en", refresh: vi.fn() }));
vi.mock("@calcom/lib/hooks/useLocale", () => ({
  useLocale: () => ({ t: localeT(mocks.lang), i18n: { language: mocks.lang } }),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mocks.refresh }) }));

// Every visit here is on Tuesday, 19 January 2027, at 13:00.
const LONG_BEFORE = new Date("2027-01-14T11:00:00.000Z");
const clock = (now: Date) => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(now);
};
beforeEach(() => {
  mocks.lang = "sl";
  mocks.refresh.mockReset();
  clock(LONG_BEFORE);
  openSalon();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const KATJA = { "Ime in priimek": "Katja Novak", Telefon: "041 123 456", "E-pošta": "katja@example.com" };
const field = (label: string) => screen.getByRole<HTMLInputElement>("textbox", { name: label });
const type = (values: Record<string, string>) => {
  for (const [label, value] of Object.entries(values)) fireEvent.change(field(label), { target: { value } });
};
const typed = () => Object.keys(KATJA).map((label) => field(label).value);
const saves = () => asked.filter(({ path }) => path === "termin").map(({ input }) => input);
/** „Rezerviraj termin“, until the form was sent or a field was marked: the rules for the fields are fetched first. */
const book = async (name = "Rezerviraj termin") => {
  const before = saves().length;
  await tap(name);
  await waitFor(() =>
    expect(saves().length > before || document.querySelector("[aria-invalid=true]") !== null).toBe(true)
  );
  await act(async () => undefined);
};
/** … and the answer leads to another step. */
const bookAndMove = async (name?: string) => {
  const arrived = new Promise((resolve) => window.addEventListener("popstate", resolve, { once: true }));
  await book(name);
  await act(async () => {
    await arrived;
  });
};
const errorOf = (label: string) => {
  const ids = field(label).getAttribute("aria-describedby")?.split(" ") ?? [];
  return ids
    .map((id) => document.getElementById(id))
    .find((element) => element?.getAttribute("role") === "alert")?.textContent;
};
/** What the page says about the link: at the e-mail, above the button (its last sentence) and after booking. */
const MOVES = {
  note: "Na ta naslov prejmete potrdilo in povezavo za prestavitev ali odpoved.",
  above: "Če ne morete priti, vas prosimo, da termin prestavite ali odpoveste vsaj 24 ur prej.",
  after:
    "Če ne morete priti, vas prosimo, da termin prestavite ali odpoveste vsaj 24 ur prej. Povezava za to je v potrdilu.",
};
const CANCELS = {
  note: "Na ta naslov prejmete potrdilo in povezavo za odpoved.",
  above: "Če ne morete priti, vas prosimo, da termin odpoveste vsaj 24 ur prej.",
  after:
    "Če ne morete priti, vas prosimo, da termin odpoveste vsaj 24 ur prej. Povezava za odpoved je v potrdilu.",
};
const toForm = async () => {
  show();
  await toDetails();
  type(KATJA);
};

describe("the details (U41)", () => {
  it("three fields a phone can fill in, and nothing else to fill in or tick", async () => {
    show();
    await toDetails();
    const fields = screen.getAllByRole("textbox");
    expect(fields.map((input) => [input.getAttribute("autocomplete"), input.getAttribute("type")])).toEqual([
      ["name", "text"],
      ["tel", "tel"],
      ["email", "email"],
    ]);
    expect(fields.map((input) => input.getAttribute("inputmode"))).toEqual([null, "tel", "email"]);
    for (const input of fields) expect(input).not.toHaveAttribute("placeholder");
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(field("E-pošta")).toHaveAccessibleDescription(MOVES.note);
  });

  it.each([
    [2, "vsaj 2 uri prej"],
    [12, "vsaj 12 ur prej"],
    [24, "vsaj 24 ur prej"],
    [48, "vsaj 48 ur prej"],
  ])("above the button: free, not binding, please move or cancel in time (%i hours), and the notice", async (hours, text) => {
    show({ ...PAGE, cancelHours: hours });
    await toDetails();
    const sentences = screen.getByText(/^Rezervacija je brezplačna/);
    expect(plain(sentences)).toBe(
      `Rezervacija je brezplačna in vas ne zavezuje. Storitev plačate ob obisku. Če ne morete priti, vas prosimo, da termin prestavite ali odpoveste ${text}.`
    );
    const order = [field("E-pošta"), sentences, screen.getByRole("link", { name: "Obvestilo o zasebnosti" })];
    [...order.slice(1), button("Rezerviraj termin")].forEach((element, index) => {
      expect(order[index].compareDocumentPosition(element)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    });
  });

  it("each mistake is named at its field, the first one has the focus, and nothing is sent", async () => {
    show();
    await toDetails();
    await book();
    expect(Object.keys(KATJA).map(errorOf)).toEqual([
      "Vpišite ime in priimek.",
      "Vpišite telefonsko številko.",
      "Vpišite e-poštni naslov.",
    ]);
    for (const label of Object.keys(KATJA)) expect(field(label)).toBeInvalid();
    expect(field("Ime in priimek")).toHaveFocus();

    type({ "Ime in priimek": "Katja Novak", Telefon: "041", "E-pošta": "katja" });
    // a field that is being corrected is not wrong any more until it is checked again
    expect(Object.keys(KATJA).map(errorOf)).toEqual([undefined, undefined, undefined]);
    await book();
    expect(Object.keys(KATJA).map(errorOf)).toEqual([
      undefined,
      "Preverite telefonsko številko.",
      "Preverite e-poštni naslov.",
    ]);
    expect(field("Ime in priimek")).toBeValid();
    expect(field("Telefon")).toHaveFocus();
    expect(saves()).toEqual([]);
  });

  it("a name with a web address in it is no name", async () => {
    await toForm();
    type({ "Ime in priimek": "salon-lina.si" });
    await book();
    expect(errorOf("Ime in priimek")).toBe("Vpišite ime in priimek.");
    expect(saves()).toEqual([]);
  });

  it("what a browser filled in without telling the page is sent too", async () => {
    show();
    await toDetails();
    for (const [label, value] of Object.entries(KATJA)) field(label).value = value;
    await book();
    expect(saves()[0]).toMatchObject({
      name: "Katja Novak",
      phone: "041 123 456",
      email: "katja@example.com",
    });
  });

  it("the rules did not load, as after a new version of the app: the server decides", async () => {
    vi.doMock("./checkDetails", () => {
      throw new Error("no such file");
    });
    try {
      await toForm();
      await bookAndMove();
      expect(plain(heading())).toBe("Termin je rezerviran");
    } finally {
      vi.doUnmock("./checkDetails");
    }
  });

  it("the field for machines: no keyboard, no screen reader, no browser fills it in for a person", async () => {
    await toForm();
    const hidden = document.querySelector<HTMLInputElement>("form [aria-hidden=true] input");
    if (!hidden) throw new Error("no hidden field");
    expect(hidden.tabIndex).toBe(-1);
    expect(hidden).toHaveAttribute("autocomplete", "off");
    expect(hidden.name).not.toMatch(/web|url|site|mail|name|phone|tel|address|company|organi[sz]ation/i);
    expect(hidden.value).toBe("");
    hidden.value = "https://example.com";
    answers.save = () => ok({ code: "notNow" });
    await book();
    expect(saves()[0].website).toBe("https://example.com");
  });
});

describe("booking (U41)", () => {
  it("sends the choice as the customer saw it, and shows the visit that was booked", async () => {
    await toForm();
    type({ "Ime in priimek": "  Katja Novak ", "E-pošta": "Katja@Example.com" });
    await bookAndMove();
    const [input] = saves();
    expect(input).toEqual({
      slug: "salon-lina",
      serviceIds: [10],
      workerId: MAJA,
      start: ONE,
      minutes: 45,
      priceCents: 2500,
      formKey: expect.any(String),
      name: "Katja Novak",
      phone: "041 123 456",
      email: "Katja@Example.com",
      website: "",
    });
    expect(onlineSaveSchema.safeParse(input).success).toBe(true);

    expect(plain(heading())).toBe("Termin je rezerviran");
    expect(heading()).toHaveFocus();
    expect(screen.getByText("Potrdilo prejmete na Katja@Example.com.")).toBeVisible();
    const visit = screen.getByTestId("flowko-online-booked");
    expect(within(visit).getAllByRole("term").map(plain)).toEqual(["Čas", "Storitve", "Izvajalec", "Naslov"]);
    expect(within(visit).getAllByRole("definition").map(plain)).toEqual([
      "torek, 19. januar, ob 13:00",
      "Striženje 45 min · 25 €",
      "Maja",
      "Lipova ulica 8, Celje",
    ]);
    expect(screen.getByText(MOVES.after)).toBeVisible();
    expect(screen.queryByRole("button", { name: "Nazaj" })).toBeNull();
    expect(screen.queryByText("Podatki")).toBeNull();
  });

  it("„Kdorkoli“: nobody by name before, the name of the person after", async () => {
    show();
    await toTimes(/^Kdorkoli/);
    await tap("torek, 19. januar");
    await tap("13:00");
    expect(screen.getByText("Kdorkoli, ime izvajalca bo v potrdilu")).toBeVisible();
    type(KATJA);
    await bookAndMove();
    expect(saves()[0].workerId).toBeNull();
    expect(within(screen.getByTestId("flowko-online-booked")).getByText("Maja")).toBeVisible();
    expect(screen.queryByText(/Kdorkoli/)).toBeNull();
  });

  it("a second tap while it is on its way sends nothing", async () => {
    let arrive: (answer: Answer) => void = () => undefined;
    answers.save = () =>
      new Promise((resolve) => {
        arrive = resolve;
      });
    await toForm();
    await act(async () => {
      fireEvent.click(button("Rezerviraj termin"));
      fireEvent.click(button("Rezerviraj termin"));
    });
    const waiting = await screen.findByRole("button", { name: "Rezerviram …" });
    expect(waiting).toHaveAttribute("aria-disabled", "true");
    await tap("Rezerviram …");
    expect(saves()).toHaveLength(1);
    await act(async () => arrive(ok({ code: "failed" })));
    expect(button("Rezerviraj termin")).not.toHaveAttribute("aria-disabled");
  });

  it("booked while the customer has already gone a step back: the visit is shown all the same", async () => {
    let arrive: () => void = () => undefined;
    const saved = answers.save;
    answers.save = (input) =>
      new Promise((resolve) => {
        arrive = () => resolve(saved(input));
      });
    await toForm();
    await book();
    await goBack(() => fireEvent.click(button("Nazaj")));
    expect(plain(heading())).toBe("Izberite čas");
    await goBack(() => arrive());
    expect(plain(heading())).toBe("Termin je rezerviran");
    expect(window.history.state?.flowkoStep).toBeUndefined();
  });

  it("after it, back leaves the page and forward does not lead into the form; nothing typed is kept anywhere", async () => {
    await toForm();
    await bookAndMove();
    // the entry the page was opened with
    expect(window.history.state?.flowkoStep).toBeUndefined();
    expect(window.location.href).toBe(`${window.location.origin}/salon-lina`);
    await goBack(() => window.history.forward());
    await waitFor(() => expect(window.history.state?.flowkoStep).toBeUndefined());
    expect(plain(heading())).toBe("Termin je rezerviran");
    expect([localStorage.length, sessionStorage.length, document.cookie]).toEqual([0, 0, ""]);
  });

  it("„Rezerviraj še en termin“ starts a new form at the services; the details are still there", async () => {
    await toForm();
    await bookAndMove();
    await tap("Rezerviraj še en termin");
    expect(plain(heading())).toBe("Izberite storitve");
    expect(heading()).toHaveFocus();
    expect(bar()).toBe("");
    await toDetails();
    expect(typed()).toEqual(Object.values(KATJA));
    await bookAndMove();
    const [first, second] = saves();
    expect(second.start).toBe(first.start);
    expect(second.formKey).not.toBe(first.formKey);
  });
});

describe("what the page says about moving the visit later (U42)", () => {
  const said = () => ({
    note: field("E-pošta")
      .getAttribute("aria-describedby")
      ?.split(" ")
      .map((id) => plain(document.getElementById(id)))[0],
    above: plain(screen.getByText(/^Rezervacija je brezplačna/))?.split("Storitev plačate ob obisku. ")[1],
  });
  const saidAfter = () => plain(screen.getByText(/^Če ne morete priti/));

  it.each([
    ["up to the minute of the deadline: moving too", "2027-01-18T12:00:00.000Z", MOVES],
    ["a minute later: cancelling only, as before", "2027-01-18T12:01:00.000Z", CANCELS],
  ])("%s, in all three places", async (_name, now, { note, above, after }) => {
    clock(new Date(now));
    await toForm();
    expect(said()).toEqual({ note, above });
    await bookAndMove();
    expect(saidAfter()).toBe(after);
  });

  it("the deadline passes while the form is being filled in: the last screen speaks of cancelling only", async () => {
    clock(new Date("2027-01-18T11:59:00.000Z"));
    await toForm();
    expect(said()).toEqual({ note: MOVES.note, above: MOVES.above });
    vi.setSystemTime(new Date("2027-01-18T12:03:00.000Z"));
    await bookAndMove();
    expect(saidAfter()).toBe(CANCELS.after);
  });
});

describe("the key of a form (U41)", () => {
  it("stays while the same choice is sent again, also after a correction, and is new for another time", async () => {
    answers.save = () => ok({ code: "failed" });
    await toForm();
    await book();
    type({ Telefon: "041 123 457" });
    await book();
    await goBack();
    await tap("Naprej");
    await book();
    await goBack();
    await tap("09:00");
    await book();
    const keys = saves().map(({ formKey }) => formKey);
    expect(saves().map(({ start }) => start)).toEqual([ONE, ONE, ONE, NINE]);
    expect(new Set(keys.slice(0, 3)).size).toBe(1);
    expect(keys[3]).not.toBe(keys[0]);
  });
});

describe("when it cannot be booked (U41)", () => {
  const FAILED = "Termina ni bilo mogoče rezervirati. Poskusite znova.";

  it.each<[string, Answer]>([
    ["it did not work", ok({ code: "failed" })],
    ["an error of the server", { status: 500, body: { code: "server_error" } }],
    ["a request the server does not take", { status: 400, body: { code: "bad_request" } }],
    ["no connection", new TypeError("Failed to fetch")],
    ["an answer that is none", ok("<html>")],
  ])("%s: try again, with everything still there", async (_name, failure) => {
    answers.save = () => failure;
    await toForm();
    await book();
    expect(screen.getByRole("alert")).toHaveTextContent(FAILED);
    expect(plain(heading())).toBe("Vaši podatki");
    expect(typed()).toEqual(Object.values(KATJA));
    openAnswers();
    await bookAndMove();
    expect(plain(heading())).toBe("Termin je rezerviran");
  });
  const openAnswers = () => {
    answers.save = () =>
      ok({
        code: "saved",
        timeZone: OVERVIEW.timeZone,
        date: "2027-01-19",
        start: ONE,
        end: ONE,
        services: ["Striženje"],
        worker: "Maja",
      });
  };

  it("no answer within 20 seconds: try again, with the same key", async () => {
    answers.save = () => new Promise(() => undefined);
    await toForm();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await act(async () => {
      fireEvent.click(button("Rezerviraj termin"));
      await vi.waitFor(() => expect(saves()).toHaveLength(1)); // moves the clock by a moment
    });
    await act(async () => vi.advanceTimersByTimeAsync(18_000));
    expect(screen.queryByRole("alert")).toBeNull();
    await act(async () => vi.advanceTimersByTimeAsync(2_500));
    vi.useRealTimers();
    expect(screen.getByRole("alert")).toHaveTextContent(FAILED);
    answers.save = () => ok({ code: "failed" });
    await book();
    expect(saves()[1].formKey).toBe(saves()[0].formKey);
  });

  it.each<[string, Answer, string]>([
    [
      "not possible right now",
      ok({ code: "notNow" }),
      "Rezervacija trenutno ni mogoča. Pokličite 040 000 123.",
    ],
    [
      "too many tries",
      { status: 429, body: { code: "too_many" } },
      "Rezervacija trenutno ni mogoča. Pokličite 040 000 123.",
    ],
    [
      "already three visits",
      ok({ code: "limit" }),
      "Prek spleta lahko rezervirate največ 3 prihodnje termine. Za dodaten termin pokličite 040 000 123.",
    ],
  ])("%s: a call", async (_name, answer, text) => {
    answers.save = () => answer;
    await toForm();
    await book();
    expect(screen.getByRole("alert").textContent).toBe(text);
    expect(within(screen.getByRole("alert")).getByRole("link")).toHaveAttribute("href", "tel:040000123");
    expect(typed()).toEqual(Object.values(KATJA));
  });

  it("the time is taken: back at the times, read anew, and the details are kept for another one", async () => {
    answers.save = () => ok({ code: "taken" });
    await toForm();
    const before = asked.length;
    answers.day = () => ok({ code: "ok", timeZone: OVERVIEW.timeZone, starts: [NINE] });
    await bookAndMove();
    expect(plain(heading())).toBe("Izberite čas");
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Termin ob 13:00 je bil pravkar zaseden. Izberite drug čas."
    );
    expect(asked.slice(before + 1).map(({ path }) => path)).toEqual(["pregled", "dan"]);
    expect(button("torek, 19. januar").closest("td")).toHaveAttribute("aria-selected", "true");
    expect(times()).toEqual(["09:00"]);
    expect(screen.queryByRole("button", { name: "Naprej" })).toBeNull();
    expect(document.activeElement).toBe(heading());

    await tap("09:00");
    expect(typed()).toEqual(Object.values(KATJA));
    await goBack();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("the offer changed: the new list, what is gone left the choice, and the details are kept", async () => {
    answers.save = () => ok({ code: "changed" });
    const { rerender } = show();
    await choose("Striženje", "Barvanje");
    await tap("Naprej");
    await tap(/^Maja/);
    await tap("torek, 19. januar");
    await tap("13:00");
    type(KATJA);
    await bookAndMove();
    expect(plain(heading())).toBe("Izberite storitve");
    expect(screen.getByRole("alert")).toHaveTextContent("Ponudba se je medtem spremenila. Preverite izbiro.");
    expect(mocks.refresh).toHaveBeenCalledTimes(1);

    const [, color] = PAGE.services;
    rerender(
      <OnlinePageView page={{ ...PAGE, services: [{ ...color, priceCents: 7000 }] }} slug="salon-lina" />
    );
    expect(bar()).toBe("Barvanje & nega 1 h 45 min · 70 €");
    await tap("Naprej");
    await tap("Naprej");
    await tap("Naprej");
    expect(typed()).toEqual(Object.values(KATJA));
    await book();
    expect(saves()[1]).toMatchObject({ serviceIds: [11], minutes: 105, priceCents: 7000 });
  });

  it("the same choice after „changed“ is a new form, so the answer is not the old one again", async () => {
    answers.save = () => ok({ code: "changed" });
    await toForm();
    await bookAndMove();
    await tap("Naprej");
    await tap("Naprej");
    await tap("Naprej");
    await book();
    const [first, second] = saves() as { start: string; formKey: string }[];
    expect(second.start).toBe(first.start);
    expect(second.formKey).not.toBe(first.formKey);
  });

  it("switched off meanwhile: the phone", async () => {
    answers.save = () => ok({ code: "off" });
    await toForm();
    await bookAndMove();
    expect(plain(heading())).toBe("Rezervacija termina");
    expect(screen.getByRole("link", { name: "Pokliči 040 000 123" })).toBeVisible();
  });

  it("the details survive going back and forth", async () => {
    await toForm();
    await goBack();
    await tap("09:00");
    expect(typed()).toEqual(Object.values(KATJA));
  });
});

describe("the last screens on a phone and in English (U41)", () => {
  it("everything that is tapped or typed in is at least 44 px high", async () => {
    answers.save = () => ok({ code: "limit" });
    await toForm();
    await book();
    const check = () => {
      for (const target of Array.from(document.querySelectorAll("a, button, input:not([tabindex='-1'])"))) {
        expect(target.className).toMatch(/\bmin-h-(11|12)(\s|$)/);
      }
    };
    check();
    openSalon();
    await bookAndMove();
    check();
  });

  it("speaks English", async () => {
    mocks.lang = "en";
    show();
    await choose("Striženje");
    await tap("Next");
    await tap(/^Maja/);
    await tap("Tuesday 19 January");
    await tap("13:00");
    expect(field("E-mail")).toHaveAccessibleDescription(
      "We will send the confirmation and a link for moving or cancelling to this address."
    );
    const inTime = "If you cannot come, please move or cancel your appointment at least 24 hours in advance.";
    expect(plain(screen.getByText(/^Booking is free/))).toBe(
      `Booking is free and does not bind you. You pay for the service at your appointment. ${inTime}`
    );
    await book("Book appointment");
    expect(errorOf("First and last name")).toBe("Enter your first and last name.");
    type({ "First and last name": "Kate Novak", Phone: "041 123 456", "E-mail": "kate@example.com" });
    await bookAndMove("Book appointment");
    expect(plain(heading())).toBe("Your appointment is booked");
    expect(screen.getByText("We will send the confirmation to kate@example.com.")).toBeVisible();
    expect(daysWithTimes()).toEqual(["Tuesday 19 January at 13:00"]);
    expect(screen.getByText(`${inTime} The link for this is in the confirmation.`)).toBeVisible();
  });
});
