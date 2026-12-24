// Flowko U35: „Poišči stranko“ on the whole calendar screen, from the button to the list. The server's answers come from
// `server` through a real react-query cache, so what stays, what is read again and what fails is the browser's own
// behaviour, not the test's. Monday 2026-11-16, 08:07 in Ljubljana; all names are invented.
import { TooltipProvider } from "@radix-ui/react-tooltip";
import { QueryClient, QueryClientProvider, useQuery, type UseQueryOptions } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type {
  CustomerEntry,
  CustomerVisits,
  PastVisits,
} from "@calcom/features/flowkoBusiness/customerVisits";

import DeskView from "./desk-view";
import {
  ANA,
  BOR,
  NOW,
  OLGA,
  TZ,
  businessMe,
  deskView,
  iso,
  localeT,
  rosterWeek,
  weekViewOf,
} from "./desk.fixture";
import { deskTrpc, resetDeskTrpc } from "./desk.testDoubles";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
const language = vi.hoisted(() => ({ current: "sl" as "sl" | "en" }));
vi.mock("@calcom/lib/hooks/useLocale", () => ({
  useLocale: () => ({ t: localeT(language.current), i18n: { language: language.current } }),
}));
const isPhone = vi.fn(() => false);
vi.mock("@calcom/lib/hooks/useMediaQuery", () => ({ default: () => isPhone() }));
vi.mock("@calcom/web/lib/flowko/useFlowkoBusiness", () => ({
  useFlowkoBusiness: () => businessMe(OLGA, "OWNER", false),
}));
vi.mock("@calcom/trpc/react", async () => (await import("./desk.testDoubles")).trpcModule);

const server = vi.fn<(query: string) => Promise<CustomerVisits>>();
let client: QueryClient;

const loaded = (data: unknown) => ({
  data,
  dataUpdatedAt: NOW.getTime(),
  refetch: vi.fn(),
  isPending: false,
  error: null,
});

beforeEach(() => {
  vi.clearAllMocks();
  resetDeskTrpc();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  isPhone.mockReturnValue(false);
  language.current = "sl";
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  server.mockReset();
  server.mockResolvedValue(found([]));
  deskTrpc.dayQuery.mockReturnValue(loaded(deskView()));
  deskTrpc.weekQuery.mockReturnValue(loaded(weekViewOf()));
  deskTrpc.rosterWeekQuery.mockReturnValue(loaded(rosterWeek()));
  deskTrpc.customerVisitsQuery.mockImplementation((input: { query: string }, options: object) =>
    useQuery({
      ...(options as UseQueryOptions<CustomerVisits>),
      queryKey: ["customerVisits", input],
      queryFn: () => server(input.query),
    })
  );
});
afterEach(() => {
  vi.useRealTimers();
  cleanup();
  client.clear();
});

const found = (customers: CustomerEntry[], hasMore = false): CustomerVisits => ({
  timeZone: TZ,
  now: NOW.toISOString(),
  customers,
  hasMore,
});
const customer = (over: Partial<CustomerEntry> = {}): CustomerEntry => ({
  bookingId: 700,
  name: "Marija Novak",
  phone: "+38641123456",
  email: null,
  upcoming: [],
  pastCount: 0,
  ...over,
});
const visit = (
  date: string,
  from: string,
  to: string,
  over: Partial<CustomerEntry["upcoming"][number]> = {}
) => ({
  bookingId: 900,
  start: iso(from, date),
  end: iso(to, date),
  memberId: ANA,
  workerName: "Ana",
  serviceNames: ["Barvanje"],
  ...over,
});

function renderDesk(searchParams = "") {
  return render(
    <QueryClientProvider client={client}>
      <NuqsTestingAdapter searchParams={searchParams} hasMemory>
        <TooltipProvider>
          <DeskView />
        </TooltipProvider>
      </NuqsTestingAdapter>
    </QueryClientProvider>
  );
}

const opener = () => screen.getByRole("button", { name: "Poišči stranko" });
const panel = () => screen.getByRole("dialog", { name: "Poišči stranko" });
const field = () => within(panel()).getByRole<HTMLInputElement>("textbox", { name: "Ime ali telefon" });
const type = (text: string) => fireEvent.change(field(), { target: { value: text } });
function openPanel() {
  opener().focus();
  fireEvent.click(opener());
}

