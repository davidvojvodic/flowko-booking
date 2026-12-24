// Flowko U35: from the list of „Poišči stranko“ to the appointment on the calendar, on the whole screen. The days and
// the search are answered through a real react-query cache, so what loads later, what is read again and what stays is
// the browser's own behaviour. Monday 2026-11-16, 08:07 in Ljubljana; all names are invented.
import { TooltipProvider } from "@radix-ui/react-tooltip";
import { QueryClient, QueryClientProvider, useQuery, type UseQueryOptions } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { CustomerVisit, CustomerVisits } from "@calcom/features/flowkoBusiness/customerVisits";
import type { DeskBooking, DeskView as DeskViewData } from "@calcom/features/flowkoBusiness/desk";

import DeskView from "./desk-view";
import {
  ANA,
  BOR,
  DATE,
  NOW,
  OLGA,
  TZ,
  barvanje,
  booking,
  businessMe,
  deskView,
  iso,
  localeT,
  rosterWeek,
  weekViewOf,
} from "./desk.fixture";
import { deskTrpc, resetDeskTrpc } from "./desk.testDoubles";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@calcom/lib/hooks/useLocale", () => ({
  useLocale: () => ({ t: localeT("sl"), i18n: { language: "sl" } }),
}));
const isPhone = vi.fn(() => false);
vi.mock("@calcom/lib/hooks/useMediaQuery", () => ({ default: () => isPhone() }));
const me = vi.fn(() => businessMe(OLGA, "OWNER", false));
vi.mock("@calcom/web/lib/flowko/useFlowkoBusiness", () => ({ useFlowkoBusiness: () => me() }));
vi.mock("@calcom/trpc/react", async () => (await import("./desk.testDoubles")).trpcModule);
vi.mock("@calcom/ui/components/toast", () => ({ showToast: vi.fn() }));

const WEDNESDAY = "2026-11-18";
const marija = { name: "Marija Novak", phone: "+38641123456", email: null };
/** Wednesday with Bor. */
const cut = booking({
  bookingId: 301,
  memberId: BOR,
  start: iso("13:00", WEDNESDAY),
  end: iso("13:30", WEDNESDAY),
  title: "Moško striženje",
  customer: marija,
});
const beforeCut = booking({
  bookingId: 302,
  memberId: BOR,
  start: iso("12:00", WEDNESDAY),
  end: iso("12:30", WEDNESDAY),
  title: "Fen",
  customer: { name: "Petra Kos", phone: null, email: null },
});

/** The appointments of the salon; a test changes them as another device or a write would. */
let salon: DeskBooking[];
const dayServer = vi.fn<(date: string) => Promise<DeskViewData>>();
const searchServer = vi.fn<(query: string) => Promise<CustomerVisits>>();
let client: QueryClient;

const dateOf = (b: DeskBooking) => b.start.slice(0, 10);
const dayOf = (date: string) => deskView({ bookings: salon.filter((b) => dateOf(b) === date) }, date);
const visitOf = (b: DeskBooking): CustomerVisit => ({
  bookingId: b.bookingId,
  start: b.start,
  end: b.end,
  memberId: b.memberId,
  workerName: b.memberId === ANA ? "Ana" : "Bor",
  serviceNames: b.serviceNames,
});
/** Everybody called Marija with their appointments, as the server lists them. */
const visitsOf = (): CustomerVisits => {
  const booked = salon.filter((b) => b.customer.name.startsWith("Marija") && !b.cancelled);
  return {
    timeZone: TZ,
    now: NOW.toISOString(),
    hasMore: false,
    customers: Array.from(new Set(booked.map((b) => b.customer.name))).map((name) => ({
      bookingId: booked.find((b) => b.customer.name === name)?.bookingId ?? 0,
      name,
      phone: "+38641123456",
      email: null,
      pastCount: 0,
      upcoming: booked.filter((b) => b.customer.name === name).map(visitOf),
    })),
  };
};

/** The appointment brought into view, and how (jsdom has no layout, so where it lands is for the walk). */
const scrolledTo = vi.fn<(appointment: string | null | undefined, behavior?: ScrollBehavior) => void>();

