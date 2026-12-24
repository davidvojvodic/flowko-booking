// Flowko U35: from the list of „Poišči stranko“ to the appointment on the calendar, on the whole screen. The days and
// the search are answered through a real react-query cache, so what loads later, what is read again and what stays is
// the browser's own behaviour. Monday 2026-11-16, 08:07 in Ljubljana; all names are invented.
import { TooltipProvider } from "@radix-ui/react-tooltip";
import { QueryClient, QueryClientProvider, useQuery, type UseQueryOptions } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import { Toaster, toast as dismissToasts } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { CustomerVisit, CustomerVisits } from "@calcom/features/flowkoBusiness/customerVisits";
import type { DeskBooking, DeskView as DeskViewData } from "@calcom/features/flowkoBusiness/desk";

import DeskView from "./desk-view";
import {
  ANA,
  BOR,
  DAN,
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
const toast = vi.fn<(message: string, variant: string) => unknown>();
vi.mock("@calcom/ui/components/toast", () => ({
  showToast: (message: string, variant: string) => toast(message, variant),
}));

const WEDNESDAY = "2026-11-18";
const marija = { name: "Marija Novak", phone: "+38641123456", email: null };
/** Wednesday with Bor. */
const cut = booking({
  bookingId: 301,
  memberId: BOR,
  start: iso("13:00", WEDNESDAY),
  end: iso("13:30", WEDNESDAY),
  serviceNames: ["Moško striženje"],
  customer: marija,
});
const beforeCut = booking({
  bookingId: 302,
  memberId: BOR,
  start: iso("12:00", WEDNESDAY),
  end: iso("12:30", WEDNESDAY),
  serviceNames: ["Fen"],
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
  toast.mockReset();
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
  deskTrpc.cachedDay.mockImplementation((input: { date: string }) => client.getQueryData(["day", input]));
  deskTrpc.resetDay.mockImplementation((input: { date: string }) =>
    client.resetQueries({ queryKey: ["day", input] })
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
      serviceNames: ["Britje"],
      customer: marija,
    });
    salon.push(earlier);
    const [customer] = visitsOf().customers;
    searchServer.mockResolvedValue({
      ...visitsOf(),
      customers: [{ ...customer, upcoming: [], pastCount: 1 }],
    });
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
      serviceNames: ["Zadnji"],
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
        "„Prepis iz zvezka“",
        () => fireEvent.click(screen.getByRole("button", { name: "Prepis iz zvezka" })),
        () => fireEvent.click(screen.getByRole("button", { name: "Prepis iz zvezka" })),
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

  it("is not pulled to the appointment when another device changes it", async () => {
    renderDesk();
    await find(CUT);
    await closeSheet("Moško striženje");
    await waitFor(() => expect(workingParts(301)[0]).toHaveFocus());
    (document.activeElement as HTMLElement).blur(); // A tap on an empty spot of the page.
    salon = [barvanje, beforeCut, { ...cut, start: iso("16:00", WEDNESDAY), end: iso("16:30", WEDNESDAY) }];
    await act(() => client.invalidateQueries({ queryKey: ["day"] }));
    await waitFor(() => expect(workingParts(301)[0]).toHaveAccessibleName(/^16:00–16:30/));
    expect(document.body).toHaveFocus();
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

describe("unsaved work", () => {
  const question = () => screen.queryByRole("dialog", { name: "Neshranjene spremembe" });
  const answer = (name: string) =>
    fireEvent.click(within(question() as HTMLElement).getByRole("button", { name }));
  const paperButton = () => screen.getByRole("button", { name: "Prepis iz zvezka" });
  const time = () => screen.queryByLabelText<HTMLInputElement>("Čas, 1. vrstica");
  const tuesday = () => screen.queryByTestId(`roster-cell-${ANA}-2026-11-17`);

  const works = [
    {
      name: "a change in „Urnik“",
      at: "?view=roster",
      text: "Spremembe urnika še niso shranjene. Če nadaljujete, bodo izgubljene.",
      start: async () => {
        fireEvent.click(tuesday() as HTMLElement);
        const cell = within(await screen.findByRole("dialog"));
        fireEvent.click(cell.getByRole("button", { name: "Prosto" }));
        fireEvent.click(cell.getByRole("button", { name: "Uporabi" }));
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      },
      work: () => tuesday()?.textContent,
      unsaved: "Prosto",
    },
    {
      name: "a line in „Prepis iz zvezka“",
      at: "?date=2026-11-17",
      text: "Prepis še ni v celoti shranjen. Če nadaljujete, bodo neshranjeni vnosi izgubljeni.",
      start: async () => {
        await screen.findByTestId("desk-grid-scroll");
        fireEvent.click(paperButton());
        fireEvent.change(time() as HTMLElement, { target: { value: "09:15" } });
      },
      work: () => time()?.value,
      unsaved: "09:15",
    },
  ];

  it.each(works)("$name: asks, and before the answer nothing happens", async ({ at, text, start }) => {
    renderDesk(at);
    await start();
    await find(CUT);
    expect(question()).toHaveTextContent(text);
    expect(within(question() as HTMLElement).getByRole("button", { name: "Ostani" })).toHaveFocus();
    await tick();
    expect(url).not.toHaveBeenCalled();
    expect(dayServer).not.toHaveBeenCalledWith(WEDNESDAY);
  });

  it.each(works)("$name: „Ostani“ and Escape keep it, and the search as it was", async ({
    at,
    start,
    work,
    unsaved,
  }) => {
    const user = userEvent.setup({ delay: null });
    renderDesk(at);
    await start();
    fireEvent.click(opener());
    fireEvent.change(field(), { target: { value: "marija" } });
    for (const stay of [() => answer("Ostani"), () => user.keyboard("{Escape}")]) {
      await user.click(await visitButton(CUT));
      expect(question()).not.toBeNull();
      await tick();
      await stay();
      await waitFor(() => expect(question()).toBeNull());
      expect(field().value).toBe("marija");
      const visit = within(panel()).getByRole("button", { name: CUT });
      await waitFor(() => expect(visit).toHaveFocus());
    }
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(opener()).toHaveFocus());
    expect(work()).toBe(unsaved);
    expect(url).not.toHaveBeenCalled();
  });

  it.each(works)("$name: „Zavrzi in nadaljuj“ opens the visit", async ({ at, start, work }) => {
    renderDesk(at);
    await start();
    await find(CUT);
    answer("Zavrzi in nadaljuj");
    await closeSheet("Moško striženje");
    expect(work()).toBeUndefined();
    const block = within(screen.getByTestId("desk-booking-301")).getByRole("button", { current: true });
    await waitFor(() => expect(block).toHaveFocus());
  });

  it("an empty page of „Prepis iz zvezka“ closes without a question, and the visit opens", async () => {
    renderDesk("?date=2026-11-18");
    await screen.findByTestId("desk-booking-301");
    fireEvent.click(paperButton());
    await find(CUT);
    expect(question()).toBeNull();
    await closeSheet("Moško striženje");
    expect(time()).toBeNull();
    expect(paperButton()).toHaveAttribute("aria-pressed", "false");
  });

  it("a line that is just being saved: no question, the visit opens when it is saved", async () => {
    let saved: (answer: object) => void = () => undefined;
    deskTrpc.create.mockReturnValue(new Promise((resolve) => (saved = resolve)));
    renderDesk();
    await screen.findByTestId("desk-booking-101");
    fireEvent.click(paperButton());
    fireEvent.change(time() as HTMLElement, { target: { value: "11" } });
    const services = screen.getByRole("combobox", { name: "Storitve, 1. vrstica" });
    fireEvent.focus(services);
    fireEvent.change(services, { target: { value: "mosko" } });
    fireEvent.keyDown(services, { key: "+" });
    const customer = screen.getByRole("combobox", { name: "Stranka, 1. vrstica" });
    fireEvent.change(customer, { target: { value: "Ana" } });
    fireEvent.keyDown(customer, { key: "Enter" });
    await find(CUT);
    await tick();
    expect(question()).toBeNull();
    expect(url).not.toHaveBeenCalled();
    await act(async () => saved({ status: "created", bookingId: 900, uid: "u" }));
    await openedSheet("Moško striženje");
  });
});

describe("while an appointment is being moved", () => {
  const banner = () => screen.queryByTestId("desk-move-banner");
  const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

  it("opening the search ends the move, and the appointment stays where it was", async () => {
    renderDesk();
    const block = await screen.findByTestId("desk-booking-101");
    fireEvent.click(within(block).getAllByRole("button")[0]);
    await openedSheet("Barvanje");
    click("Prestavi");
    click("ali izberite čas na koledarju");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(banner()).not.toBeNull();
    fireEvent.click(opener());
    await waitFor(() => expect(field()).toHaveFocus());
    expect(banner()).toBeNull();
    await tick();
    fireEvent.keyDown(field(), { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(banner()).toBeNull();
    // A tap in the column books again, it does not move.
    fireEvent.click(screen.getByTestId(`desk-column-${ANA}`), { clientY: 0 });
    expect(await screen.findByRole("dialog", { name: "Nov termin" })).toBeInTheDocument();
    expect(deskTrpc.move).not.toHaveBeenCalled();
  });

  const slowly = (write: typeof deskTrpc.move) => {
    let answer: (value: object) => void = () => undefined;
    write.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    return (value: object) => act(async () => answer(value));
  };
  const moveInSheet = () => {
    click("Prestavi");
    fireEvent.change(screen.getByLabelText("Čas"), { target: { value: "16:00" } });
    click("Potrdi prestavitev");
  };
  const cancelInSheet = () => {
    click("Odpovej termin");
    const question = screen.getByRole("dialog", { name: "Odpovej termin" });
    fireEvent.click(within(question).getByRole("button", { name: "Odpovej termin" }));
  };
  /** Escape until every sheet and question is closed. */
  const closeAll = async () => {
    while (screen.queryByRole("dialog")) {
      await tick();
      fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
      await tick();
    }
  };

  it.each([
    { name: "a move", asked: deskTrpc.move, write: moveInSheet },
    { name: "a cancellation", asked: deskTrpc.cancel, write: cancelInSheet },
  ])("$name that is still being saved does not close the visit chosen meanwhile", async ({
    asked,
    write,
  }) => {
    const saved = slowly(asked);
    renderDesk();
    await find(CUT);
    await openedSheet("Moško striženje");
    write();
    await waitFor(() => expect(asked).toHaveBeenCalledTimes(1));
    await closeAll();
    await find(BARVANJE);
    await openedSheet("Barvanje");
    await saved({ status: "done" });
    await tick();
    expect(screen.getByRole("dialog", { name: "Barvanje" })).toBeInTheDocument();
  });

  it("a move that is still being saved does not end the next one", async () => {
    const saved = slowly(deskTrpc.move);
    renderDesk();
    await find(CUT);
    await openedSheet("Moško striženje");
    moveInSheet();
    await waitFor(() => expect(deskTrpc.move).toHaveBeenCalledTimes(1));
    await closeAll();
    await find(BARVANJE);
    await openedSheet("Barvanje");
    click("Prestavi");
    click("ali izberite čas na koledarju");
    await waitFor(() => expect(banner()).not.toBeNull());
    await saved({ status: "moved" });
    await tick();
    expect(banner()).toHaveTextContent("Kliknite nov čas v stolpcu: Ana");
  });

  it.each([
    {
      name: "on the calendar",
      send: async () => {
        click("Prestavi");
        click("ali izberite čas na koledarju");
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
        fireEvent.click(screen.getByTestId(`desk-column-${BOR}`), { clientY: 0 });
      },
    },
    {
      name: "in the sheet",
      send: async () => {
        moveInSheet();
        await closeAll();
      },
    },
  ])("a move sent $name before the search that needs a confirmation is not asked about any more", async (it) => {
    const answered = slowly(deskTrpc.move);
    renderDesk();
    await find(CUT);
    await openedSheet("Moško striženje");
    await it.send();
    await waitFor(() => expect(deskTrpc.move).toHaveBeenCalledTimes(1));
    await find(BARVANJE);
    await openedSheet("Barvanje");
    const problems = [{ kind: "outside_shift", step: 0 }];
    await answered({ status: "needs_confirm", problems, googleUnavailable: false });
    await tick();
    expect(screen.queryByRole("button", { name: "Vseeno shrani" })).toBeNull();
    expect(screen.getAllByRole("dialog")).toEqual([screen.getByRole("dialog", { name: "Barvanje" })]);
    expect(deskTrpc.move).toHaveBeenCalledTimes(1);
  });
});

describe("the appointment was changed after it was found", () => {
  const GONE = "Termin je bil medtem spremenjen. Poiščite stranko znova.";
  const messages = () => toast.mock.calls.map(([message]) => message);
  const tomorrow = { start: iso("13:00", "2026-11-19"), end: iso("13:30", "2026-11-19") };
  /** The cut as the salon has it now; without `over` it is not there any more. */
  const change = (over?: Partial<DeskBooking>) => {
    salon = salon.flatMap((b) => (b.bookingId !== 301 ? [b] : over ? [{ ...b, ...over }] : []));
  };
  /** „marija“ is found, then another device changes the appointment, then the visit is tapped. */
  async function findChanged(changed: () => void) {
    fireEvent.click(opener());
    fireEvent.change(field(), { target: { value: "marija" } });
    const visit = await visitButton(CUT);
    changed();
    fireEvent.click(visit);
  }
  const toAnotherDay = () => change(tomorrow);
  const toAnotherWorker = () => {
    change();
    salon.push({ ...cut, bookingId: 305, memberId: ANA });
  };

  it.each([
    { name: "to another day", phone: false, changed: toAnotherDay },
    { name: "to another worker", phone: false, changed: toAnotherWorker },
    { name: "to another worker, on a phone", phone: true, changed: toAnotherWorker },
  ])("moved $name: the day says so once, and nothing opens, not later either", async ({ phone, changed }) => {
    isPhone.mockReturnValue(phone);
    renderDesk();
    await findChanged(changed);
    await waitFor(() => expect(messages()).toEqual([GONE]));
    expect(await screen.findByTestId("desk-booking-302")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByRole("button", { current: true })).toBeNull();
    // It comes back to that day, and the day is read again.
    salon = [barvanje, beforeCut, cut];
    await act(() => client.invalidateQueries({ queryKey: ["day"] }));
    expect(await screen.findByTestId("desk-booking-301")).toBeInTheDocument();
    await tick();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByRole("button", { current: true })).toBeNull();
    expect(messages()).toEqual([GONE]);
  });

  it("the message is read out, and the keyboard is on the search again, which finds the new time", async () => {
    const real = await vi.importActual<typeof import("@calcom/ui/components/toast")>(
      "@calcom/ui/components/toast"
    );
    toast.mockImplementation((message) => real.showToast(message, "warning"));
    render(
      <>
        <Toaster />
        {deskTree("")}
      </>
    );
    await findChanged(toAnotherDay);
    expect((await screen.findByText(GONE)).closest("[aria-live]")).toHaveAttribute("aria-live", "polite");
    await waitFor(() => expect(opener()).toHaveFocus());
    await tick();
    expect(opener()).toHaveFocus();
    fireEvent.click(opener());
    expect(field().value).toBe("marija");
    expect(await visitButton(/^četrtek, 19\. november, 13:00–13:30, Bor/)).toBeInTheDocument();
    dismissToasts.dismiss();
  });

  it("the day as it was read before the choice decides nothing", async () => {
    let answer: (day: DeskViewData) => void = () => undefined;
    const slowDay = () => dayServer.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    const answered = () => act(async () => answer(dayOf(WEDNESDAY)));
    // It was not there then, but it is now.
    salon = [barvanje, beforeCut];
    renderDesk("?date=2026-11-18");
    await screen.findByTestId("desk-booking-302");
    salon = [barvanje, beforeCut, cut];
    slowDay();
    await find(CUT);
    await tick();
    expect(messages()).toEqual([]);
    expect(screen.queryByRole("dialog")).toBeNull();
    await answered();
    await closeSheet("Moško striženje");
    expect(messages()).toEqual([]);
    // It was there then, so it opens at once; but it is not there now.
    slowDay();
    await findChanged(toAnotherDay);
    await openedSheet("Moško striženje");
    expect(messages()).toEqual([]);
    await answered();
    await waitFor(() => expect(messages()).toEqual([GONE]));
    expect(screen.queryByRole("dialog")).toBeNull();
    await tick();
    expect(opener()).toHaveFocus();
  });

  it("neither does its first read, still running since before the choice: the day is asked again", async () => {
    const answers: Array<(day: DeskViewData) => void> = [];
    dayServer.mockImplementation(() => new Promise((resolve) => answers.push(resolve)));
    const before = deskView({ bookings: [beforeCut] }, WEDNESDAY);
    renderDesk("?date=2026-11-18");
    await find(CUT);
    await waitFor(() => expect(answers).toHaveLength(2));
    await act(async () => answers[0](before));
    await tick();
    expect(messages()).toEqual([]);
    await act(async () => answers[1](dayOf(WEDNESDAY)));
    await openedSheet("Moško striženje");
    expect(messages()).toEqual([]);
  });

  it.each([
    { name: "back", hours: -1 },
    { name: "forward", hours: 1 },
  ])("the device's clock set $name meanwhile decides nothing either", async ({ hours }) => {
    salon = [barvanje, beforeCut];
    renderDesk("?date=2026-11-18");
    await screen.findByTestId("desk-booking-302");
    salon = [barvanje, beforeCut, cut];
    let answer: (day: DeskViewData) => void = () => undefined;
    dayServer.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    vi.setSystemTime(NOW.getTime() + hours * 3_600_000);
    await find(CUT);
    await tick();
    expect(messages()).toEqual([]);
    vi.setSystemTime(NOW);
    change(tomorrow);
    await act(async () => answer(dayOf(WEDNESDAY)));
    await waitFor(() => expect(messages()).toEqual([GONE]));
  });

  it("another time on the same day with the same worker: it opens there", async () => {
    renderDesk();
    await findChanged(() =>
      change({ start: iso("17:00", WEDNESDAY), end: iso("17:30", WEDNESDAY), steps: null })
    );
    const sheet = await openedSheet("Moško striženje");
    expect(within(sheet).getByTestId("desk-details-time")).toHaveTextContent("18. 11. 2026 · 17:00–17:30");
    expect(messages()).toEqual([]);
  });

  // The server saves, and answers only after the mail and Google: a refresh between the two shows the day as changed.
  describe("the user's own change, the calendar read again before the server has answered", () => {
    const button = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
    const fill = (label: string, value: string) =>
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    const noted = {
      memberId: DAN,
      start: iso("13:00", WEDNESDAY),
      end: iso("13:30", WEDNESDAY),
      mayReenter: false,
    };

    it.each([
      {
        name: "a move to another day",
        found: cut,
        asked: deskTrpc.move,
        saved: toAnotherDay,
        write: () => {
          button("Prestavi");
          fill("Datum", "2026-11-19");
          fill("Čas", "13:00");
          button("Potrdi prestavitev");
        },
        said: "Termin je prestavljen.",
      },
      {
        name: "a hand-over to another worker",
        found: cut,
        asked: deskTrpc.cancel,
        saved: toAnotherWorker,
        write: () => {
          deskTrpc.create.mockResolvedValue({ status: "created", bookingId: 305, uid: "u" });
          button("Prestavi k drugemu delavcu");
          fill("Delavec", String(ANA));
          button("Shrani");
        },
        said: "Termin je prestavljen k: Ana",
      },
      {
        // The calendar has no column for them once nothing is booked there, so a cancelled one is not on it.
        name: "a cancellation at a locked worker",
        found: { ...cut, ...noted },
        asked: deskTrpc.cancel,
        saved: () => change(),
        write: () => {
          button("Odpovej termin");
          const question = within(screen.getByRole("dialog", { name: "Odpovej termin" }));
          fireEvent.click(question.getByRole("button", { name: "Odpovej termin" }));
        },
        said: "Termin je odpovedan.",
      },
    ])("$name: the day stays, and only the change itself is reported", async (own) => {
      let answer: (value: object) => void = () => undefined;
      own.asked.mockImplementation(() => {
        own.saved();
        return new Promise((resolve) => (answer = resolve));
      });
      salon = [barvanje, beforeCut, own.found];
      renderDesk();
      await find(CUT);
      await openedSheet("Moško striženje");
      own.write();
      await waitFor(() => expect(own.asked).toHaveBeenCalledTimes(1));
      await act(() => client.invalidateQueries({ queryKey: ["day"] }));
      await waitFor(() => expect(screen.queryByTestId("desk-booking-301")).toBeNull());
      await tick();
      expect(messages()).toEqual([]);
      expect(screen.getByTestId("desk-booking-302")).toBeInTheDocument();
      await act(async () => answer({ status: "done" }));
      await waitFor(() => expect(messages()).toEqual([own.said]));
      await tick();
      expect(messages()).toEqual([own.said]);
      expect(screen.queryByRole("dialog")).toBeNull();
    });
  });

  describe("the day cannot be loaded", () => {
    const failed = () => screen.findByText("Koledarja ni bilo mogoče naložiti.");
    const retry = () => fireEvent.click(screen.getByRole("button", { name: "Poskusi znova" }));

    it.each([
      { name: "never read before", at: "", shown: "desk-booking-101" },
      { name: "read before the appointment was made", at: "?date=2026-11-18", shown: "desk-booking-302" },
    ])("$name: today's error; after „Poskusi znova“ the appointment opens", async ({ at, shown }) => {
      salon = [barvanje, beforeCut];
      renderDesk(at);
      await screen.findByTestId(shown);
      salon = [barvanje, beforeCut, cut];
      dayServer.mockRejectedValueOnce(new Error("Failed to fetch"));
      await find(CUT);
      expect(await failed()).toBeInTheDocument();
      expect(screen.queryByTestId("desk-grid-scroll")).toBeNull();
      expect(screen.queryByRole("dialog")).toBeNull();
      retry();
      await closeSheet("Moško striženje");
      expect(screen.getAllByRole("button", { current: true })).toHaveLength(1);
      expect(screen.queryByText("Koledarja ni bilo mogoče naložiti.")).toBeNull();
      expect(messages()).toEqual([]);
    });

    it("gone by the time it can be loaded: only then the message", async () => {
      renderDesk();
      dayServer.mockImplementation(async () => Promise.reject(new Error("Failed to fetch")));
      await findChanged(toAnotherDay);
      await failed();
      expect(messages()).toEqual([]);
      dayServer.mockImplementation(async (date) => dayOf(date));
      retry();
      await waitFor(() => expect(messages()).toEqual([GONE]));
      expect(await screen.findByTestId("desk-booking-302")).toBeInTheDocument();
      await waitFor(() => expect(opener()).toHaveFocus());
    });
  });

  it("cancelled: it opens, marked, and shows who cancelled it", async () => {
    renderDesk();
    await findChanged(() => change({ status: "CANCELLED", cancelled: { by: "customer", at: null } }));
    const sheet = await openedSheet("Moško striženje");
    expect(within(sheet).getByTestId("desk-details-cancelled")).toHaveTextContent("Odpovedala stranka");
    await closeSheet("Moško striženje");
    const block = within(screen.getByTestId("desk-booking-301")).getByRole("button", { current: true });
    expect(block).toHaveAccessibleName(/^Odpovedala stranka · 13:00–13:30/);
    await waitFor(() => expect(block).toHaveFocus());
    expect(messages()).toEqual([]);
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