describe("the button and the panel", () => {
  it.each([
    "",
    "?view=week",
    "?view=roster",
    "?view=roster&rosterMode=usual",
  ])("is on the calendar at „%s“ and opens ready for typing", (searchParams) => {
    renderDesk(searchParams);
    openPanel();
    expect(field()).toHaveFocus();
  });

  it("on a computer it stands left of „Natisni dan“", () => {
    renderDesk();
    const names = screen.getAllByRole("button").map((b) => b.textContent);
    expect(names.indexOf("Poišči stranko")).toBe(names.indexOf("Natisni dan") - 1);
  });

  it("on a phone it is in the row with the views, 44 px high", () => {
    isPhone.mockReturnValue(true);
    renderDesk();
    expect(opener()).toHaveClass("h-11");
    const row = opener().parentElement as HTMLElement;
    expect(within(row).getByRole("radio", { name: "Dan" })).toBeInTheDocument();
    expect(within(row).queryByRole("button", { name: "Danes" })).toBeNull();
  });

  it("Escape, X and a tap outside close it, and the focus returns to the button", async () => {
    renderDesk();
    const ways = [
      () => fireEvent.keyDown(field(), { key: "Escape" }),
      () => fireEvent.click(within(panel()).getByRole("button", { name: "Zapri" })),
      () => fireEvent.pointerDown(document.body),
    ];
    for (const close of ways) {
      openPanel();
      // The panel listens for taps outside from the next tick on.
      await new Promise((resolve) => setTimeout(resolve, 0));
      close();
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      await waitFor(() => expect(opener()).toHaveFocus());
    }
  });
});

const MARIJA = customer({
  upcoming: [
    visit("2026-11-17", "10:30", "12:15"),
    visit("2027-01-19", "09:00", "09:45", {
      bookingId: 901,
      memberId: BOR,
      workerName: "Bor",
      serviceNames: ["Moško striženje", "Fen"],
    }),
  ],
  pastCount: 8,
});
const nextTick = () => new Promise((resolve) => setTimeout(resolve, 0));
const results = () => within(panel()).findByRole("list", { name: "Najdene stranke" });
/** Opens the panel, types and waits for the list. */
async function search(text: string) {
  openPanel();
  type(text);
  return results();
}
/** The first line of a visit, „jutri, 17. november · 10:30–12:15“, in one piece. */
const lineOf = (text: string) => (_: string, element: Element | null) =>
  element?.tagName === "SPAN" && element.textContent === text;
/** The texts of one customer's card, in order. */
const cardOf = (name: string) => {
  const heading = within(panel()).getByRole("heading", { name });
  return within(heading.closest("li") as HTMLElement);
};

