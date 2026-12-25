// Flowko U28: one booking block. A colouring is drawn from its steps; the processing gap is see-through to taps.
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { DeskBooking } from "@calcom/features/flowkoBusiness/desk";
import type { BookingTone } from "@calcom/lib/flowkoBusiness/desk";

import { BookingBlock } from "./BookingBlock";
import { ANA, TZ, at, barvanje, booking, iso, localeT } from "./desk.fixture";

vi.mock("@calcom/lib/hooks/useLocale", () => ({ useLocale: () => ({ t: localeT("sl") }) }));

const range = { from: at("08:00"), to: at("19:00") };

function renderBlock(
  b = barvanje,
  onOpenDetails = vi.fn(),
  opts: { passThrough?: boolean; onParent?: () => void; tone?: BookingTone } = {}
) {
  render(
    <div style={{ position: "relative" }} onClick={opts.onParent}>
      <BookingBlock
        booking={b}
        range={range}
        pxPerMinute={2}
        timeZone={TZ}
        lane={0}
        lanes={1}
        zIndex={10}
        onOpenDetails={onOpenDetails}
        passThrough={opts.passThrough}
        tone={opts.tone}
      />
    </div>
  );
  return onOpenDetails;
}

describe("BookingBlock (U28)", () => {
  it("draws a colouring as three segments; the processing one lets taps through", () => {
    renderBlock();
    const block = screen.getByTestId("desk-booking-101");
    const segments = Array.from(block.querySelectorAll<HTMLElement>("[data-kind]"));
    expect(segments.map((s) => s.dataset.kind)).toEqual(["busy", "processing", "busy"]);
    expect(segments[1].style.pointerEvents).toBe("none");
    expect(segments[1].dataset.pattern).toBe("hatched");
    expect(block.style.pointerEvents).toBe("none");
    expect(segments[0].style.pointerEvents).not.toBe("none");
    // 09:00 is 120 px under 08:00 at 2 px a minute; the block is 100 min tall; the gap starts 60 px into it.
    expect(block.style.top).toBe("120px");
    expect(block.style.height).toBe("200px");
    expect(segments[1].style.top).toBe("60px");
    expect(segments[1].style.height).toBe("80px");
  });

  it("opens the details from a busy segment", () => {
    const onOpen = renderBlock();
    const segments = screen
      .getByTestId("desk-booking-101")
      .querySelectorAll<HTMLElement>('[data-kind="busy"]');
    fireEvent.click(segments[1]);
    expect(onOpen).toHaveBeenCalledWith(101);
  });

  it("a busy tap opens the details and stays inside the block (the column never sees it)", () => {
    const onParent = vi.fn();
    const onOpen = renderBlock(barvanje, vi.fn(), { onParent });
    const busy = screen.getByTestId("desk-booking-101").querySelector<HTMLElement>('[data-kind="busy"]');
    fireEvent.click(busy as HTMLElement);
    expect(onOpen).toHaveBeenCalledWith(101);
    expect(onParent).not.toHaveBeenCalled();
  });

  it("passThrough (move mode, R12): busy segments take no pointer events and hand the tap to the column", () => {
    const onParent = vi.fn();
    const onOpen = renderBlock(barvanje, vi.fn(), { passThrough: true, onParent });
    const busy = Array.from(
      screen.getByTestId("desk-booking-101").querySelectorAll<HTMLElement>('[data-kind="busy"]')
    );
    expect(busy.map((b) => b.style.pointerEvents)).toEqual(["none", "none"]);
    fireEvent.click(busy[0]);
    expect(onOpen).not.toHaveBeenCalled();
    expect(onParent).toHaveBeenCalledTimes(1);
  });

  it("shows time, customer and services, 24-hour", () => {
    renderBlock();
    const block = screen.getByTestId("desk-booking-101");
    expect(block.textContent).toContain("09:00–10:40");
    expect(block.textContent).toContain("Marija Novak");
    expect(block.textContent).toContain("Barvanje");
  });

  it("draws an untrusted step copy as one solid busy segment", () => {
    renderBlock(booking({ bookingId: 7, memberId: 2, steps: null }));
    const segments = screen.getByTestId("desk-booking-7").querySelectorAll<HTMLElement>("[data-kind]");
    expect(Array.from(segments).map((s) => s.dataset.kind)).toEqual(["busy"]);
  });

  it("takes its lane: left offset and width", () => {
    render(
      <BookingBlock
        booking={barvanje}
        range={range}
        pxPerMinute={2}
        timeZone={TZ}
        lane={1}
        lanes={2}
        zIndex={10}
        onOpenDetails={vi.fn()}
      />
    );
    const block = screen.getByTestId("desk-booking-101");
    expect(block.style.left).toBe("50%");
    expect(block.style.width).toBe("50%");
  });
});

