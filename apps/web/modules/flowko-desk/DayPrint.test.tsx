// Flowko U32a: the printed day's sheet: what is on the paper, what is not, and that it sits directly under <body>.
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DayPrint } from "./DayPrint";
import { ANA, barvanje, booking, deskView, iso, localeT } from "./desk.fixture";

const language = vi.hoisted(() => ({ value: "sl" as "sl" | "en" }));
vi.mock("@calcom/lib/hooks/useLocale", () => ({
  useLocale: () => ({ t: localeT(language.value), i18n: { language: language.value } }),
}));

const lists = () => screen.getAllByTestId("desk-print-worker");
const text = (el: HTMLElement) => el.textContent ?? "";

afterEach(() => {
  cleanup();
  language.value = "sl";
});

describe("DayPrint (Flowko U32a)", () => {
  it("is a direct child of <body>, with the date in words and the time of the state", () => {
    const { container } = render(<DayPrint view={deskView()} />);
    expect(container).toBeEmptyDOMElement();
    const sheet = screen.getByTestId("desk-print");
    expect(sheet.parentElement).toBe(document.body);
    expect(within(sheet).getByRole("heading", { name: "ponedeljek, 16. november 2026", hidden: true })).toBeInTheDocument();
    expect(text(sheet)).toContain("Stanje ob 08:07.");
    expect(text(sheet)).toContain("List vsebuje osebne podatke strank.");
  });

  it("one list per worker in column order, the name and the headings in the repeating header", () => {
    render(<DayPrint view={deskView()} />);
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
    render(<DayPrint view={deskView()} />);
    const [olga, ana, bor] = lists();
    const rows = (l: HTMLElement) =>
      within(l)
        .getAllByTestId("desk-print-row")
        .map((r) => Array.from(r.querySelectorAll("td"), (c) => c.textContent));
    expect(rows(olga)).toEqual([["12:00–13:00", "Zasedeno"]]);
    expect(rows(ana)).toEqual([
      ["09:00–10:40", "Marija Novak", "041 123 456", "Barvanječakanje 09:30–10:10", ""],
      ["14:00–15:00", "Odsotnost"],
    ]);
    expect(text(bor)).toContain("Google koledar ni dosegljiv");
    expect(ana.querySelectorAll("tr.empty")).toHaveLength(3);
  });

  it("never prints an e-mail address or a cancelled booking", () => {
    render(
      <DayPrint
        view={deskView({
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

  it("shows „&“ in names once and marks a no-show", () => {
    const view = deskView({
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
    render(<DayPrint view={view} />);
    expect(text(lists()[4])).toContain("Dan & Co (zaklenjeno)");
    expect(text(lists()[4])).toContain("Kos & KosNeprihod");
  });

  it("a worker who is not in is one line; one with a shift and no appointments keeps the empty rows", () => {
    const view = deskView({ bookings: [] });
    view.days[0].columns[0].shifts = [];
    view.days[0].columns[0].otherBusy = [];
    render(<DayPrint view={view} />);
    expect(lists()[0].tagName).toBe("P");
    expect(text(lists()[0])).toBe("OlgaNi v izmeni");
    expect(text(lists()[3])).toContain("Izmena: 08:00–12:00 · Ni terminov");
    expect(lists()[3].querySelectorAll("tr.empty")).toHaveLength(3);
  });

  it("names the holiday, and speaks English with an English profile", () => {
    language.value = "en";
    render(
      <DayPrint
        view={deskView({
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