describe("searching", () => {
  it("says how much to type and asks the server nothing below 2 letters or 3 digits", async () => {
    renderDesk();
    openPanel();
    for (const text of ["", "m", "04", "m 1"]) {
      type(text);
      expect(
        within(panel()).getByText("Vpišite vsaj 2 črki imena ali 3 številke telefona.")
      ).toBeInTheDocument();
    }
    await new Promise((resolve) => setTimeout(resolve, 350));
    expect(server).not.toHaveBeenCalled();
    type("040");
    await waitFor(() => expect(server).toHaveBeenCalledWith("040"));
  });

  it("asks once, 300 ms after the last key", async () => {
    server.mockResolvedValue(found([MARIJA]));
    renderDesk();
    openPanel();
    for (const text of ["ma", "mar", "mari", "marija "]) type(text);
    expect(server).not.toHaveBeenCalled();
    await results();
    expect(server.mock.calls).toEqual([["marija"]]);
  });

  it("nobody found: a message with a tip, not an empty panel", async () => {
    renderDesk();
    openPanel();
    type("zupanova");
    expect(
      await within(panel()).findByText(/^Preverite zapis ali poskusite s telefonsko številko\.$/)
    ).toBeVisible();
    expect(within(panel()).getByText("Ni najdenih strank.", { ignore: "[role=status]" })).toBeInTheDocument();
    expect(within(panel()).queryByRole("list")).toBeNull();
  });

  it("a failure is never read as „nobody“: the message with „Poskusi znova“, which asks again", async () => {
    server.mockRejectedValueOnce(new Error("offline"));
    renderDesk();
    openPanel();
    type("marija");
    const alert = await within(panel()).findByRole("alert");
    expect(alert).toHaveTextContent("Strank ni bilo mogoče naložiti.");
    expect(within(panel()).queryByText("Ni najdenih strank.")).toBeNull();
    server.mockResolvedValue(found([MARIJA]));
    fireEvent.click(within(alert).getByRole("button", { name: "Poskusi znova" }));
    await results();
    expect(within(panel()).queryByRole("alert")).toBeNull();
  });

  it("the earlier results stay, dimmed, until the next ones are here", async () => {
    server.mockResolvedValueOnce(found([MARIJA]));
    renderDesk();
    const list = await search("marija");
    expect(list).not.toHaveClass("opacity-60");
    let answer: (value: CustomerVisits) => void = () => undefined;
    server.mockReturnValueOnce(
      new Promise((resolve) => {
        answer = resolve;
      })
    );
    type("marija k");
    // Dimmed from the first key on, not only while the request runs.
    expect(await results()).toHaveClass("opacity-60");
    await waitFor(() => expect(server).toHaveBeenLastCalledWith("marija k"));
    expect(cardOf("Marija Novak").getAllByRole("listitem")).toHaveLength(2);
    expect(await results()).toHaveClass("opacity-60");
    answer(found([customer({ name: "Marija Kos" })]));
    await waitFor(() => expect(within(panel()).queryByRole("heading", { name: "Marija Novak" })).toBeNull());
    expect(cardOf("Marija Kos")).toBeTruthy();
    expect(await results()).not.toHaveClass("opacity-60");
  });

  it("„Počisti iskanje“ empties the field, stays in it and drops the earlier results", async () => {
    server.mockResolvedValue(found([MARIJA]));
    renderDesk();
    await search("marija");
    fireEvent.click(within(panel()).getByRole("button", { name: "Počisti iskanje" }));
    expect(field().value).toBe("");
    expect(field()).toHaveFocus();
    expect(within(panel()).queryByRole("list")).toBeNull();
    expect(within(panel()).queryByRole("button", { name: "Počisti iskanje" })).toBeNull();
  });

  it("opened again: the last text is there, selected, and the results are read again", async () => {
    server.mockResolvedValueOnce(found([MARIJA]));
    renderDesk();
    await search("marija");
    fireEvent.keyDown(field(), { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    server.mockResolvedValueOnce(found([customer({ upcoming: [visit("2026-11-18", "08:00", "08:30")] })]));
    openPanel();
    expect(field().value).toBe("marija");
    expect([field().selectionStart, field().selectionEnd]).toEqual([0, "marija".length]);
    expect(await within(panel()).findByText(lineOf("sreda, 18. november · 08:00–08:30"))).toBeInTheDocument();
    expect(server).toHaveBeenCalledTimes(2);
  });
});

/** Marija's 8 past visits, the newest (id 508) on 13 November. */
const PAST = [13, 12, 11, 10, 9, 6, 5, 4].map((day, i) =>
  visit(`2026-11-${String(day).padStart(2, "0")}`, "09:00", "09:30", { bookingId: 508 - i })
);
const AFTER_FIVE = { start: PAST[4].start, bookingId: 504, endedBy: NOW.toISOString() };
const FIRST: PastVisits = { visits: PAST.slice(0, 5), olderCount: 3, next: AFTER_FIVE };
const REST: PastVisits = { visits: PAST.slice(5), olderCount: 0, next: null };

describe("past visits", () => {
  const line = (name: string | RegExp = "Pretekli termini (8)") =>
    cardOf("Marija Novak").getByRole("button", { name });
  const older = () => cardOf("Marija Novak").queryByRole("button", { name: /^Pokaži starejše/ });
  const pastList = () => cardOf("Marija Novak").findByRole("list", { name: /^Pretekli termini/ });
  const daysOf = (list: HTMLElement) =>
    within(list)
      .getAllByRole("button")
      .map((b) => (b.getAttribute("aria-label") ?? "").split(", ")[1]);

  beforeEach(() => {
    server.mockResolvedValue(found([MARIJA, customer({ name: "Marija Kos", bookingId: 701, pastCount: 0 })]));
    deskTrpc.pastVisits.mockImplementation(async (input: { after?: object }) => (input.after ? REST : FIRST));
  });

  it("a line with their number, only when there are any; nothing is loaded before the tap", async () => {
    renderDesk();
    await search("marija");
    expect(line()).toHaveAttribute("aria-expanded", "false");
    expect(cardOf("Marija Kos").queryByRole("button")).toBeNull();
    expect(deskTrpc.pastVisits).not.toHaveBeenCalled();
  });

  it("a tap shows the newest 5, „Pokaži starejše“ the rest; the request names only an appointment", async () => {
    renderDesk();
    await search("marija");
    fireEvent.click(line());
    expect(daysOf(await pastList())).toEqual([13, 12, 11, 10, 9].map((day) => `${day}. november`));
    expect(line()).toHaveAttribute("aria-expanded", "true");
    expect(older()).toHaveTextContent("Pokaži starejše (3)");
    fireEvent.click(older() as HTMLElement);
    await waitFor(async () => expect(within(await pastList()).getAllByRole("button")).toHaveLength(8));
    expect(older()).toBeNull();
    expect(deskTrpc.pastVisits.mock.calls).toEqual([
      [{ bookingId: 700 }],
      [{ bookingId: 700, after: AFTER_FIVE }],
    ]);
  });

  it("a second tap closes the list; opened again, it starts with the newest 5", async () => {
    renderDesk();
    await search("marija");
    fireEvent.click(line());
    await pastList();
    fireEvent.click(older() as HTMLElement);
    await waitFor(() => expect(older()).toBeNull());
    fireEvent.click(line());
    expect(line()).toHaveAttribute("aria-expanded", "false");
    expect(cardOf("Marija Novak").queryByRole("list", { name: /^Pretekli termini/ })).toBeNull();
    await nextTick();
    fireEvent.click(line());
    expect(within(await pastList()).getAllByRole("button")).toHaveLength(5);
  });

  it("a visit reads like an upcoming one, with the day, the time, the worker and the services", async () => {
    const mine = [
      visit("2026-11-16", "07:30", "08:00", { workerName: "Bor", serviceNames: ["Barvanje", "Fen"] }),
      visit("2025-12-24", "09:00", "09:45", { bookingId: 899 }),
    ];
    deskTrpc.pastVisits.mockResolvedValue({ visits: mine, olderCount: 0, next: null });
    renderDesk();
    await search("marija");
    fireEvent.click(line());
    const list = within(await pastList());
    expect(list.getAllByRole("button").map((b) => b.getAttribute("aria-label"))).toEqual([
      "danes, 16. november, 07:30–08:00, Bor, Barvanje, Fen",
      "sreda, 24. december 2025, 09:00–09:45, Ana, Barvanje",
    ]);
    expect(list.getByText(lineOf("sreda, 24. december 2025 · 09:00–09:45"))).toBeInTheDocument();
    expect(list.getByText("Bor · Barvanje, Fen")).toBeInTheDocument();
  });

  it("the numbers are the list's own when a visit has ended since the search", async () => {
    deskTrpc.pastVisits.mockResolvedValue({ ...FIRST, olderCount: 4 });
    renderDesk();
    await search("marija");
    fireEvent.click(line());
    await pastList();
    expect(line(/^Pretekli/)).toHaveTextContent("Pretekli termini (9)");
    expect(older()).toHaveTextContent("Pokaži starejše (4)");
  });

  it("the focus goes to the first older visit, also when the button is gone; a double tap asks once", async () => {
    renderDesk();
    await search("marija");
    fireEvent.click(line());
    await pastList();
    const button = older() as HTMLElement;
    button.focus();
    let answer: (value: PastVisits) => void = () => undefined;
    deskTrpc.pastVisits.mockReturnValueOnce(
      new Promise((resolve) => {
        answer = resolve;
      })
    );
    fireEvent.click(button);
    await nextTick();
    expect(button).toHaveFocus();
    fireEvent.click(button);
    answer(REST);
    await waitFor(() => expect(older()).toBeNull());
    await waitFor(async () => expect(within(await pastList()).getAllByRole("button")[5]).toHaveFocus());
    expect(deskTrpc.pastVisits).toHaveBeenCalledTimes(2);
  });

  it("cannot be loaded: a message under that customer only, the upcoming visits stay, „Poskusi znova“ asks again", async () => {
    deskTrpc.pastVisits.mockRejectedValueOnce(new Error("offline"));
    renderDesk();
    await search("marija");
    fireEvent.click(line());
    const alert = await cardOf("Marija Novak").findByRole("alert");
    expect(alert).toHaveTextContent("Preteklih terminov ni bilo mogoče naložiti.");
    expect(within(panel()).getAllByRole("alert")).toHaveLength(1);
    const upcoming = cardOf("Marija Novak").getByRole("list", { name: "Prihajajoči termini" });
    expect(within(upcoming).getAllByRole("button")).toHaveLength(2);
    expect(cardOf("Marija Kos").getByText("Ni prihajajočih terminov")).toBeInTheDocument();
    fireEvent.click(within(alert).getByRole("button", { name: "Poskusi znova" }));
    expect(within(await pastList()).getAllByRole("button")).toHaveLength(5);
    expect(within(panel()).queryByRole("alert")).toBeNull();
    expect(line()).toHaveFocus();
  });

  it("the older ones cannot be loaded: those already shown stay, and „Poskusi znova“ goes on after them", async () => {
    renderDesk();
    await search("marija");
    fireEvent.click(line());
    await pastList();
    deskTrpc.pastVisits.mockRejectedValueOnce(new Error("offline"));
    fireEvent.click(older() as HTMLElement);
    const alert = await cardOf("Marija Novak").findByRole("alert");
    expect(within(await pastList()).getAllByRole("button")).toHaveLength(5);
    expect(older()).toBeNull();
    fireEvent.click(within(alert).getByRole("button", { name: "Poskusi znova" }));
    await waitFor(async () => expect(within(await pastList()).getAllByRole("button")).toHaveLength(8));
    expect(deskTrpc.pastVisits.mock.calls.slice(1)).toEqual([
      [{ bookingId: 700, after: AFTER_FIVE }],
      [{ bookingId: 700, after: AFTER_FIVE }],
    ]);
    expect(within(panel()).queryByRole("alert")).toBeNull();
  });

  it("the shown ones cannot be read again: „Poskusi znova“ reads those again, not older ones", async () => {
    renderDesk();
    await search("marija");
    fireEvent.click(line());
    await pastList();
    // The older ones failed once and then came; that is over.
    deskTrpc.pastVisits.mockRejectedValueOnce(new Error("offline"));
    const olderPage = {
      ...REST,
      visits: PAST.slice(5, 7),
      olderCount: 1,
      next: { ...AFTER_FIVE, bookingId: 502 },
    };
    fireEvent.click(older() as HTMLElement);
    const failed = await cardOf("Marija Novak").findByRole("alert");
    deskTrpc.pastVisits.mockResolvedValueOnce(olderPage);
    fireEvent.click(within(failed).getByRole("button", { name: "Poskusi znova" }));
    await waitFor(async () => expect(within(await pastList()).getAllByRole("button")).toHaveLength(7));
    deskTrpc.pastVisits.mockClear();
    deskTrpc.pastVisits.mockRejectedValueOnce(new Error("offline"));
    // Back at the browser's window.
    fireEvent(window, new Event("visibilitychange"));
    const alert = await cardOf("Marija Novak").findByRole("alert");
    expect(within(await pastList()).getAllByRole("button")).toHaveLength(7);
    deskTrpc.pastVisits.mockClear();
    fireEvent.click(within(alert).getByRole("button", { name: "Poskusi znova" }));
    await waitFor(() => expect(within(panel()).queryByRole("alert")).toBeNull());
    expect(deskTrpc.pastVisits.mock.calls[0]).toEqual([{ bookingId: 700 }]);
    expect(line(/^Pretekli/)).toHaveFocus();
  });

  it("the list read again from the top keeps its length and its newest visits", async () => {
    renderDesk();
    await search("marija");
    fireEvent.click(line());
    await pastList();
    fireEvent.click(older() as HTMLElement);
    await waitFor(() => expect(older()).toBeNull());
    deskTrpc.pastVisits.mockClear();
    // Back at the browser's window.
    fireEvent(window, new Event("visibilitychange"));
    await waitFor(() => expect(deskTrpc.pastVisits).toHaveBeenCalledTimes(2));
    expect(deskTrpc.pastVisits.mock.calls[0]).toEqual([{ bookingId: 700 }]);
    expect(daysOf(await pastList())).toEqual([13, 12, 11, 10, 9, 6, 5, 4].map((day) => `${day}. november`));
  });
});

describe("the list", () => {
  it("each customer with the phone as dialled at home and every upcoming visit", async () => {
    server.mockResolvedValue(found([MARIJA, customer({ name: "Luka Novak", phone: "+38640018220" })]));
    renderDesk();
    await search("novak");
    const headings = within(panel()).getAllByRole("heading", { level: 3 });
    expect(headings.map((h) => h.textContent)).toEqual(["Marija Novak", "Luka Novak"]);
    const marija = cardOf("Marija Novak");
    expect(marija.getByText("041 123 456")).toBeInTheDocument();
    expect(marija.getByText(lineOf("jutri, 17. november · 10:30–12:15"))).toBeInTheDocument();
    expect(marija.getByText("Ana · Barvanje")).toBeInTheDocument();
    // Another year is written out.
    expect(marija.getByText(lineOf("torek, 19. januar 2027 · 09:00–09:45"))).toBeInTheDocument();
    expect(marija.getByText("Bor · Moško striženje, Fen")).toBeInTheDocument();
    expect(cardOf("Luka Novak").getByText("Ni prihajajočih terminov")).toBeInTheDocument();
    expect(marija.queryByText("Ni prihajajočih terminov")).toBeNull();
  });

  it("a time never breaks in the middle: on a narrow phone it moves to the next line as a whole", async () => {
    server.mockResolvedValue(found([MARIJA]));
    renderDesk();
    await search("marija");
    expect(cardOf("Marija Novak").getByText("10:30–12:15")).toHaveClass("whitespace-nowrap");
  });

  it("„danes“ and „jutri“ follow the server's clock and the business's day, not the device", async () => {
    // 23:30 UTC on the 16th is already the 17th in Ljubljana.
    server.mockResolvedValue({ ...found([MARIJA]), now: "2026-11-16T23:30:00.000Z" });
    renderDesk();
    await search("marija");
    expect(cardOf("Marija Novak").getByText(lineOf("danes, 17. november · 10:30–12:15"))).toBeInTheDocument();
  });

  it("without a phone the e-mail stands there; with neither, the note about different people", async () => {
    server.mockResolvedValue(
      found([
        customer({ name: "Marija Mail", phone: null, email: "marija@example.com" }),
        customer({ name: "Marija Ime", phone: null }),
      ])
    );
    renderDesk();
    await search("marija");
    const note = "Pod istim imenom so lahko različne osebe.";
    expect(cardOf("Marija Mail").getByText("marija@example.com")).toBeInTheDocument();
    expect(cardOf("Marija Mail").queryByText(note)).toBeNull();
    expect(cardOf("Marija Ime").getByText("Brez kontakta")).toBeInTheDocument();
    expect(cardOf("Marija Ime").getByText(note)).toBeInTheDocument();
  });

  it("says when there are more customers than shown", async () => {
    const more = "Prikazanih je prvih 8 strank. Za druge vpišite več črk ali številk.";
    server.mockResolvedValueOnce(found([MARIJA], true));
    renderDesk();
    await search("mar");
    expect(within(panel()).getByText(more)).toBeInTheDocument();
    server.mockResolvedValueOnce(found([MARIJA]));
    type("marija");
    await waitFor(() => expect(within(panel()).queryByText(more)).toBeNull());
  });

  it("a screen reader hears how many were found and each visit in full", async () => {
    server.mockResolvedValueOnce(found([MARIJA, customer({ name: "Marija Kos" })]));
    renderDesk();
    await search("marija");
    const said = within(panel()).getByRole("status");
    expect(said).toHaveTextContent(/^Najdene stranke: 2$/);
    const visits = within(cardOf("Marija Novak").getByRole("list", { name: "Prihajajoči termini" }));
    expect(visits.getAllByRole("button").map((b) => b.getAttribute("aria-label"))).toEqual([
      "jutri, 17. november, 10:30–12:15, Ana, Barvanje",
      "torek, 19. januar 2027, 09:00–09:45, Bor, Moško striženje, Fen",
    ]);
    server.mockResolvedValueOnce(found([MARIJA], true));
    type("mar");
    await waitFor(() => expect(said).toHaveTextContent(/^Najdene stranke: več kot 8$/));
    server.mockResolvedValueOnce(found([]));
    type("marij");
    await waitFor(() => expect(said).toHaveTextContent(/^Ni najdenih strank\.$/));
  });

  it("names with an apostrophe or an ampersand show as typed", async () => {
    server.mockResolvedValue(
      found([customer({ name: "Ana & Maja O'Hara", upcoming: [visit("2026-11-16", "09:00", "09:30")] })])
    );
    renderDesk();
    await search("ana");
    expect(cardOf("Ana & Maja O'Hara").getByText(lineOf("danes, 16. november · 09:00–09:30"))).toBeTruthy();
  });

  it("in English", async () => {
    language.current = "en";
    server.mockResolvedValue(found([MARIJA]));
    renderDesk();
    fireEvent.click(screen.getByRole("button", { name: "Find a customer" }));
    const dialog = within(screen.getByRole("dialog", { name: "Find a customer" }));
    fireEvent.change(dialog.getByRole("textbox", { name: "Name or phone" }), { target: { value: "marija" } });
    expect(await dialog.findByText(lineOf("tomorrow, November 17 · 10:30–12:15"))).toBeInTheDocument();
  });
});
