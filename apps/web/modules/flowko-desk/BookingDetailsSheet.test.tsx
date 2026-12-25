// Flowko U28: the booking details sheet (R5, R12, D4): what the booking is, its history („who did what“), and the
// actions its flags allow: move (tap mode or date + time), move to another worker, no-show and its undo, cancel
// with an optional reason. Every write carries the actor. Flowko U28c: „Prestavi“ opens a move panel in the sheet.
// Flowko U29e: the action literals carry `byCustomer: false` (DeskAction gained the field in Task 5). E6: a cancelled
// booking opens this sheet with a badge, the stored reason and „Odpovedala stranka · …“ for a customer cancel; E10.1:
// names show once with the escaping `t`.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { DeskBooking } from "@calcom/features/flowkoBusiness/desk";

import { BookingDetailsSheet, historyLines } from "./BookingDetailsSheet";
import { ANA, BOR, DAN, OLGA, TZ, at, barvanje, iso, localeT } from "./desk.fixture";
import {
  actorState,
  contextValue,
  DeskTestProvider,
  deskTrpc,
  moveModeState,
  resetDeskTrpc,
  trpcError,
} from "./desk.testDoubles";

vi.mock("@calcom/trpc/react", async () => (await import("./desk.testDoubles")).trpcModule);
vi.mock("@calcom/lib/hooks/useLocale", () => ({ useLocale: () => ({ t: localeT("sl") }) }));
const toast = vi.fn();
vi.mock("@calcom/ui/components/toast", () => ({ showToast: (...args: unknown[]) => toast(...args) }));

const t = localeT("sl");
const all = { mayCancel: true, mayMove: true, mayNoShow: true, mayReenter: true, mayCorrect: true };
const none = { mayCancel: false, mayMove: false, mayNoShow: false, mayReenter: false, mayCorrect: false };

function renderDetails(booking: DeskBooking, over: Parameters<typeof contextValue>[0] = {}) {
  const ctx = contextValue(over);
  const onClose = vi.fn();
  render(
    <DeskTestProvider value={ctx}>
      <BookingDetailsSheet booking={booking} onClose={onClose} />
    </DeskTestProvider>
  );
  return { ctx, onClose };
}

const button = (name: string) => screen.queryByRole("button", { name });

// Flowko U28c: bookings.freeStarts for the move panel (Ana = barvanje's worker).
const freeAnswer = {
  date: "2026-11-16",
  timeZone: TZ,
  slotStepMinutes: 15,
  holiday: null,
  workers: [
    { memberId: ANA, displayName: "Ana", starts: [iso("10:40"), iso("11:00")], googleUnavailable: false },
    { memberId: BOR, displayName: "Bor", starts: [iso("13:30")], googleUnavailable: false },
  ],
};

describe("historyLines (U28 history)", () => {
  it("names who did what and when, overrides listed", () => {
    const lines = historyLines(
      [
        {
          kind: "CREATED",
          actorName: "Olga",
          at: "2026-11-15T10:00:00.000Z",
          details: { overrides: ["overlaps_booking", "outside_shift"] },
          byCustomer: false,
        },
        {
          kind: "RESCHEDULED",
          actorName: "Rok",
          at: "2026-11-15T12:00:00.000Z",
          details: { fromStart: iso("08:30"), toStart: iso("09:00") },
          byCustomer: false,
        },
        {
          kind: "RESCHEDULED",
          actorName: "Rok",
          at: "2026-11-15T12:05:00.000Z",
          details: { fromStart: iso("08:30", "2026-11-17"), toStart: iso("09:00"), overrides: ["time_off"] },
          byCustomer: false,
        },
        {
          kind: "NO_SHOW",
          actorName: "Olga",
          at: "2026-11-16T08:30:00.000Z",
          details: { noShow: true },
          byCustomer: false,
        },
        {
          kind: "NO_SHOW",
          actorName: null,
          at: "2026-11-16T08:40:00.000Z",
          details: { noShow: false },
          byCustomer: false,
        },
        {
          kind: "CANCELLED",
          actorName: "Ana",
          at: "2026-11-16T09:00:00.000Z",
          details: null,
          byCustomer: false,
        },
      ],
      TZ,
      t
    );
    expect(lines).toEqual([
      "Ustvarjeno: Olga · 15. 11. 2026 11:00",
      "Shranjeno kljub opozorilom: prekrivanje s terminom, zunaj izmene",
      "Prestavljeno: Rok · 08:30 → 09:00 · 15. 11. 2026 13:00",
      "Prestavljeno: Rok · 17. 11. 08:30 → 16. 11. 09:00 · 15. 11. 2026 13:05",
      "Shranjeno kljub opozorilom: odsotnost",
      "Neprihod označil(a): Olga · 16. 11. 2026 09:30",
      "Neprihod preklical(a): neznano · 16. 11. 2026 09:40",
      "Odpovedano: Ana · 16. 11. 2026 10:00",
    ]);
  });

  // Flowko U32b
  it("a copied booking says „Prepisano iz zvezka“ with who and when, instead of „Ustvarjeno“", () => {
    const created = {
      kind: "CREATED" as const,
      actorName: "Olga",
      at: "2026-11-15T10:00:00.000Z",
      byCustomer: false,
    };
    expect(
      historyLines([{ ...created, details: { copied: true, overrides: ["outside_shift"] } }], TZ, t)
    ).toEqual(["Prepisano iz zvezka: Olga · 15. 11. 2026 11:00", "Shranjeno kljub opozorilom: zunaj izmene"]);
  });

  // Flowko U32d: an existing kind that had no line; only a correction has `corrected`.
  it("a correction names who, which details and when", () => {
    const action = { kind: "GUESTS_ADDED" as const, actorName: "Olga", at: "2026-11-15T10:00:00.000Z" };
    const corrected = (details: DeskBooking["actions"][number]["details"]) =>
      historyLines([{ ...action, details, byCustomer: false }], TZ, t);
    expect(corrected({ corrected: ["name", "phone", "email"] })).toEqual([
      "Popravljeno: Olga · ime, telefon, e-pošta · 15. 11. 2026 11:00",
    ]);
    expect(corrected({ corrected: ["phone"] })).toEqual(["Popravljeno: Olga · telefon · 15. 11. 2026 11:00"]);
    expect(corrected(null)).toEqual([]);
  });

  // Flowko U41: who made it, in the words of the board; a move by staff keeps its own line.
  it("a visit booked on the page says „Rezervirano prek spleta“ with the day and time, and no name", () => {
    const actions: DeskBooking["actions"] = [
      {
        kind: "CREATED",
        actorName: "Katja Bizjak",
        at: "2026-12-25T19:14:00.000Z",
        details: null,
        byCustomer: true,
      },
      {
        kind: "RESCHEDULED",
        actorName: "Rok",
        at: "2026-12-26T08:00:00.000Z",
        details: { fromStart: "2027-01-15T12:00:00.000Z", toStart: "2027-01-15T13:00:00.000Z" },
        byCustomer: false,
      },
    ];
    expect(historyLines(actions, TZ, t, true)).toEqual([
      "Rezervirano prek spleta · 25. 12. 2026 20:14",
      "Prestavljeno: Rok · 13:00 → 14:00 · 26. 12. 2026 09:00",
    ]);
    renderDetails({ ...barvanje, online: true, actions });
    expect(screen.getAllByTestId("desk-history-line")[0].textContent).toBe(
      "Rezervirano prek spleta · 25. 12. 2026 20:14"
    );
  });

  it("skips actions it has no line for", () => {
    expect(
      historyLines(
        [{ kind: "CONFIRMED", actorName: "Olga", at: iso("08:00"), details: null, byCustomer: false }],
        TZ,
        t
      )
    ).toEqual([]);
  });
});

