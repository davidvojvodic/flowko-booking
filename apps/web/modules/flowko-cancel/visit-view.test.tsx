// Flowko U41: „Vaš termin“, the page behind the link in a customer's mail, whole screen with a supplied answer: which
// visit it is, one tap that cancels, the note after the owner's deadline, and an own answer for a visit that is
// cancelled already or has started. Opening it asks for nothing.
import type { VisitPage } from "@calcom/lib/flowkoBusiness/onlineCancel";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { daysWithTimes } from "../flowko-online/booking.fixture";
import { localeT } from "../flowko-settings/settings.fixture";
import VisitView from "./visit-view";

const mocks = vi.hoisted(() => ({ lang: "sl" as "sl" | "en", fetch: vi.fn(), refresh: vi.fn() }));
vi.mock("@calcom/lib/hooks/useLocale", () => ({
  useLocale: () => ({ t: localeT(mocks.lang), i18n: { language: mocks.lang } }),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mocks.refresh }) }));

const UID = "visit-uid";
const TOKEN = "c".repeat(64);
const VISIT: VisitPage = {
  salon: { name: "Salon Lina", address: "Lipova ulica 8, Celje", phone: "040 000 123" },
  bookAgain: "salon-lina",
  state: { is: "open" },
  date: "2027-01-15",
  time: "13:00",
  services: ["Striženje", "Barvanje & nega"],
  minutes: 45,
  worker: "Maja",
  priceCents: 2500,
  moveFrom: null,
};

const json = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body });
let answer: () => Promise<unknown>;
const cancels = () => mocks.fetch.mock.calls.filter(([url]) => url === "/api/cancel");

beforeEach(() => {
  mocks.lang = "sl";
  mocks.refresh.mockReset();
  mocks.fetch.mockReset();
  answer = async () => json({ success: true });
  mocks.fetch.mockImplementation((url: string) =>
    url === "/api/csrf" ? Promise.resolve(json({ csrfToken: TOKEN })) : answer()
  );
  vi.stubGlobal("fetch", mocks.fetch);
});

const show = (over: Partial<VisitPage> = {}) => render(<VisitView visit={{ ...VISIT, ...over }} uid={UID} />);
const button = () => screen.getByRole("button", { name: "Odpovej termin" });
const tap = async () => {
  await act(async () => {
    fireEvent.click(button());
  });
};
const plain = (element: Element | null) => element?.textContent?.replaceAll("\u00a0", " ");