// Flowko U29e: E6, R11 — a cancelled booking: one faded block over [start, end], struck through, labelled.
describe("BookingBlock cancelled (U29e E6)", () => {
  const byCustomer = booking({
    ...barvanje,
    status: "CANCELLED",
    mayCancel: false,
    mayMove: false,
    mayReenter: false,
    cancelled: { by: "customer", at: "2026-11-15T18:00:00.000Z" },
    cancelReason: "Zbolela",
  });
  const byDesk = booking({
    bookingId: 130,
    memberId: 2,
    status: "CANCELLED",
    cancelled: { by: "desk", at: "2026-11-15T18:00:00.000Z" },
  });

  it("is one block over its whole time, steps ignored, faded and not dashed", () => {
    renderBlock(byCustomer);
    const block = screen.getByTestId("desk-booking-101");
    const parts = Array.from(block.querySelectorAll<HTMLElement>("[data-kind]"));
    expect(parts.map((p) => p.dataset.kind)).toEqual(["cancelled"]);
    expect(block.dataset.cancelled).toBe("customer");
    expect(block.style.top).toBe("120px");
    expect(block.style.height).toBe("200px");
    expect(parts[0].style.top).toBe("0px");
    expect(parts[0].style.height).toBe("200px");
    expect(parts[0].className).toContain("opacity-60");
    expect(parts[0].className).not.toContain("border-dashed");
  });

  it("says „Odpovedala stranka“ first, strikes the booking text through, and names it in the aria-label", () => {
    renderBlock(byCustomer);
    const button = screen.getByRole("button", { name: /^Odpovedala stranka · 09:00–10:40 · Marija Novak/ });
    const label = button.querySelector<HTMLElement>('[data-testid="desk-cancelled-label"]');
    expect(label?.textContent).toBe("Odpovedala stranka");
    expect(button.firstElementChild).toBe(label);
    const struck = button.querySelector<HTMLElement>('[data-testid="desk-cancelled-text"]');
    expect(struck?.className).toContain("line-through");
    expect(struck?.textContent).toContain("09:00–10:40");
    expect(struck?.textContent).toContain("Marija Novak");
    expect(struck?.textContent).toContain("Barvanje");
  });

  // Flowko U29e final review UI-1: a cancelled block is at most half a column; on the 820 tablet
  // with four columns a truncated label read „Odpoved…“ for both kinds. The label wraps instead.
  it("the label wraps instead of being cut off", () => {
    renderBlock(byCustomer);
    const label = screen.getByTestId("desk-cancelled-label");
    expect(label.className).toContain("break-words");
    expect(label.className).not.toContain("truncate");
  });

  it("a desk cancel says „Odpovedano“", () => {
    renderBlock(byDesk);
    expect(screen.getByTestId("desk-cancelled-label").textContent).toBe("Odpovedano");
    expect(screen.getByRole("button", { name: /^Odpovedano · 11:00–11:30/ })).toBeInTheDocument();
  });

  // Flowko U41
  it("a customer's cancel after the deadline says „Pozna odpoved“", () => {
    renderBlock({ ...byCustomer, cancelled: { by: "customer", at: "2026-11-15T18:00:00.000Z", late: true } });
    expect(screen.getByTestId("desk-cancelled-label").textContent).toBe("Pozna odpoved");
    expect(
      screen.getByRole("button", { name: /^Pozna odpoved · 09:00–10:40 · Marija Novak/ })
    ).toBeInTheDocument();
    expect(screen.getByTestId("desk-booking-101").dataset.cancelled).toBe("customer");
  });

  it("a tap opens the details and stays inside the block", () => {
    const onParent = vi.fn();
    const onOpen = renderBlock(byCustomer, vi.fn(), { onParent });
    fireEvent.click(screen.getByRole("button", { name: /^Odpovedala stranka/ }));
    expect(onOpen).toHaveBeenCalledWith(101);
    expect(onParent).not.toHaveBeenCalled();
  });

  it("in move mode it lets the tap through to the column", () => {
    const onParent = vi.fn();
    const onOpen = renderBlock(byCustomer, vi.fn(), { passThrough: true, onParent });
    const button = screen.getByRole("button", { name: /^Odpovedala stranka/ });
    expect(button.style.pointerEvents).toBe("none");
    fireEvent.click(button);
    expect(onOpen).not.toHaveBeenCalled();
    expect(onParent).toHaveBeenCalledTimes(1);
  });

  it("a live PENDING booking stays dashed (tentative), not cancelled", () => {
    renderBlock(booking({ bookingId: 131, memberId: 2, status: "PENDING" }));
    const block = screen.getByTestId("desk-booking-131");
    expect(block.dataset.cancelled).toBeUndefined();
    expect(block.querySelector<HTMLElement>('[data-kind="busy"]')?.className).toContain("border-dashed");
    expect(screen.queryByTestId("desk-cancelled-label")).toBeNull();
  });

  it("names a customer „O'Brien & Co“ once", () => {
    renderBlock({ ...byDesk, customer: { name: "O'Brien & Co", phone: null, email: null } });
    expect(screen.getByRole("button", { name: /O'Brien & Co/ })).toBeInTheDocument();
  });
});

// Flowko U29f: F2, R9-R11 — two tones of Flowko purple; every busy step of one booking takes its tone.
// Class checks work on whole tokens, so `border` is told apart from `border-2`.
describe("BookingBlock tones (U29f F2)", () => {
  const tokens = (el: Element | null) => (el?.className ?? "").split(/\s+/).filter(Boolean);
  const busyOf = (id: number) =>
    Array.from(screen.getByTestId(`desk-booking-${id}`).querySelectorAll<HTMLElement>('[data-kind="busy"]'));

  it("tone a: today's purple with white text and a brand edge, on the wrapper data-tone a", () => {
    renderBlock(booking({ bookingId: 7, memberId: 2 }), vi.fn(), { tone: "a" });
    expect(screen.getByTestId("desk-booking-7").dataset.tone).toBe("a");
    const t = tokens(busyOf(7)[0]);
    expect(t).toEqual(
      expect.arrayContaining(["bg-brand-default", "text-brand", "border", "border-brand-default"])
    );
    expect(t).not.toContain("bg-brand-subtle");
    expect(t).not.toContain("text-emphasis");
    expect(t).not.toContain("border-2");
  });

  it("no tone given on a live booking: tone a", () => {
    renderBlock(booking({ bookingId: 7, memberId: 2 }));
    expect(screen.getByTestId("desk-booking-7").dataset.tone).toBe("a");
    expect(tokens(busyOf(7)[0])).toEqual(
      expect.arrayContaining(["bg-brand-default", "text-brand", "border"])
    );
  });

  it("tone b: pale lilac, dark text, thin brand edge, never the brand fill", () => {
    renderBlock(booking({ bookingId: 7, memberId: 2 }), vi.fn(), { tone: "b" });
    expect(screen.getByTestId("desk-booking-7").dataset.tone).toBe("b");
    const t = tokens(busyOf(7)[0]);
    expect(t).toEqual(
      expect.arrayContaining(["bg-brand-subtle", "text-emphasis", "border", "border-brand-default"])
    );
    expect(t).not.toContain("bg-brand-default");
    expect(t).not.toContain("text-brand");
    expect(t).not.toContain("opacity-80");
  });

  it("a stepped booking: both busy steps take the tone; the processing step stays hatched, dashed", () => {
    renderBlock(barvanje, vi.fn(), { tone: "b" });
    const busy = busyOf(101);
    expect(busy).toHaveLength(2);
    for (const step of busy) {
      expect(tokens(step)).toEqual(
        expect.arrayContaining(["bg-brand-subtle", "text-emphasis", "border", "border-brand-default"])
      );
      expect(tokens(step)).not.toContain("bg-brand-default");
    }
    const processing = screen.getByTestId("desk-booking-101").querySelector('[data-kind="processing"]');
    expect(tokens(processing)).toEqual([
      "border-brand-default",
      "absolute",
      "inset-x-0",
      "border-x-2",
      "border-dashed",
    ]);
    expect((processing as HTMLElement).dataset.pattern).toBe("hatched");
    // the later step stays without text (R12)
    expect(busy[1].textContent).toBe("");
  });

  it("a tentative tone-b booking: the dashed 2 px edge replaces the thin one", () => {
    renderBlock(booking({ bookingId: 131, memberId: 2, status: "PENDING" }), vi.fn(), { tone: "b" });
    const t = tokens(busyOf(131)[0]);
    expect(t).toEqual(
      expect.arrayContaining([
        "bg-brand-subtle",
        "text-emphasis",
        "border-2",
        "border-dashed",
        "border-brand-default",
      ])
    );
    expect(t).not.toContain("border");
    expect(t).toContain("opacity-80");
  });

  it("the services line is at 90 % on both tones", () => {
    for (const tone of ["a", "b"] as const) {
      renderBlock(barvanje, vi.fn(), { tone });
      const services = Array.from(busyOf(101)[0].querySelectorAll("span")).find(
        (s) => s.textContent === "Barvanje"
      );
      expect(tokens(services as Element)).toContain("opacity-90");
      expect(tokens(services as Element)).not.toContain("opacity-80");
      cleanup();
    }
  });

  it("a cancelled booking has no tone: no data-tone, no brand classes, its U29e look unchanged", () => {
    renderBlock(
      booking({
        ...barvanje,
        status: "CANCELLED",
        cancelled: { by: "customer", at: "2026-11-15T18:00:00.000Z" },
      })
    );
    const block = screen.getByTestId("desk-booking-101");
    expect(block.dataset.tone).toBeUndefined();
    const button = block.querySelector('[data-kind="cancelled"]');
    const t = tokens(button);
    expect(t).toEqual(
      expect.arrayContaining(["bg-muted", "text-default", "border-subtle", "border", "opacity-60"])
    );
    for (const brand of [
      "bg-brand-default",
      "bg-brand-subtle",
      "text-brand",
      "text-emphasis",
      "border-brand-default",
    ]) {
      expect(t).not.toContain(brand);
    }
  });
});

// Flowko U41: what a customer booked on the page is marked; the word needs a fourth line.
describe("BookingBlock: booked online (U41)", () => {
  const visit = (end: string, over: Partial<DeskBooking> = {}) =>
    booking({ bookingId: 501, memberId: ANA, start: iso("11:00"), end: iso(end), online: true, ...over });
  const block = () => screen.getByTestId("desk-booking-501");
  const globe = () => block().querySelector('use[href="#globe"]');

  it("a globe and „Spletno“ stand under the services", () => {
    renderBlock(visit("11:45"));
    expect(globe()).not.toBeNull();
    expect(within(block()).getByText("Spletno")).toBeInTheDocument();
    expect(block().textContent).toBe("11:00–11:45StrankaMoško striženjeSpletno");
  });

  it.each(["11:10", "11:30"])("a short visit (until %s) has only the globe, beside the time", (end) => {
    renderBlock(visit(end));
    expect(block().textContent).not.toContain("Spletno");
    expect(globe()?.closest("span")?.textContent).toBe(`11:00–${end}`);
  });

  it.each(["11:30", "11:45"])("a screen reader hears the word on every visit (until %s)", (end) => {
    renderBlock(visit(end));
    expect(screen.getByRole("button")).toHaveAccessibleName(
      `11:00–${end} · Stranka · Moško striženje · Spletno`
    );
  });

  it("with waiting time the mark stands once, on the part with the name", () => {
    renderBlock({ ...barvanje, online: true });
    expect(screen.getByTestId("desk-booking-101").querySelectorAll('use[href="#globe"]')).toHaveLength(1);
    for (const part of screen.getAllByRole("button")) {
      expect(part).toHaveAccessibleName("09:00–10:40 · Marija Novak · Barvanje · Spletno");
    }
  });

  it("a visit made by staff has no mark", () => {
    renderBlock(visit("11:45", { online: false }));
    expect(globe()).toBeNull();
    expect(screen.getByRole("button")).toHaveAccessibleName("11:00–11:45 · Stranka · Moško striženje");
  });
});
