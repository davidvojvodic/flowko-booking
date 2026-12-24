// Flowko U32a: the printed day's sheet: what is on the paper, what is not, and that it sits directly under <body>.
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DayPrint } from "./DayPrint";
import { ANA, barvanje, booking, deskView, iso, localeT } from "./desk.fixture";

const language = vi.hoisted(() => ({ value: "sl" as "sl" | "en" }));
vi.mock("@calcom/lib/hooks/useLocale", () => ({
  useLocale: () => ({ t: localeT(language.value), i18n: { language: language.value } }),
}));

// The server names the slot (08:00), the device the minute in it.
const READ_AT = new Date("2026-11-16T07:12:00Z").getTime();
const gridView: typeof deskView = (...args) => ({ ...deskView(...args), now: "2026-11-16T07:00:00.000Z" });
const lists = () => screen.getAllByTestId("desk-print-worker");
const text = (el: HTMLElement) => el.textContent ?? "";

afterEach(() => {
  cleanup();
  language.value = "sl";
});

describe("DayPrint (Flowko U32a)", () => {
  it("is a direct child of <body>, with the date in words and the time of the state", () => {
    const { container } = render(<DayPrint view={gridView()} receivedAt={READ_AT} />);
    expect(container).toBeEmptyDOMElement();
    const sheet = screen.getByTestId("desk-print");
    expect(sheet.parentElement).toBe(document.body);
    expect(
      within(sheet).getByRole("heading", { name: "ponedeljek, 16. november 2026", hidden: true })
    ).toBeInTheDocument();
    expect(text(sheet)).toContain("Stanje 16. 11. 2026 ob 08:12.");
    expect(text(sheet)).toContain("List vsebuje osebne podatke strank.");
  });

  it("tomorrow's list printed today names today in the stamp", () => {
    render(<DayPrint view={gridView({}, "2026-11-17")} receivedAt={READ_AT} />);
    expect(screen.getByRole("heading", { hidden: true }).textContent).toBe("torek, 17. november 2026");
    expect(text(screen.getByTestId("desk-print"))).toContain("Stanje 16. 11. 2026 ob 08:12.");
  });

  it("one list per worker in column order, the name and the headings in the repeating header", () => {
    render(<DayPrint view={gridView()} receivedAt={READ_AT} />);
    expect(lists().map((l) => l.querySelector("b")?.textContent)).toEqual([
      "Olga",
      "Ana",
      "Bor",
      "Cene",
      "Dan (zaklenjeno)",
    ]);
    const head = lists()[1].querySelector("thead") as HTMLElement;
    expect(text(head)).toContain("Ana");
    expect(text(head)).toContain("ponedeljek, 16. november 2026");
    expect(text(head)).toContain("Izmena: 08:00–16:00");
    expect(Array.from(head.querySelectorAll("tr:last-child th"), (th) => th.textContent)).toEqual([
      "Čas",
      "Stranka",
      "Telefon",
      "Storitve",
      "Opombe",
    ]);
  });

  it("a colouring names its waiting time; busy time and absences carry no name; hand-written rows follow", () => {
    render(<DayPrint view={gridView()} receivedAt={READ_AT} />);
    const [olga, ana, bor] = lists();
    const rows = (l: HTMLElement) =>
      within(l)
        .getAllByTestId("desk-print-row")
        .map((r) => Array.from(r.querySelectorAll("td"), (c) => c.textContent));
    expect(rows(olga)).toEqual([["12:00–13:00", "Zasedeno"]]);
    expect(rows(ana)).toEqual([
      ["09:00–10:40", "Marija Novak", "041 123 456", "Barvanjestranka čaka 09:30–10:10", ""],
      ["14:00–15:00", "Odsotnost"],
    ]);
    expect(text(bor)).toContain("Google koledar ni dosegljiv");
    expect(ana.querySelectorAll("tr.empty")).toHaveLength(3);
    // Flowko U36: the time never breaks in the middle, it moves to the next line as a whole.
    expect(within(ana).getByText("09:30–10:10")).toHaveClass("time");
    expect(text(screen.getByTestId("desk-print").querySelector("style") as HTMLElement)).toMatch(
      /\.time \{[^}]*white-space: nowrap/
    );
  });

  it("never prints an e-mail address or a cancelled booking", () => {
    render(
      <DayPrint
        receivedAt={READ_AT}
        view={gridView({
          bookings: [
            barvanje,
            booking({
              bookingId: 9,
              memberId: ANA,
              customer: { name: "Odpovedana Stranka", phone: null, email: "x@example.com" },
              cancelled: { by: "customer", at: null },
            }),
          ],
        })}
      />
    );
    expect(text(screen.getByTestId("desk-print"))).not.toContain("@example.com");
    expect(text(screen.getByTestId("desk-print"))).not.toContain("Odpovedana Stranka");
  });

  // Flowko U32d
  it("a customer with neither phone nor e-mail reads „Brez kontakta“; with an e-mail only the cell stays empty", () => {
    const row = (bookingId: number, at: string, name: string, phone: string | null, email: string | null) =>
      booking({
        bookingId,
        memberId: ANA,
        start: iso(`${at}:00`),
        end: iso(`${at}:30`),
        customer: { name, phone, email },
      });
    const view = gridView({
      bookings: [
        row(1, "09", "Jan", null, null),
        row(2, "10", "Eva", null, "eva@example.com"),
        row(3, "11", "Ana", "+38641123456", null),
      ],
    });
    render(<DayPrint view={view} receivedAt={READ_AT} />);
    const cells = within(lists()[1])
      .getAllByTestId("desk-print-row")
      .map((r) => Array.from(r.querySelectorAll("td"), (c) => c.textContent).slice(1, 3));
    expect(cells.slice(0, 3)).toEqual([
      ["Jan", "Brez kontakta"],
      ["Eva", ""],
      ["Ana", "041 123 456"],
    ]);
  });

  it("shows „&“ in names once and marks a no-show", () => {
    const view = gridView({
      bookings: [
        booking({
          bookingId: 9,
          memberId: 6,
          noShow: true,
          customer: { name: "Kos & Kos", phone: null, email: null },
        }),
      ],
    });
    view.days[0].columns[4].displayName = "Dan & Co";
    render(<DayPrint view={view} receivedAt={READ_AT} />);
    expect(text(lists()[4])).toContain("Dan & Co (zaklenjeno)");
    expect(text(lists()[4])).toContain("Kos & KosNeprihod");
  });

  it("a worker who is not in is one line; one with a shift and no appointments keeps the empty rows", () => {
    const view = gridView({ bookings: [] });
    view.days[0].columns[0].shifts = [];
    view.days[0].columns[0].otherBusy = [];
    render(<DayPrint view={view} receivedAt={READ_AT} />);
    expect(lists()[0].tagName).toBe("P");
    expect(text(lists()[0])).toBe("OlgaNi v izmeni");
    expect(text(lists()[3])).toContain("Izmena: 08:00–12:00 · Ni terminov");
    expect(lists()[3].querySelectorAll("tr.empty")).toHaveLength(3);
  });

  it("names the holiday, and speaks English with an English profile", () => {
    language.value = "en";
    render(
      <DayPrint
        receivedAt={READ_AT}
        view={gridView({
          holiday: { name: "dan reformacije", open: true },
          bookings: [booking({ bookingId: 9, memberId: ANA, start: iso("09:00"), end: iso("09:30") })],
        })}
      />
    );
    const sheet = text(screen.getByTestId("desk-print"));
    expect(sheet).toContain("Dan reformacije – open");
    expect(sheet).toContain("Monday");
    expect(sheet).toContain("Shift: 08:00–16:00");
  });
});