describe("„Vaš termin“ (U41)", () => {
  it("shows the salon and the visit: day, time, services, length, price and person; nothing is asked or sent", () => {
    const { container } = show();
    expect(screen.getByRole("heading", { level: 1, name: "Salon Lina" })).toBeVisible();
    expect(screen.getByRole("heading", { level: 2, name: "Vaš termin" })).toBeVisible();
    expect(Array.from(container.querySelectorAll("dt, dd")).map(plain)).toEqual([
      "Čas",
      "petek, 15. januar, ob 13:00",
      "Storitve",
      "Striženje, Barvanje & nega 45 min · 25 €",
      "Izvajalec",
      "Maja",
    ]);
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByText(/manj kot/)).toBeNull();
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("a visit the salon made shows no price", () => {
    show({ priceCents: null, services: ["Striženje"] });
    expect(plain(screen.getByText("Striženje").closest("dd"))).toBe("Striženje 45 min");
  });

  it("to move the visit the customer calls; without a phone number the sentence is gone", () => {
    const { unmount } = show();
    const sentence = screen.getByText(/Če želite termin prestaviti/);
    expect(plain(sentence)).toBe("Če želite termin prestaviti, pokličite 040 000 123.");
    expect(within(sentence).getByRole("link", { name: "040 000 123" })).toHaveAttribute(
      "href",
      "tel:040000123"
    );
    unmount();
    show({ salon: { ...VISIT.salon, phone: null } });
    expect(screen.queryByText(/pokličite/)).toBeNull();
    expect(button()).toBeEnabled();
  });

  // Flowko U42: past the deadline a visit is moved by calling, which stands above the button that cancels.
  it.each([
    [2, "Do termina je manj kot 2 uri."],
    [12, "Do termina je manj kot 12 ur."],
    [24, "Do termina je manj kot 24 ur."],
    [48, "Do termina je manj kot 48 ur."],
  ])("less than %i hours before the visit: call to move it, then that it can be cancelled here", (hours, left) => {
    show({ state: { is: "late", hours } });
    const notice = screen.getByText(/manj kot/);
    expect(plain(notice)).toBe(`${left} Za prestavitev pokličite 040 000 123. Termin lahko odpoveste tukaj.`);
    expect(within(notice).getByRole("link", { name: "040 000 123" })).toHaveAttribute(
      "href",
      "tel:040000123"
    );
    expect(notice.compareDocumentPosition(button()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // One place says it, once.
    expect(screen.queryByText(/Če želite termin prestaviti/)).toBeNull();
    expect(button()).toBeEnabled();
  });

  it("past the deadline of a salon without a phone number it says only that the visit can still be cancelled", () => {
    show({ state: { is: "late", hours: 24 }, salon: { ...VISIT.salon, phone: null } });
    expect(screen.getByText("Do termina je manj kot 24 ur. Še vedno ga lahko odpoveste.")).toBeVisible();
    expect(screen.queryByText(/pokličite/)).toBeNull();
    expect(button()).toBeEnabled();
  });

  it("a visit that can be moved: „Prestavi termin“ first, „Odpovej termin“ second, and nobody has to call (U42)", () => {
    show({ moveFrom: "2027-01-15T12:00:00.000Z" });
    expect(screen.getAllByRole("button").map(plain)).toEqual(["Prestavi termin", "Odpovej termin"]);
    expect(screen.queryByText(/pokličite/)).toBeNull();
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("one tap cancels, without a question: the result, and the way to a new visit", async () => {
    show({ state: { is: "late", hours: 24 } });
    await tap();
    expect(cancels()).toHaveLength(1);
    const [, request] = cancels()[0];
    expect(request).toMatchObject({ method: "POST", headers: { "Content-Type": "application/json" } });
    expect(JSON.parse(request.body)).toEqual({ uid: UID, csrfToken: TOKEN });

    const heading = screen.getByRole("heading", { level: 2, name: "Termin je odpovedan" });
    expect(heading).toHaveFocus();
    expect(daysWithTimes()).toEqual(["petek, 15. januar, ob 13:00"]);
    expect(screen.getByText("Striženje, Barvanje & nega")).toBeVisible();
    expect(screen.getByRole("link", { name: "Rezerviraj nov termin" })).toHaveAttribute(
      "href",
      "/salon-lina"
    );
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByText(/manj kot|prestaviti/)).toBeNull();
  });

  it("while it is sent the button waits; a double tap sends one request", async () => {
    let finish: (value: unknown) => void = () => undefined;
    answer = () =>
      new Promise((resolve) => {
        finish = resolve;
      });
    show();
    await tap();
    expect(button()).toHaveAttribute("aria-disabled", "true");
    await tap();
    await act(async () => finish(json({ success: true })));
    expect(cancels()).toHaveLength(1);
    expect(screen.getByRole("heading", { name: "Termin je odpovedan" })).toBeVisible();
  });

  it.each([
    ["a server error", async () => json({ success: false }, 500)],
    ["too many requests", async () => json({ message: "Rate limit" }, 429)],
    [
      "no connection",
      async () => {
        throw new TypeError("Failed to fetch");
      },
    ],
  ])("after %s it says that the visit still stands and can be tried again", async (_name, fails) => {
    answer = fails;
    show();
    await tap();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Termina ni bilo mogoče odpovedati. Poskusite znova."
    );
    answer = async () => json({ success: true });
    await tap();
    expect(cancels()).toHaveLength(2);
    expect(screen.getByRole("heading", { name: "Termin je odpovedan" })).toBeVisible();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("a visit that was cancelled or has started in the meantime: the page reads it again and answers for it", async () => {
    answer = async () => json({ success: false, message: "booking_not_active" }, 400);
    const { rerender } = show();
    await tap();
    expect(mocks.refresh).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alert")).toBeNull();
    rerender(<VisitView visit={{ ...VISIT, state: { is: "started" } }} uid={UID} />);
    expect(screen.getByText("Tega termina ni več mogoče odpovedati.")).toBeVisible();
    rerender(<VisitView visit={{ ...VISIT, state: { is: "cancelled" } }} uid={UID} />);
    // The button that was tapped is gone: the result is read out.
    expect(screen.getByRole("heading", { level: 2, name: "Termin je odpovedan" })).toHaveFocus();
  });

  it("cancelled already: the result, the salon's number, and a new visit only while the page is on", () => {
    const { unmount } = show({ state: { is: "cancelled" } });
    expect(screen.getByRole("heading", { level: 2, name: "Termin je odpovedan" })).toBeVisible();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByRole("link", { name: "Rezerviraj nov termin" })).toBeVisible();
    unmount();
    show({ state: { is: "cancelled" }, bookAgain: null });
    expect(screen.getAllByRole("link")).toEqual([screen.getByRole("link", { name: "Pokliči 040 000 123" })]);
  });

  it("started already: which visit, and that it cannot be cancelled any more", () => {
    show({ state: { is: "started" } });
    expect(daysWithTimes()).toEqual(["petek, 15. januar, ob 13:00"]);
    expect(screen.getByText("Tega termina ni več mogoče odpovedati.")).toBeVisible();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("everything that can be tapped is at least 44 px high", () => {
    const movable = { moveFrom: "2027-01-15T12:00:00.000Z" };
    const states: Partial<VisitPage>[] = [
      { state: { is: "open" } },
      { state: { is: "open" }, ...movable },
      { state: { is: "late", hours: 24 } },
      { state: { is: "cancelled" } },
    ];
    for (const over of states) {
      const { container, unmount } = show(over);
      const targets = Array.from(container.querySelectorAll("a, button"));
      expect(targets.length).toBeGreaterThan(0);
      for (const target of targets) expect(target.className).toMatch(/\bmin-h-(11|12)(\s|$)/);
      unmount();
    }
  });

  it("speaks English", () => {
    mocks.lang = "en";
    show({ state: { is: "late", hours: 2 } });
    expect(screen.getByRole("heading", { level: 2, name: "Your appointment" })).toBeVisible();
    expect(daysWithTimes()).toEqual(["Friday 15 January at 13:00"]);
    expect(plain(screen.getByText(/less than/))).toBe(
      "Your appointment is less than 2 hours away. To move it, call 040 000 123. You can cancel it here."
    );
    expect(screen.getByRole("button", { name: "Cancel appointment" })).toBeVisible();
  });
});