beforeEach(() => {
  vi.clearAllMocks();
  Element.prototype.scrollIntoView = function (options) {
    const block = this.closest("[data-testid^='desk-booking-']");
    scrolledTo(
      block?.getAttribute("data-testid"),
      typeof options === "object" ? options.behavior : undefined
    );
  };
  resetDeskTrpc();
  window.localStorage.clear();
  window.sessionStorage.clear();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  isPhone.mockReturnValue(false);
  me.mockReturnValue(businessMe(OLGA, "OWNER", false));
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 1000 } } });
  salon = [barvanje, beforeCut, cut];
  dayServer.mockReset().mockImplementation(async (date) => dayOf(date));
  searchServer.mockReset().mockImplementation(async () => visitsOf());
  deskTrpc.dayQuery.mockImplementation((input: { date: string }, options: object) =>
    useQuery({
      ...(options as UseQueryOptions<DeskViewData>),
      queryKey: ["day", input],
      queryFn: () => dayServer(input.date),
    })
  );
  deskTrpc.customerVisitsQuery.mockImplementation((input: { query: string }, options: object) =>
    useQuery({
      ...(options as UseQueryOptions<CustomerVisits>),
      queryKey: ["customerVisits", input],
      queryFn: () => searchServer(input.query),
    })
  );
  deskTrpc.invalidateDay.mockImplementation((input?: { date: string }) =>
    client.invalidateQueries({ queryKey: input ? ["day", input] : ["day"] })
  );
  deskTrpc.invalidateCustomerVisits.mockImplementation(() =>
    client.invalidateQueries({ queryKey: ["customerVisits"] })
  );
  const loaded = (data: unknown) => ({
    data,
    dataUpdatedAt: NOW.getTime(),
    refetch: vi.fn(),
    isPending: false,
    error: null,
  });
  deskTrpc.weekQuery.mockReturnValue(loaded(weekViewOf()));
  deskTrpc.rosterWeekQuery.mockReturnValue(loaded(rosterWeek()));
});
afterEach(() => {
  vi.useRealTimers();
  cleanup();
  Reflect.deleteProperty(Element.prototype, "scrollIntoView");
  client.clear();
});

const url = vi.fn();
function deskTree(searchParams: string) {
  return (
    <QueryClientProvider client={client}>
      <NuqsTestingAdapter
        searchParams={searchParams}
        hasMemory
        onUrlUpdate={(e) => url(e.searchParams.toString())}>
        <TooltipProvider>
          <DeskView />
        </TooltipProvider>
      </NuqsTestingAdapter>
    </QueryClientProvider>
  );
}
const renderDesk = (searchParams = "") => render(deskTree(searchParams));

const opener = () => screen.getByRole("button", { name: "Poišči stranko" });
const panel = () => screen.getByRole("dialog", { name: "Poišči stranko" });
const field = () => within(panel()).getByRole<HTMLInputElement>("textbox", { name: "Ime ali telefon" });
const visitButton = (name: RegExp) => within(panel()).findByRole("button", { name });
/** „Poišči stranko“, „marija“, and a tap on the visit. */
async function find(name: RegExp) {
  fireEvent.click(opener());
  fireEvent.change(field(), { target: { value: "marija" } });
  fireEvent.click(await visitButton(name));
}
const tick = () => act(() => new Promise<void>((done) => setTimeout(done, 0)));
/** The appointment's own sheet, once the focus is in it. */
async function openedSheet(name: string) {
  const sheet = await screen.findByRole("dialog", { name });
  await waitFor(() => expect(sheet).toContainElement(document.activeElement as HTMLElement));
  await tick(); // It listens for Escape from the next tick on.
  return sheet;
}
async function closeSheet(name: string) {
  fireEvent.keyDown(await openedSheet(name), { key: "Escape" });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
}
const CUT = /^sreda, 18\. november, 13:00–13:30, Bor/;
const BARVANJE = /^danes, 16\. november, 09:00–10:40, Ana/;