describe("BookingDetailsSheet (U28)", () => {
  beforeEach(() => {
    resetDeskTrpc();
    toast.mockReset();
  });

  it("shows title, time, steps, customer and history", () => {
    renderDetails({
      ...barvanje,
      actions: [
        {
          kind: "CREATED",
          actorName: "Olga",
          at: "2026-11-15T10:00:00.000Z",
          details: null,
          byCustomer: false,
        },
      ],
    });
    expect(screen.getByRole("dialog", { name: "Barvanje" })).toBeInTheDocument();
    expect(screen.getByTestId("desk-details-time").textContent).toContain("09:00–10:40");
    expect(screen.getByRole("heading", { name: "Potek termina" })).toBeInTheDocument();
    expect(screen.getAllByTestId("desk-details-step").map((s) => s.textContent)).toEqual([
      "09:00–09:30 Barvanje",
      "09:30–10:10 Stranka čaka",
      "10:10–10:40 Barvanje",
    ]);
    expect(screen.getByText("Marija Novak")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "041 123 456" })).toHaveAttribute("href", "tel:+38641123456");
    expect(screen.getByRole("link", { name: "marija@example.com" })).toHaveAttribute(
      "href",
      "mailto:marija@example.com"
    );
    expect(screen.getAllByTestId("desk-history-line").map((l) => l.textContent)).toEqual([
      "Ustvarjeno: Olga · 15. 11. 2026 11:00",
    ]);
  });

  // Flowko U32b
  it("a name-only customer reads „Brez kontakta“ and what that means", () => {
    renderDetails({ ...barvanje, customer: { name: "Ana", phone: null, email: null } });
    expect(screen.getByText("Brez kontakta")).toBeInTheDocument();
    expect(screen.getByText("Stranka ne prejme niti sporočil niti opomnika.")).toBeInTheDocument();
  });

  it("a customer with only a phone is not „Brez kontakta“", () => {
    renderDetails({ ...barvanje, customer: { name: "Ana", phone: "+38641123456", email: null } });
    expect(screen.queryByText("Brez kontakta")).toBeNull();
  });

  // Flowko U36: the title and the time above already say everything a single line would.
  it.each<[string, Partial<DeskBooking>]>([
    [
      "one service without waiting time",
      {
        steps: [{ kind: "busy", start: iso("09:00"), end: iso("10:40"), serviceName: "Barvanje" }],
      },
    ],
    [
      "two working steps of one service",
      {
        steps: [
          { kind: "busy", start: iso("09:00"), end: iso("09:30"), serviceName: "Barvanje" },
          { kind: "busy", start: iso("09:30"), end: iso("10:40"), serviceName: "Barvanje" },
        ],
      },
    ],
    ["an untrusted step copy", { steps: null, serviceNames: ["Barvanje", "Fen"] }],
  ])("%s: no „Potek termina“", (_name, over) => {
    renderDetails({ ...barvanje, ...over });
    expect(
      screen.getByRole("dialog", { name: over.serviceNames?.join(", ") ?? "Barvanje" })
    ).toBeInTheDocument();
    expect(screen.getByTestId("desk-details-time").textContent).toContain("09:00–10:40");
    expect(screen.queryByRole("heading", { name: "Potek termina" })).toBeNull();
    expect(screen.queryAllByTestId("desk-details-step")).toEqual([]);
  });

  // Flowko U36
  it("two services without waiting time: one line each", () => {
    renderDetails({
      ...barvanje,
      serviceNames: ["Striženje", "Fen"],
      steps: [
        { kind: "busy", start: iso("09:00"), end: iso("10:00"), serviceName: "Striženje" },
        { kind: "busy", start: iso("10:00"), end: iso("10:40"), serviceName: "Fen" },
      ],
    });
    expect(screen.getAllByTestId("desk-details-step").map((s) => s.textContent)).toEqual([
      "09:00–10:00 Striženje",
      "10:00–10:40 Fen",
    ]);
  });

  // Flowko U37: the stored title has the names in it („Barvanje (Ana, Marija Novak)“); the heading does not.
  it("the heading is the services as on the calendar, also for a visit saved with an older title", () => {
    renderDetails({
      ...barvanje,
      title: "Barvanje + Fen med Ana in Marija Novak",
      serviceNames: ["Barvanje", "Fen"],
    });
    expect(screen.getByRole("dialog", { name: "Barvanje, Fen" })).toBeInTheDocument();
    expect(screen.queryByText(/ med /)).toBeNull();
  });

  it("without service names the heading is the stored title", () => {
    renderDetails({ ...barvanje, title: "Barvanje (Ana, Marija Novak)", serviceNames: [], steps: null });
    expect(screen.getByRole("dialog", { name: "Barvanje (Ana, Marija Novak)" })).toBeInTheDocument();
  });

  it("the line with the time ends with the worker, also for her own login and a locked worker", () => {
    renderDetails(barvanje);
    expect(screen.getByTestId("desk-details-time").textContent).toBe("16. 11. 2026 · 09:00–10:40 · Ana");
    cleanup();
    const base = contextValue().view;
    renderDetails(barvanje, {
      actor: actorState({ fixed: true, actor: { memberId: ANA, displayName: "Ana" } }),
      view: base && { ...base, me: { memberId: ANA, role: "WORKER" as const } },
    });
    expect(screen.getByTestId("desk-details-time").textContent).toBe("16. 11. 2026 · 09:00–10:40 · Ana");
    cleanup();
    renderDetails({ ...barvanje, memberId: DAN }); // a locked worker's visits still show
    expect(screen.getByTestId("desk-details-time").textContent).toBe("16. 11. 2026 · 09:00–10:40 · Dan");
  });

  // The heading no longer names the worker, so a screen reader hears that line when the sheet opens.
  it("a screen reader hears the services, then the time and the worker", () => {
    renderDetails(barvanje);
    expect(screen.getByRole("dialog", { name: "Barvanje" })).toHaveAccessibleDescription(
      "16. 11. 2026 · 09:00–10:40 · Ana"
    );
  });

  it("a worker without a column leaves the line without a name", () => {
    renderDetails({ ...barvanje, memberId: 99 });
    expect(screen.getByTestId("desk-details-time").textContent).toBe("16. 11. 2026 · 09:00–10:40");
  });

  it("buttons follow the flags", () => {
    renderDetails({ ...barvanje, ...all });
    for (const name of ["Prestavi", "Prestavi k drugemu delavcu", "Označi neprihod", "Odpovej termin"]) {
      expect(button(name)).not.toBeNull();
    }
  });

  it("a worker's own booking can be moved but not handed to another worker", () => {
    renderDetails({ ...barvanje, ...all, mayReenter: false, mayNoShow: false });
    expect(button("Prestavi")).not.toBeNull();
    expect(button("Prestavi k drugemu delavcu")).toBeNull();
    expect(button("Označi neprihod")).toBeNull();
  });

  it("a colleague's booking for a worker offers no action", () => {
    renderDetails({ ...barvanje, ...none });
    expect(screen.queryAllByRole("button", { name: /Prestavi|Odpovej|neprihod/i })).toEqual([]);
    expect(screen.queryByLabelText("Čas")).toBeNull();
  });

  // Flowko U28c (M1): one „Prestavi“ button; no date/time block until it is pressed.
  it("shows one „Prestavi“ and no date/time block by default", () => {
    renderDetails({ ...barvanje, ...all });
    expect(screen.getAllByRole("button", { name: "Prestavi" })).toHaveLength(1);
    expect(screen.queryByLabelText("Datum")).toBeNull();
    expect(screen.queryByLabelText("Čas")).toBeNull();
    expect(button("Potrdi prestavitev")).toBeNull();
    expect(button("Prestavi na izbrani čas")).toBeNull();
  });

  it("no mayMove: no „Prestavi“", () => {
    renderDetails({ ...barvanje, ...all, mayMove: false });
    expect(button("Prestavi")).toBeNull();
    expect(button("Prestavi k drugemu delavcu")).not.toBeNull();
  });

  // Flowko U28c (M2): „Prestavi“ opens the move panel inside the sheet; the details stay visible.
  it("„Prestavi“ opens the panel with the booking's date and that worker's free starts", () => {
    deskTrpc.freeStartsQuery.mockReturnValue({ data: freeAnswer, isFetching: false });
    const { ctx, onClose } = renderDetails({ ...barvanje, ...all });
    fireEvent.click(button("Prestavi") as HTMLElement);
    expect(ctx.moveMode.start).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    const panel = screen.getByTestId("desk-move-panel");
    expect(within(panel).getByRole("heading", { name: "Prestavi termin" })).toBeInTheDocument();
    expect(screen.getByTestId("desk-details-time")).toBeInTheDocument();
    expect((screen.getByLabelText("Datum") as HTMLInputElement).value).toBe("2026-11-16");
    expect((screen.getByLabelText("Čas") as HTMLInputElement).value).toBe("");
    expect(deskTrpc.freeStartsQuery).toHaveBeenLastCalledWith(
      { date: "2026-11-16", movingBookingId: 101 },
      expect.objectContaining({ enabled: true })
    );
    // Ana's starts, not Bor's.
    expect(screen.getAllByTestId("desk-free-start").map((c) => c.textContent)).toEqual(["10:40", "11:00"]);
    expect(button("Potrdi prestavitev")).toBeDisabled();
  });

  it("a chip fills Čas and „Potrdi prestavitev“ moves to that start", async () => {
    deskTrpc.freeStartsQuery.mockReturnValue({ data: freeAnswer, isFetching: false });
    const moveTo = vi.fn().mockResolvedValue({ kind: "done", data: {} });
    renderDetails({ ...barvanje, ...all }, { moveMode: moveModeState({ moveTo }) });
    fireEvent.click(button("Prestavi") as HTMLElement);
    fireEvent.click(screen.getAllByTestId("desk-free-start")[1]);
    expect((screen.getByLabelText("Čas") as HTMLInputElement).value).toBe("11:00");
    expect(button("Potrdi prestavitev")).not.toBeDisabled();
    fireEvent.click(button("Potrdi prestavitev") as HTMLElement);
    await waitFor(() =>
      expect(moveTo).toHaveBeenCalledWith(expect.objectContaining({ bookingId: 101 }), at("11:00"), {
        fieldCodes: ["in_past"],
      })
    );
  });

  it("another date refetches the free starts; the typed time on that date is the start; in_past under the field", async () => {
    const moveTo = vi
      .fn()
      .mockResolvedValue({ kind: "error", code: "in_past", message: "flowko_desk_error_in_past" });
    renderDetails({ ...barvanje, ...all }, { moveMode: moveModeState({ moveTo }) });
    fireEvent.click(button("Prestavi") as HTMLElement);
    fireEvent.change(screen.getByLabelText("Datum"), { target: { value: "2026-11-24" } });
    expect(deskTrpc.freeStartsQuery).toHaveBeenLastCalledWith(
      { date: "2026-11-24", movingBookingId: 101 },
      expect.objectContaining({ enabled: true })
    );
    fireEvent.change(screen.getByLabelText("Čas"), { target: { value: "12:00" } });
    fireEvent.click(button("Potrdi prestavitev") as HTMLElement);
    await waitFor(() =>
      expect(moveTo).toHaveBeenCalledWith(
        expect.objectContaining({ bookingId: 101 }),
        at("12:00", "2026-11-24"),
        { fieldCodes: ["in_past"] }
      )
    );
    expect(at("12:00", "2026-11-24")).toBe(Date.parse("2026-11-24T11:00:00.000Z"));
    expect(await screen.findByText("Termin je v preteklosti. Izberite poznejši čas.")).toBeInTheDocument();
  });

  // Flowko U32a: the move keeps the booking's own steps, so a deleted service does not hide the free starts.
  it("a booking with a deleted service still offers free starts", () => {
    deskTrpc.freeStartsQuery.mockReturnValue({ data: freeAnswer, isFetching: false });
    renderDetails({ ...barvanje, ...all, serviceIds: null });
    fireEvent.click(button("Prestavi") as HTMLElement);
    expect(screen.getAllByTestId("desk-free-start")).toHaveLength(2);
  });

  // Flowko U28c (review): opening the panel brings it into view and moves focus to it (the Datum field is next).
  it("opening the panel scrolls it into view and focuses its heading", () => {
    const scrollIntoView = vi.fn();
    const original = HTMLElement.prototype.scrollIntoView;
    HTMLElement.prototype.scrollIntoView = scrollIntoView;
    try {
      renderDetails({ ...barvanje, ...all });
      fireEvent.click(button("Prestavi") as HTMLElement);
      const panel = screen.getByTestId("desk-move-panel");
      expect(scrollIntoView).toHaveBeenCalledWith({ block: "nearest" });
      expect(document.activeElement).toBe(within(panel).getByRole("heading", { name: "Prestavi termin" }));
    } finally {
      HTMLElement.prototype.scrollIntoView = original;
    }
  });

  // Flowko U28c (review): Enter in Čas confirms; with no time nothing is sent.
  it("Enter in the panel confirms the move; without a time it sends nothing", async () => {
    const moveTo = vi.fn().mockResolvedValue({ kind: "done", data: {} });
    renderDetails({ ...barvanje, ...all }, { moveMode: moveModeState({ moveTo }) });
    fireEvent.click(button("Prestavi") as HTMLElement);
    const panel = screen.getByTestId("desk-move-panel");
    fireEvent.submit(panel);
    expect(moveTo).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Čas"), { target: { value: "14:15" } });
    fireEvent.submit(panel);
    await waitFor(() =>
      expect(moveTo).toHaveBeenCalledWith(expect.objectContaining({ bookingId: 101 }), at("14:15"), {
        fieldCodes: ["in_past"],
      })
    );
    expect(button("Potrdi prestavitev")).toHaveAttribute("type", "submit");
    expect(within(panel).getByRole("button", { name: "Prekliči" })).toHaveAttribute("type", "button");
    expect(button("ali izberite čas na koledarju")).toHaveAttribute("type", "button");
  });

  it("„Prekliči“ closes the panel, back to the details", () => {
    renderDetails({ ...barvanje, ...all });
    fireEvent.click(button("Prestavi") as HTMLElement);
    fireEvent.click(within(screen.getByTestId("desk-move-panel")).getByRole("button", { name: "Prekliči" }));
    expect(screen.queryByTestId("desk-move-panel")).toBeNull();
    expect(button("Prestavi")).not.toBeNull();
  });

  // Flowko U28c (M3): the calendar route stays: the link starts today's tap mode and closes the sheet.
  it("„ali izberite čas na koledarju“ starts move mode and closes the sheet", () => {
    const { ctx, onClose } = renderDetails({ ...barvanje, ...all });
    fireEvent.click(button("Prestavi") as HTMLElement);
    fireEvent.click(button("ali izberite čas na koledarju") as HTMLElement);
    expect(ctx.moveMode.start).toHaveBeenCalledWith(expect.objectContaining({ bookingId: 101 }));
    expect(onClose).toHaveBeenCalled();
  });

  it("a WORKER's own booking: the panel works", async () => {
    const moveTo = vi.fn().mockResolvedValue({ kind: "done", data: {} });
    renderDetails(
      { ...barvanje, ...all, mayReenter: false, mayNoShow: false },
      { moveMode: moveModeState({ moveTo }) }
    );
    fireEvent.click(button("Prestavi") as HTMLElement);
    fireEvent.change(screen.getByLabelText("Čas"), { target: { value: "15:30" } });
    fireEvent.click(button("Potrdi prestavitev") as HTMLElement);
    await waitFor(() =>
      expect(moveTo).toHaveBeenCalledWith(expect.objectContaining({ bookingId: 101 }), at("15:30"), {
        fieldCodes: ["in_past"],
      })
    );
  });

  it("„Prestavi k drugemu delavcu“ opens the booking sheet pre-filled from this booking", () => {
    const { ctx, onClose } = renderDetails({ ...barvanje, ...all });
    fireEvent.click(button("Prestavi k drugemu delavcu") as HTMLElement);
    expect(ctx.setReenterFrom).toHaveBeenCalledWith(expect.objectContaining({ bookingId: 101 }));
    expect(onClose).toHaveBeenCalled();
  });

  // Flowko U33
  it.each([
    ["a running or coming one", { ...all }],
    ["an ended one", { ...none, mayNoShow: true, mayCorrect: true }],
    ["a no-show", { ...none, mayNoShow: true, noShow: true }],
    [
      "a cancelled one",
      { ...none, status: "CANCELLED" as const, cancelled: { by: "customer" as const, at: null } },
    ],
  ])("„Naslednji termin“ is offered on %s and opens the form from it", (_name, over) => {
    const { ctx, onClose } = renderDetails({ ...barvanje, ...over });
    fireEvent.click(button("Naslednji termin") as HTMLElement);
    expect(ctx.setNextFrom).toHaveBeenCalledWith(expect.objectContaining({ bookingId: 101 }));
    expect(onClose).toHaveBeenCalled();
  });

  it("a worker's own login gets „Naslednji termin“ on her own bookings only", () => {
    const base = contextValue().view;
    const over = {
      actor: actorState({ fixed: true, actor: { memberId: ANA, displayName: "Ana" } }),
      view: base && { ...base, me: { memberId: ANA, role: "WORKER" as const } },
    };
    renderDetails({ ...barvanje, ...none }, over);
    expect(button("Naslednji termin")).not.toBeNull();
    cleanup();
    renderDetails({ ...barvanje, ...none, memberId: BOR }, over);
    expect(button("Naslednji termin")).toBeNull();
  });

  it("no-show marks and undoes with the actor", async () => {
    deskTrpc.noShow.mockResolvedValue({ status: "updated", noShow: true });
    renderDetails({ ...barvanje, ...all });
    fireEvent.click(button("Označi neprihod") as HTMLElement);
    await waitFor(() =>
      expect(deskTrpc.noShow).toHaveBeenCalledWith({ bookingId: 101, noShow: true, actorMemberId: OLGA })
    );
  });

  it("a marked no-show offers the undo", async () => {
    deskTrpc.noShow.mockResolvedValue({ status: "updated", noShow: false });
    renderDetails({ ...barvanje, ...all, noShow: true });
    expect(button("Označi neprihod")).toBeNull();
    // the badge keeps the noun key (flowko_desk_no_show_mark); the button has its own action key
    expect(screen.getByText("Neprihod")).toBeInTheDocument();
    fireEvent.click(button("Prekliči neprihod") as HTMLElement);
    await waitFor(() =>
      expect(deskTrpc.noShow).toHaveBeenCalledWith({ bookingId: 101, noShow: false, actorMemberId: OLGA })
    );
  });

  it("cancel asks for an optional reason and sends it with the actor", async () => {
    deskTrpc.cancel.mockResolvedValue({ status: "cancelled" });
    const { onClose } = renderDetails({ ...barvanje, ...all });
    fireEvent.click(button("Odpovej termin") as HTMLElement);
    const dialog = await screen.findByRole("dialog", { name: "Odpovej termin" });
    fireEvent.change(within(dialog).getByLabelText("Razlog (neobvezno)"), { target: { value: " Bolezen " } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Odpovej termin" }));
    await waitFor(() =>
      expect(deskTrpc.cancel).toHaveBeenCalledWith({ bookingId: 101, reason: "Bolezen", actorMemberId: OLGA })
    );
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(toast).toHaveBeenCalledWith("Termin je odpovedan.", "success");
  });

  it("cancel without a reason sends none", async () => {
    deskTrpc.cancel.mockResolvedValue({ status: "cancelled" });
    renderDetails({ ...barvanje, ...all });
    fireEvent.click(button("Odpovej termin") as HTMLElement);
    const dialog = await screen.findByRole("dialog", { name: "Odpovej termin" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Odpovej termin" }));
    await waitFor(() =>
      expect(deskTrpc.cancel).toHaveBeenCalledWith({ bookingId: 101, reason: null, actorMemberId: OLGA })
    );
  });
});

// Flowko U32d: „Popravi podatke“, a form in the sheet like the move panel.
describe("BookingDetailsSheet: correcting the customer (U32d)", () => {
  beforeEach(() => {
    resetDeskTrpc();
    toast.mockReset();
  });

  const open = (over: Partial<DeskBooking> = {}) => {
    const result = renderDetails({ ...barvanje, ...all, ...over });
    fireEvent.click(button("Popravi podatke") as HTMLElement);
    return { ...result, panel: screen.getByTestId("desk-correct-panel") };
  };
  const type = (label: string, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const MARIJA = { name: "Marija Novak", phone: "+38641123456", email: "marija@example.com" };

  /** The field the error is about: marked, tied to the text, and with the focus. */
  const expectWrong = (label: string, text: string) => {
    const field = screen.getByLabelText(label);
    expect(field).toHaveAttribute("aria-invalid", "true");
    expect(field).toHaveAccessibleDescription(expect.stringContaining(text));
    expect(field).toHaveFocus();
  };

  it("offered when the flag says so, also when nothing else may be done any more", () => {
    renderDetails({ ...barvanje, ...none, mayCorrect: true });
    expect(button("Popravi podatke")).not.toBeNull();
    expect(screen.queryByTestId("desk-correct-panel")).toBeNull();
  });

  it("not offered without the flag (a cancelled one, a colleague's)", () => {
    renderDetails({ ...barvanje, ...all, mayCorrect: false });
    expect(button("Popravi podatke")).toBeNull();
  });

  it("opens with today's values, the focus on its heading, and says that nobody is mailed", () => {
    const { panel } = open();
    expect(screen.getByLabelText("Ime in priimek")).toHaveValue(MARIJA.name);
    expect(screen.getByLabelText("Telefon")).toHaveValue(MARIJA.phone);
    expect(screen.getByLabelText("E-pošta")).toHaveValue(MARIJA.email);
    expect(document.activeElement).toBe(within(panel).getByRole("heading", { name: "Popravi podatke" }));
    expect(
      within(panel).getByText("Popravek velja samo za ta termin. Stranka o popravku ne prejme sporočila.")
    ).toBeInTheDocument();
  });

  it("saves the changed fields with the actor, closes the form and keeps the sheet open", async () => {
    deskTrpc.correct.mockResolvedValue({ status: "corrected" });
    const { onClose, panel } = open();
    type("Ime in priimek", " Marija Novakova ");
    type("E-pošta", "");
    fireEvent.submit(panel);
    await waitFor(() =>
      expect(deskTrpc.correct).toHaveBeenCalledWith({
        bookingId: 101,
        customer: { name: "Marija Novakova", email: null },
        actorMemberId: OLGA,
      })
    );
    await waitFor(() => expect(screen.queryByTestId("desk-correct-panel")).toBeNull());
    expect(toast).toHaveBeenCalledWith("Podatki stranke so popravljeni.", "success");
    expect(onClose).not.toHaveBeenCalled();
  });

  it("an empty name or both contacts cleared: the line says what is missing, nothing is sent", () => {
    const { panel } = open();
    type("Ime in priimek", " ");
    fireEvent.click(button("Shrani popravek") as HTMLElement);
    expect(within(panel).getByRole("alert")).toHaveTextContent("Vpišite ime stranke.");
    expectWrong("Ime in priimek", "Vpišite ime stranke.");
    type("Ime in priimek", "Marija");
    type("Telefon", "");
    type("E-pošta", "");
    fireEvent.click(button("Shrani popravek") as HTMLElement);
    expect(within(panel).getByRole("alert")).toHaveTextContent("Vpišite telefon ali e-pošto.");
    expectWrong("Telefon", "Vpišite telefon ali e-pošto.");
    expect(screen.getByLabelText("Ime in priimek")).not.toHaveAttribute("aria-invalid");
    expect(deskTrpc.correct).not.toHaveBeenCalled();
  });

  it("a name-only customer: the name alone can be saved", async () => {
    deskTrpc.correct.mockResolvedValue({ status: "corrected" });
    open({ customer: { name: "Jan", phone: null, email: null } });
    type("Ime in priimek", "Jan Kos");
    fireEvent.click(button("Shrani popravek") as HTMLElement);
    await waitFor(() =>
      expect(deskTrpc.correct).toHaveBeenCalledWith({
        bookingId: 101,
        customer: { name: "Jan Kos" },
        actorMemberId: OLGA,
      })
    );
  });

  it("the server's bad_customer stays at the form, without a toast; the typed values stay", async () => {
    deskTrpc.correct.mockRejectedValue(trpcError("bad_customer"));
    const { panel } = open();
    type("Telefon", "041 12");
    fireEvent.submit(panel);
    expect(await within(panel).findByRole("alert")).toHaveTextContent("Preverite podatke stranke");
    expect(screen.getByLabelText("Telefon")).toHaveValue("041 12");
    expectWrong("Telefon", "Preverite podatke stranke");
    expect(toast).not.toHaveBeenCalled();

    type("Telefon", MARIJA.phone);
    type("E-pošta", "marija@example");
    fireEvent.submit(panel);
    await waitFor(() => expectWrong("E-pošta", "Preverite podatke stranke"));
  });

  it("another error: the toast says it, the focus is back where it was and the typed values stay", async () => {
    deskTrpc.correct.mockRejectedValue(new Error("Failed to fetch"));
    const { panel } = open();
    type("Ime in priimek", "Marija N.");
    screen.getByLabelText("Ime in priimek").focus();
    fireEvent.submit(panel);
    await waitFor(() => expect(toast).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByLabelText("Ime in priimek")).toBeEnabled());
    expect(screen.getByLabelText("Ime in priimek")).toHaveFocus();
    expect(screen.getByLabelText("Ime in priimek")).toHaveValue("Marija N.");
    expect(within(panel).queryByRole("alert")).toBeNull();
  });

  it("while it saves, nothing can be typed or cancelled", async () => {
    let saved: (value: unknown) => void = () => undefined;
    deskTrpc.correct.mockImplementation(() => new Promise((resolve) => (saved = resolve)));
    const { panel } = open();
    type("Ime in priimek", "Marija N.");
    fireEvent.submit(panel);
    for (const label of ["Ime in priimek", "Telefon", "E-pošta"]) {
      expect(screen.getByLabelText(label)).toBeDisabled();
    }
    expect(within(panel).getByRole("button", { name: "Prekliči" })).toBeDisabled();
    saved({ status: "corrected" });
    await waitFor(() => expect(screen.queryByTestId("desk-correct-panel")).toBeNull());
  });

  it("a stored e-mail about to be replaced or removed: the earlier cancel link stops working", () => {
    const note = "Povezava za odpoved v že poslanih sporočilih ne bo več delovala.";
    open();
    expect(screen.queryByText(note)).toBeNull();
    type("E-pošta", "");
    expect(screen.getByText(note)).toBeInTheDocument();
    type("E-pošta", "Marija@Example.com ");
    expect(screen.queryByText(note)).toBeNull();
    type("E-pošta", "mija@example.com");
    expect(screen.getByText(note)).toBeInTheDocument();
    cleanup();
    open({ customer: { ...MARIJA, email: null } });
    type("E-pošta", "mija@example.com");
    expect(screen.queryByText(note)).toBeNull();
  });

  it("nothing changed, or typed back as it was: closes without a save", () => {
    const { panel } = open();
    type("Ime in priimek", "Marija N.");
    type("Ime in priimek", `${MARIJA.name} `);
    fireEvent.submit(panel);
    expect(screen.queryByTestId("desk-correct-panel")).toBeNull();
    expect(deskTrpc.correct).not.toHaveBeenCalled();
    expect(toast).not.toHaveBeenCalled();
  });

  it("twice in a row before the day is read again: the second one sends its own field only", async () => {
    deskTrpc.correct.mockResolvedValue({ status: "corrected" });
    const { panel } = open();
    type("E-pošta", "mija@example.com");
    fireEvent.submit(panel);
    await waitFor(() => expect(screen.queryByTestId("desk-correct-panel")).toBeNull());
    // The sheet still has the old e-mail.
    fireEvent.click(button("Popravi podatke") as HTMLElement);
    type("Ime in priimek", "Marija N.");
    fireEvent.submit(screen.getByTestId("desk-correct-panel"));
    await waitFor(() => expect(deskTrpc.correct).toHaveBeenCalledTimes(2));
    expect(deskTrpc.correct.mock.calls[1][0].customer).toEqual({ name: "Marija N." });
  });

  it("fields left alone follow the calendar: another desk's correction meanwhile is not overwritten", async () => {
    deskTrpc.correct.mockResolvedValue({ status: "corrected" });
    const sheet = (booking: DeskBooking) => (
      <DeskTestProvider value={contextValue()}>
        <BookingDetailsSheet booking={booking} onClose={vi.fn()} />
      </DeskTestProvider>
    );
    const { rerender } = render(sheet({ ...barvanje, ...all }));
    fireEvent.click(button("Popravi podatke") as HTMLElement);
    type("Ime in priimek", "Marija N.");
    rerender(sheet({ ...barvanje, ...all, customer: { ...MARIJA, phone: "+38631555666" } }));
    fireEvent.click(button("Shrani popravek") as HTMLElement);
    await waitFor(() =>
      expect(deskTrpc.correct).toHaveBeenCalledWith(
        expect.objectContaining({ customer: { name: "Marija N." } })
      )
    );
  });

  it("„Prekliči“ forgets what was typed; only one of the two panels is open", () => {
    const { panel } = open();
    type("Ime in priimek", "Nekdo");
    fireEvent.click(within(panel).getByRole("button", { name: "Prekliči" }));
    expect(screen.queryByTestId("desk-correct-panel")).toBeNull();
    expect(document.activeElement).toBe(button("Popravi podatke"));
    fireEvent.click(button("Popravi podatke") as HTMLElement);
    expect(screen.getByLabelText("Ime in priimek")).toHaveValue(MARIJA.name);

    fireEvent.click(button("Prestavi") as HTMLElement);
    expect(screen.queryByTestId("desk-correct-panel")).toBeNull();
    fireEvent.click(button("Popravi podatke") as HTMLElement);
    expect(screen.queryByTestId("desk-move-panel")).toBeNull();
  });
});

// Flowko U29e: E6, R12 — a cancelled booking's sheet; E10.1 — names once.
describe("historyLines: who cancelled (U29e E6, E10.1)", () => {
  const cancel = (byCustomer: boolean, actorName: string | null) => ({
    kind: "CANCELLED" as const,
    actorName,
    at: "2026-11-16T09:00:00.000Z",
    details: null,
    byCustomer,
  });

  it("a customer cancel reads „Odpovedala stranka · …“, a desk cancel names the member", () => {
    expect(historyLines([cancel(true, "Marija Novak")], TZ, t)).toEqual([
      "Odpovedala stranka · 16. 11. 2026 10:00",
    ]);
    expect(historyLines([cancel(false, "Ana")], TZ, t)).toEqual(["Odpovedano: Ana · 16. 11. 2026 10:00"]);
  });

  // Flowko U42: within one day only the hours, like the line of a move by staff.
  it("a move by the customer reads „Prestavila stranka · …“, from when to when and without a name", () => {
    const moved = (fromStart: string, toStart: string) =>
      historyLines(
        [
          {
            kind: "RESCHEDULED",
            actorName: "Katja Bizjak",
            at: "2027-01-14T10:41:00.000Z",
            details: { fromStart, toStart },
            byCustomer: true,
          },
        ],
        TZ,
        t
      );
    expect(moved("2027-01-22T12:00:00.000Z", "2027-01-26T09:00:00.000Z")).toEqual([
      "Prestavila stranka · 22. 1. 13:00 → 26. 1. 10:00 · 14. 1. 2027 11:41",
    ]);
    expect(moved("2027-01-22T12:00:00.000Z", "2027-01-22T14:30:00.000Z")).toEqual([
      "Prestavila stranka · 13:00 → 15:30 · 14. 1. 2027 11:41",
    ]);
  });

  it("byCustomer changes only the CANCELLED and the RESCHEDULED line (a public CREATED or a NO_SHOW keep theirs)", () => {
    expect(
      historyLines(
        [
          { kind: "CREATED", actorName: "Marija Novak", at: iso("08:00"), details: null, byCustomer: true },
          { kind: "NO_SHOW", actorName: null, at: iso("08:30"), details: { noShow: true }, byCustomer: true },
        ],
        TZ,
        t
      )
    ).toEqual([
      "Ustvarjeno: Marija Novak · 16. 11. 2026 08:00",
      "Neprihod označil(a): neznano · 16. 11. 2026 08:30",
    ]);
  });

  it("names with & and ' show once (the escaping t)", () => {
    expect(
      historyLines(
        [
          { kind: "CREATED", actorName: "O'Brien", at: iso("08:00"), details: null, byCustomer: false },
          cancel(false, "Ana & Maja"),
        ],
        TZ,
        t
      )
    ).toEqual(["Ustvarjeno: O'Brien · 16. 11. 2026 08:00", "Odpovedano: Ana & Maja · 16. 11. 2026 10:00"]);
  });
});

describe("BookingDetailsSheet for a cancelled booking (U29e E6, R12)", () => {
  beforeEach(() => {
    resetDeskTrpc();
    toast.mockReset();
  });

  const cancelledBarvanje = (over: Partial<DeskBooking> = {}): DeskBooking => ({
    ...barvanje,
    ...none,
    status: "CANCELLED",
    cancelled: { by: "customer", at: "2026-11-16T09:00:00.000Z" },
    cancelReason: "Zbolela & doma",
    actions: [
      {
        kind: "CREATED",
        actorName: "Olga",
        at: "2026-11-15T10:00:00.000Z",
        details: null,
        byCustomer: false,
      },
      {
        kind: "CANCELLED",
        actorName: "Marija Novak",
        at: "2026-11-16T09:00:00.000Z",
        details: null,
        byCustomer: true,
      },
    ],
    ...over,
  });

  it("a customer cancel: badge, the reason once, history, no actions", () => {
    renderDetails(cancelledBarvanje());
    const dialog = screen.getByRole("dialog", { name: "Barvanje" });
    expect(within(dialog).getByTestId("desk-details-cancelled").textContent).toBe("Odpovedala stranka");
    expect(within(dialog).getByTestId("desk-details-cancel-reason").textContent).toBe(
      "Razlog: Zbolela & doma"
    );
    expect(screen.getAllByTestId("desk-history-line").map((l) => l.textContent)).toEqual([
      "Ustvarjeno: Olga · 15. 11. 2026 11:00",
      "Odpovedala stranka · 16. 11. 2026 10:00",
    ]);
    expect(screen.queryAllByRole("button", { name: /Prestavi|Odpovej|neprihod/i })).toEqual([]);
  });

  // Flowko U41
  it("a customer's cancel after the deadline: the badge says „Pozna odpoved“, the history who and when", () => {
    renderDetails(
      cancelledBarvanje({ cancelled: { by: "customer", at: "2026-11-16T09:00:00.000Z", late: true } })
    );
    expect(screen.getByTestId("desk-details-cancelled").textContent).toBe("Pozna odpoved");
    expect(screen.getAllByTestId("desk-history-line").map((l) => l.textContent)).toContain(
      "Odpovedala stranka · 16. 11. 2026 10:00"
    );
  });

  it("a desk cancel without a reason: „Odpovedano“, no reason line", () => {
    renderDetails(
      cancelledBarvanje({
        cancelled: { by: "desk", at: "2026-11-16T09:00:00.000Z" },
        cancelReason: null,
        actions: [
          {
            kind: "CANCELLED",
            actorName: "Ana",
            at: "2026-11-16T09:00:00.000Z",
            details: null,
            byCustomer: false,
          },
        ],
      })
    );
    expect(screen.getByTestId("desk-details-cancelled").textContent).toBe("Odpovedano");
    expect(screen.queryByTestId("desk-details-cancel-reason")).toBeNull();
    expect(screen.getAllByTestId("desk-history-line").map((l) => l.textContent)).toEqual([
      "Odpovedano: Ana · 16. 11. 2026 10:00",
    ]);
  });

  it("a live booking has no cancelled badge and no reason line", () => {
    renderDetails({ ...barvanje, ...all });
    expect(screen.queryByTestId("desk-details-cancelled")).toBeNull();
    expect(screen.queryByTestId("desk-details-cancel-reason")).toBeNull();
  });

  it("a multi-line reason keeps its lines", () => {
    renderDetails(cancelledBarvanje({ cancelReason: "Zbolela.\nPokliče jutri." }));
    const line = screen.getByTestId("desk-details-cancel-reason");
    expect(line.textContent).toBe("Razlog: Zbolela.\nPokliče jutri.");
    expect(line.className).toContain("whitespace-pre-line");
  });
});