describe("a tap on a visit", () => {
  it.each([
    "",
    "?date=2026-11-18",
    "?view=week&worker=2",
    "?view=roster",
  ])("from the calendar at „%s“ shows the day and opens the appointment", async (searchParams) => {
    renderDesk(searchParams);
    await find(CUT);
    const sheet = await openedSheet("Moško striženje");
    expect(within(sheet).getByTestId("desk-details-time")).toHaveTextContent("18. 11. 2026 · 13:00–13:30");
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    await closeSheet("Moško striženje");
    expect(screen.getByRole("radio", { name: "Dan" })).toBeChecked();
    expect(screen.getByRole("button", { name: /sreda, 18\. november 2026/ })).toBeInTheDocument();
    // On a computer every column stays.
    expect(screen.getAllByTestId(/^desk-column-header-/)).toHaveLength(5);
  });

  it("a past visit opens the same way", async () => {
    const lastWeek = "2026-11-11";
    const earlier = booking({
      bookingId: 290,
      memberId: BOR,
      start: iso("10:00", lastWeek),
      end: iso("10:30", lastWeek),
      title: "Britje",
      customer: marija,
    });
    salon.push(earlier);
    const [customer] = visitsOf().customers;
    searchServer.mockResolvedValue({ ...visitsOf(), customers: [{ ...customer, upcoming: [], pastCount: 1 }] });
    deskTrpc.pastVisits.mockResolvedValue({ visits: [visitOf(earlier)], olderCount: 0, next: null });
    renderDesk();
    await find(/^Pretekli termini \(1\)$/);
    fireEvent.click(await visitButton(/^sreda, 11\. november, 10:00–10:30, Bor/));
    await closeSheet("Britje");
    const block = within(screen.getByTestId("desk-booking-290")).getByRole("button", { current: true });
    await waitFor(() => expect(block).toHaveFocus());
  });

  it("on a phone the calendar changes to that worker too", async () => {
    isPhone.mockReturnValue(true);
    renderDesk();
    await find(CUT);
    await closeSheet("Moško striženje");
    expect(screen.getAllByTestId(/^desk-column-header-/).map((h) => h.textContent)).toEqual(["Bor"]);
    expect(screen.getByLabelText<HTMLSelectElement>("Delavec").value).toBe(String(BOR));
  });

  it("opens when the day has been read, not before", async () => {
    let answer: (day: DeskViewData) => void = () => undefined;
    renderDesk();
    await screen.findByTestId("desk-booking-101");
    dayServer.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    await find(CUT);
    expect(await screen.findByText("Nalaganje...")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
    await act(async () => answer(dayOf(WEDNESDAY)));
    await openedSheet("Moško striženje");
  });

  it("an appointment made on another device a moment ago is not on the day shown yet: the day is read again", async () => {
    const latest = booking({
      bookingId: 303,
      memberId: BOR,
      start: iso("16:00"),
      end: iso("16:30"),
      title: "Zadnji",
    });
    renderDesk();
    await screen.findByTestId("desk-booking-101");
    salon.push({ ...latest, customer: marija });
    await find(/^danes, 16\. november, 16:00–16:30, Bor/);
    await openedSheet("Zadnji");
  });

  it("another day opened before that day was read: nothing opens later", async () => {
    let answer: (day: DeskViewData) => void = () => undefined;
    renderDesk();
    await screen.findByTestId("desk-booking-101");
    dayServer.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    await find(CUT);
    fireEvent.click(await screen.findByRole("button", { name: "Prejšnji dan" }));
    await act(async () => answer(dayOf(WEDNESDAY)));
    fireEvent.click(screen.getByRole("button", { name: "Naslednji dan" }));
    expect(await screen.findByTestId("desk-booking-301")).toBeInTheDocument();
    await tick();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("the mark", () => {
  /** The appointments marked on the calendar, one name per marked part. */
  const marked = () =>
    screen
      .queryAllByRole("button", { current: true })
      .map((b) => b.closest("[data-testid]")?.getAttribute("data-testid"));

  it("is on every working part of the chosen appointment, and stays after closing it", async () => {
    renderDesk();
    await find(BARVANJE);
    await closeSheet("Barvanje");
    expect(marked()).toEqual(["desk-booking-101", "desk-booking-101"]);
  });

  it("an appointment opened by a tap on the calendar gets none", async () => {
    renderDesk();
    const block = await screen.findByTestId("desk-booking-101");
    fireEvent.click(within(block).getAllByRole("button")[0]);
    await closeSheet("Barvanje");
    expect(marked()).toEqual([]);
  });

  it("goes when another day or view is opened, and does not come back with the day", async () => {
    const { rerender } = renderDesk();
    const ways: [string, () => void, () => void][] = [
      [
        "the next day",
        () => fireEvent.click(screen.getByRole("button", { name: "Naslednji dan" })),
        () => fireEvent.click(screen.getByRole("button", { name: "Prejšnji dan" })),
      ],
      [
        "the week",
        () => fireEvent.click(screen.getByRole("radio", { name: "Teden" })),
        () => fireEvent.click(screen.getByRole("radio", { name: "Dan" })),
      ],
      [
        "the roster",
        () => fireEvent.click(screen.getByRole("radio", { name: "Urnik" })),
        () => fireEvent.click(screen.getByRole("radio", { name: "Dan" })),
      ],
      [
        "the browser's Back",
        () => rerender(deskTree("?date=2026-11-17")),
        () => rerender(deskTree("?date=2026-11-18")),
      ],
    ];
    for (const [way, leave, back] of ways) {
      await find(CUT);
      await closeSheet("Moško striženje");
      expect(marked(), way).toEqual(["desk-booking-301"]);
      leave();
      await waitFor(() => expect(marked(), way).toEqual([]));
      back();
      await screen.findByTestId("desk-booking-301");
      await tick();
      expect(marked(), way).toEqual([]);
    }
  });

  it("goes when another appointment is opened", async () => {
    renderDesk();
    await find(CUT);
    await closeSheet("Moško striženje");
    fireEvent.click(within(screen.getByTestId("desk-booking-301")).getByRole("button"));
    await closeSheet("Moško striženje");
    expect(marked()).toEqual(["desk-booking-301"]);
    fireEvent.click(within(screen.getByTestId("desk-booking-302")).getByRole("button"));
    await closeSheet("Fen");
    expect(marked()).toEqual([]);
  });

  it("goes on a phone when another worker is shown", async () => {
    isPhone.mockReturnValue(true);
    renderDesk();
    await find(CUT);
    await closeSheet("Moško striženje");
    expect(marked()).toEqual(["desk-booking-301"]);
    const worker = screen.getByLabelText("Delavec");
    fireEvent.change(worker, { target: { value: String(ANA) } });
    fireEvent.change(worker, { target: { value: String(BOR) } });
    expect(await screen.findByTestId("desk-booking-301")).toBeInTheDocument();
    expect(marked()).toEqual([]);
  });

  it("the browser's Back with the appointment open closes it", async () => {
    const { rerender } = renderDesk();
    await find(CUT);
    await openedSheet("Moško striženje");
    rerender(deskTree("?date=2026-11-17"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    rerender(deskTree("?date=2026-11-18"));
    expect(await screen.findByTestId("desk-booking-301")).toBeInTheDocument();
    await tick();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("scrolling to the appointment", () => {
  it("brings it into view behind the sheet, never smoothly, and again when it is chosen again", async () => {
    renderDesk();
    await find(CUT);
    await openedSheet("Moško striženje");
    expect(scrolledTo.mock.calls).toEqual([["desk-booking-301", undefined]]);
    await closeSheet("Moško striženje");
    // The day is shown already, and the user has scrolled away in the meantime.
    await find(CUT);
    await openedSheet("Moško striženje");
    expect(scrolledTo.mock.calls).toEqual([
      ["desk-booking-301", undefined],
      ["desk-booking-301", undefined],
    ]);
  });

  it("the grid scrolls in its own box, so that it stands below the names with the time before it", async () => {
    // On the page the grid starts 200 px down; the appointment is 900 px down, out of view.
    const top = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
      this: Element
    ) {
      const y = this.closest("[data-testid='desk-booking-301']") ? 900 : 200;
      return { top: y } as DOMRect;
    });
    renderDesk("?date=2026-11-18");
    await find(CUT);
    await openedSheet("Moško striženje");
    top.mockRestore();
    const below = 900 - 200 - screen.getByTestId("desk-grid-scroll").scrollTop;
    expect(below).toBeGreaterThan(40);
    expect(below).toBeLessThan(200);
  });

  it("follows it when it gets another time on the same day", async () => {
    renderDesk();
    await find(CUT);
    await closeSheet("Moško striženje");
    scrolledTo.mockClear();
    salon = [barvanje, beforeCut, { ...cut, start: iso("17:00", WEDNESDAY), end: iso("17:30", WEDNESDAY) }];
    await act(() => client.invalidateQueries({ queryKey: ["day"] }));
    await waitFor(() => expect(scrolledTo.mock.calls).toEqual([["desk-booking-301", undefined]]));
  });

  it("a tap on an appointment moves nothing, also on the marked one", async () => {
    renderDesk("?date=2026-11-18");
    await find(CUT);
    await closeSheet("Moško striženje");
    scrolledTo.mockClear();
    for (const [id, title] of [
      [301, "Moško striženje"],
      [302, "Fen"],
    ] as const) {
      fireEvent.click(within(screen.getByTestId(`desk-booking-${id}`)).getByRole("button"));
      await closeSheet(title);
    }
    expect(scrolledTo).not.toHaveBeenCalled();
  });
});

describe("the focus", () => {
  /** Behind an open sheet they are hidden from a screen reader. */
  const workingParts = (id: number) =>
    within(screen.getByTestId(`desk-booking-${id}`)).getAllByRole("button", { hidden: true });

  it.each([
    "",
    "?date=2026-11-18",
  ])("from „%s“ it goes into the sheet, never back to the search button", async (at) => {
    renderDesk(at);
    const back = vi.fn();
    opener().addEventListener("focus", back);
    await find(CUT);
    await openedSheet("Moško striženje");
    expect(back).not.toHaveBeenCalled();
  });

  it("closing the sheet, by Escape or by its X, puts it on the appointment", async () => {
    renderDesk();
    const ways = [
      (sheet: HTMLElement) => fireEvent.keyDown(sheet, { key: "Escape" }),
      (sheet: HTMLElement) => fireEvent.click(within(sheet).getAllByRole("button")[0]),
    ];
    for (const close of ways) {
      await find(BARVANJE);
      close(await openedSheet("Barvanje"));
      await waitFor(() => expect(workingParts(101)[0]).toHaveFocus());
      expect(screen.queryByRole("dialog")).toBeNull();
    }
  });

  it.each([
    {
      name: "cancelled",
      asked: deskTrpc.cancel,
      over: { status: "CANCELLED" as const, cancelled: { by: "desk" as const, at: null } },
      write: () => {
        fireEvent.click(screen.getByRole("button", { name: "Odpovej termin" }));
        const question = within(screen.getByRole("dialog", { name: "Odpovej termin" }));
        fireEvent.click(question.getByRole("button", { name: "Odpovej termin" }));
      },
      drawn: /^Odpovedano · 13:00–13:30/,
    },
    {
      name: "moved to another time",
      asked: deskTrpc.move,
      over: { start: iso("16:00", WEDNESDAY), end: iso("16:30", WEDNESDAY) },
      write: () => {
        fireEvent.click(screen.getByRole("button", { name: "Prestavi" }));
        fireEvent.change(screen.getByLabelText("Čas"), { target: { value: "16:00" } });
        fireEvent.click(screen.getByRole("button", { name: "Potrdi prestavitev" }));
      },
      drawn: /^16:00–16:30/,
    },
  ])("stays on the appointment when it is $name and drawn anew", async ({ asked, over, write, drawn }) => {
    asked.mockResolvedValue({ status: "done" });
    let answer: (day: DeskViewData) => void = () => undefined;
    renderDesk();
    await find(CUT);
    await openedSheet("Moško striženje");
    // The sheet closes at once, the day with the change comes later.
    salon = [barvanje, beforeCut, { ...cut, ...over }];
    dayServer.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    write();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(workingParts(301)[0]).toHaveFocus());
    await act(async () => answer(dayOf(WEDNESDAY)));
    await waitFor(() => expect(workingParts(301)[0]).toHaveAccessibleName(drawn));
    expect(workingParts(301)[0]).toHaveFocus();
  });

  it("stays in the sheet that „Naslednji termin“ opens", async () => {
    renderDesk();
    await find(CUT);
    const sheet = await openedSheet("Moško striženje");
    const taken = vi.fn();
    workingParts(301)[0].addEventListener("focus", taken);
    fireEvent.click(within(sheet).getByRole("button", { name: "Naslednji termin" }));
    await openedSheet("Naslednji termin");
    expect(taken).not.toHaveBeenCalled();
  });
});

describe("the search again", () => {
  it("has the last text, selected, and what was found is read again", async () => {
    renderDesk();
    await find(CUT);
    await closeSheet("Moško striženje");
    salon = [barvanje, beforeCut, { ...cut, start: iso("17:00", WEDNESDAY), end: iso("17:30", WEDNESDAY) }];
    fireEvent.click(opener());
    expect(field().value).toBe("marija");
    expect([field().selectionStart, field().selectionEnd]).toEqual([0, "marija".length]);
    expect(await visitButton(/^sreda, 18\. november, 17:00–17:30, Bor/)).toBeInTheDocument();
  });

  it("opened before the chosen day was read: the appointment does not open over it", async () => {
    let answer: (day: DeskViewData) => void = () => undefined;
    renderDesk();
    await screen.findByTestId("desk-booking-101");
    dayServer.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    await find(CUT);
    fireEvent.click(opener());
    await act(async () => answer(dayOf(WEDNESDAY)));
    await tick();
    expect(screen.getAllByRole("dialog")).toEqual([panel()]);
  });

  it("keeps the text only on the open calendar: not in the address, not on the device", async () => {
    const { unmount } = renderDesk();
    await find(CUT);
    await openedSheet("Moško striženje");
    await waitFor(() => expect(url).toHaveBeenCalled());
    expect(url.mock.lastCall?.[0]).toBe("date=2026-11-18&worker=3");
    expect(JSON.stringify([{ ...window.localStorage }, { ...window.sessionStorage }])).not.toMatch(/marija/i);
    unmount();
    renderDesk();
    fireEvent.click(opener());
    expect(field().value).toBe("");
  });
});

describe("after a change on the calendar", () => {
  const button = (name: string) => screen.getByRole("button", { name });
  const fill = (label: string, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const change = (over: Partial<DeskBooking>) => {
    salon = salon.map((b) => (b === cut ? { ...cut, ...over } : b));
  };
  const later = { start: iso("16:00", WEDNESDAY), end: iso("16:30", WEDNESDAY) };
  const move = () => {
    fireEvent.click(button("Prestavi"));
    fill("Čas", "16:00");
    fireEvent.click(button("Potrdi prestavitev"));
  };
  /** Customers and visits, as a screen reader hears them. */
  const listed = () =>
    Array.from(panel().querySelectorAll("h3, li button")).map(
      (e) => e.getAttribute("aria-label") ?? e.textContent
    );
  const today = "danes, 16. november, 09:00–10:40, Ana, Barvanje";
  const wednesday = (time: string) => `sreda, 18. november, ${time}, Bor, Moško striženje`;

  it.each([
    {
      name: "a move",
      asked: deskTrpc.move,
      write: () => {
        change(later);
        move();
      },
      list: ["Marija Novak", today, wednesday("16:00–16:30")],
    },
    {
      name: "a cancellation",
      asked: deskTrpc.cancel,
      write: () => {
        change({ cancelled: { by: "desk" } as DeskBooking["cancelled"] });
        fireEvent.click(button("Odpovej termin"));
        const question = within(screen.getByRole("dialog", { name: "Odpovej termin" }));
        fireEvent.click(question.getByRole("button", { name: "Odpovej termin" }));
      },
      list: ["Marija Novak", today],
    },
    {
      name: "a new appointment",
      asked: deskTrpc.create,
      write: () => {
        salon.push({ ...cut, ...later, bookingId: 304 });
        fireEvent.click(button("Naslednji termin"));
        fill("Datum", WEDNESDAY);
        fill("Čas", "16:00");
        fireEvent.click(button("Shrani"));
      },
      list: ["Marija Novak", today, wednesday("13:00–13:30"), wednesday("16:00–16:30")],
    },
    {
      name: "a corrected name",
      asked: deskTrpc.correct,
      write: () => {
        change({ customer: { ...marija, name: "Marija Kos" } });
        fireEvent.click(button("Popravi podatke"));
        fill("Ime in priimek", "Marija Kos");
        fireEvent.click(button("Shrani popravek"));
      },
      list: ["Marija Novak", today, "Marija Kos", wednesday("13:00–13:30")],
    },
  ])("$name shows in the results", async ({ asked, write, list }) => {
    asked.mockResolvedValue({ status: "done" });
    renderDesk();
    await find(CUT);
    await openedSheet("Moško striženje");
    write();
    await waitFor(() => expect(asked).toHaveBeenCalledTimes(1));
    const sheet = screen.queryByRole("dialog"); // Only the correction leaves it open.
    if (sheet) fireEvent.keyDown(sheet, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    fireEvent.click(opener());
    await waitFor(() => expect(listed()).toEqual(list));
  });

  it("a change that is saved only after the search was opened again shows too", async () => {
    let saved: (answer: object) => void = () => undefined;
    deskTrpc.move.mockReturnValue(new Promise((resolve) => (saved = resolve)));
    renderDesk();
    await find(CUT);
    await openedSheet("Moško striženje");
    move();
    await closeSheet("Moško striženje");
    fireEvent.click(opener());
    await waitFor(() => expect(searchServer).toHaveBeenCalledTimes(2));
    expect(listed()).toContain(wednesday("13:00–13:30"));
    change(later);
    await act(async () => saved({ status: "moved" }));
    await waitFor(() => expect(listed()).toEqual(["Marija Novak", today, wednesday("16:00–16:30")]));
  });
});

describe("what the opened appointment offers", () => {
  const CHANGES = [
    "Popravi podatke",
    "Prestavi",
    "Naslednji termin",
    "Prestavi k drugemu delavcu",
    "Odpovej termin",
  ];
  const offered = (sheet: HTMLElement) =>
    within(sheet)
      .getAllByRole("button")
      .map((b) => b.textContent)
      .filter(Boolean);

  it("everything to the owner and to reception", async () => {
    for (const user of [businessMe(OLGA, "OWNER", false), businessMe(5, "STAFF", false)]) {
      me.mockReturnValue(user);
      const { unmount } = renderDesk();
      await find(CUT);
      expect(offered(await openedSheet("Moško striženje")), user.me.role).toEqual(CHANGES);
      unmount();
    }
  });

  it("to a worker with an own login only on their own", async () => {
    me.mockReturnValue(businessMe(ANA, "WORKER", false));
    // As the server answers Ana: Bor's appointment allows her nothing.
    const none = { mayMove: false, mayReenter: false, mayCancel: false, mayNoShow: false, mayCorrect: false };
    salon = [barvanje, { ...cut, ...none }];
    dayServer.mockImplementation(async (date) => ({ ...dayOf(date), me: { memberId: ANA, role: "WORKER" } }));
    renderDesk();
    await find(CUT);
    expect(offered(await openedSheet("Moško striženje"))).toEqual([]);
    await closeSheet("Moško striženje");
    await find(BARVANJE);
    expect(offered(await openedSheet("Barvanje"))).toEqual(CHANGES);
  });
});

it("the whole way by keyboard: search, choose, close, open again", async () => {
  const user = userEvent.setup({ delay: null });
  renderDesk();
  await screen.findByTestId("desk-booking-101");
  opener().focus();
  await user.keyboard("{Enter}");
  await waitFor(() => expect(field()).toHaveFocus());
  await user.keyboard("marija");
  const wednesday = await visitButton(CUT);
  await user.tab(); // „Počisti iskanje“
  await user.tab(); // today's visit
  await user.tab();
  expect(wednesday).toHaveFocus();
  await user.keyboard("{Enter}");
  await openedSheet("Moško striženje");
  await user.keyboard("{Escape}");
  const block = () => within(screen.getByTestId("desk-booking-301")).getByRole("button");
  await waitFor(() => expect(block()).toHaveFocus());
  await user.keyboard("{Enter}");
  await openedSheet("Moško striženje");
  await user.keyboard("{Escape}");
  await waitFor(() => expect(block()).toHaveFocus());
});
