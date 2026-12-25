// Flowko U41: the owner's „Spletne rezervacije“, whole screen with supplied answers: the switch, the link to copy, the
// services and the workers; „Shrani“ sends all of it with the version the form loaded; what is missing for switching
// on is named and the edits stay; a stale form shows the stored settings; an owner who works alone leaves the page
// after switching it off, because it is only there for a team or while the page is on.
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import OnlineBookingView from "./online-booking-view";
import { localeT, ONLINE_SETTINGS, UPDATED_AT } from "./settings.fixture";

const mocks = vi.hoisted(() => ({
  lang: "sl" as "sl" | "en",
  query: vi.fn(),
  refetch: vi.fn(),
  update: vi.fn(),
  toast: vi.fn(),
  invalidateSettings: vi.fn(),
  invalidateProfile: vi.fn(),
  fetchMe: vi.fn(),
  push: vi.fn(),
  writeText: vi.fn(),
}));

vi.mock("@calcom/lib/hooks/useLocale", () => ({ useLocale: () => ({ t: localeT(mocks.lang) }) }));
vi.mock("@calcom/ui/components/toast", () => ({ showToast: (...args: unknown[]) => mocks.toast(...args) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: mocks.push }) }));
vi.mock("@calcom/trpc/react", () => ({
  trpc: {
    useUtils: () => ({
      viewer: {
        flowko: {
          business: {
            me: { fetch: mocks.fetchMe },
            onlineSettings: { invalidate: mocks.invalidateSettings },
            settings: { invalidate: mocks.invalidateProfile },
          },
        },
      },
    }),
    viewer: {
      flowko: {
        business: {
          onlineSettings: { useQuery: (...args: unknown[]) => mocks.query(...args) },
          updateOnlineSettings: {
            useMutation: () => ({ mutateAsync: (input: unknown) => mocks.update(input) }),
          },
        },
      },
    },
  },
}));

const trpcError = (message: string, code = "BAD_REQUEST") =>
  Object.assign(new Error(message), { data: { code } });
let data: typeof ONLINE_SETTINGS | undefined;
let error: Error | null;

beforeEach(() => {
  for (const mock of Object.values(mocks)) if (typeof mock === "function") mock.mockReset();
  mocks.lang = "sl";
  data = ONLINE_SETTINGS;
  error = null;
  mocks.query.mockImplementation(() => ({ data, error, isFetching: false, refetch: mocks.refetch }));
  mocks.refetch.mockResolvedValue(undefined);
  mocks.update.mockResolvedValue({ status: "saved" });
  mocks.invalidateSettings.mockResolvedValue(undefined);
  mocks.invalidateProfile.mockResolvedValue(undefined);
  mocks.fetchMe.mockResolvedValue({ hidesCalScreens: true });
  mocks.writeText.mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: mocks.writeText },
  });
});

const MAIN = "Stranke lahko rezervirajo termin prek spleta";
const toggle = (name: string | RegExp) => screen.getByRole("switch", { name });
const flip = (name: string | RegExp) => fireEvent.click(toggle(name));
const saveButton = () => screen.getByRole("button", { name: "Shrani" });
const save = async () => {
  await act(async () => {
    fireEvent.click(saveButton());
  });
};
const states = () => screen.getAllByRole("switch").map((s) => s.getAttribute("aria-checked"));

describe("OnlineBookingView (U41)", () => {
  it("shows the stored choices: the switch, each service with length and price, each worker", () => {
    render(<OnlineBookingView />);
    expect(toggle(MAIN)).not.toBeChecked();
    const services = screen.getByRole("group", { name: "Storitve na spletu" });
    expect(within(services).getByText("Pri izklopljenih storitvah piše, naj stranka pokliče.")).toBeVisible();
    expect(
      within(services)
        .getAllByRole("switch")
        .map((s) => s.closest("li")?.textContent?.replaceAll("\u00a0", " "))
    ).toEqual(["Striženje 45 min · 25 €", "Barvanje & nega 1 h 45 min · 60 €", "Nega obraza 1 h"]);
    const workers = screen.getByRole("group", { name: "Delavci na spletu" });
    expect(
      within(workers).getByText("Delavcem, ki niso na spletu, termine še vedno vpisujete sami.")
    ).toBeVisible();
    expect(within(workers).getAllByRole("switch")).toHaveLength(2);
    expect(states()).toEqual(["false", "true", "false", "false", "true", "true", "false"]);
    expect(saveButton()).toBeDisabled();
  });

  it("the link as customers type it; „Kopiraj“ copies the whole address and says so", async () => {
    render(<OnlineBookingView />);
    const link = screen.getByRole("link", { name: `${window.location.host}/salon-lina` });
    expect(link).toHaveAttribute("href", "/salon-lina");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Kopiraj" }));
    });
    expect(mocks.writeText).toHaveBeenCalledWith(`${window.location.origin}/salon-lina`);
    expect(screen.getByRole("status")).toHaveTextContent("Kopirano");
  });

  it("a copy that did not work says so", async () => {
    mocks.writeText.mockRejectedValue(new Error("denied"));
    render(<OnlineBookingView />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Kopiraj" }));
    });
    expect(mocks.toast).toHaveBeenCalledWith(
      "Kopiranje ni uspelo. Označite povezavo in jo kopirajte ročno.",
      "error"
    );
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  it("switched off it says what customers see now, but not without a phone number", () => {
    const note =
      "Ko so spletne rezervacije izklopljene, je na strani samo vaša telefonska številka. Že rezervirani termini ostanejo v koledarju.";
    const { unmount } = render(<OnlineBookingView />);
    expect(screen.getByText(note)).toBeVisible();
    flip(MAIN);
    expect(screen.queryByText(note)).toBeNull();
    unmount();
    data = { ...ONLINE_SETTINGS, phone: null };
    render(<OnlineBookingView />);
    expect(screen.queryByText(note)).toBeNull();
  });

  it("„Shrani“ sends everything at once with the loaded version and reads the settings again", async () => {
    render(<OnlineBookingView />);
    flip(MAIN);
    flip(/^Striženje/);
    flip("Petra");
    await save();
    expect(mocks.update.mock.calls).toEqual([
      [
        {
          on: true,
          services: [
            { id: 31, open: true },
            { id: 32, open: false },
            { id: 33, open: true },
          ],
          workers: [
            { memberId: 11, online: true },
            { memberId: 12, online: true },
          ],
          visitEmail: true,
          privacyNotice: null,
          noticeMinutes: 120,
          horizonDays: 60,
          selfCancelHours: 24,
          expectedUpdatedAt: UPDATED_AT,
        },
      ],
    ]);
    expect(mocks.toast).toHaveBeenCalledWith("Nastavitve so shranjene.", "success");
    expect(mocks.invalidateSettings).toHaveBeenCalledTimes(1);
    // the profile shows the page to call only while this page is off
    expect(mocks.invalidateProfile).toHaveBeenCalledTimes(1);
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it("the deadline for cancelling and moving (U42): 2, 12, 24 or 48 hours, what it does to each, saved with the rest", async () => {
    render(<OnlineBookingView />);
    const deadline = screen.getByRole("combobox", { name: "Rok za odpoved in prestavitev" });
    expect(deadline).toHaveValue("24");
    expect(
      within(deadline)
        .getAllByRole("option")
        .map((option) => option.textContent)
    ).toEqual(["2 uri pred terminom", "12 ur pred terminom", "24 ur pred terminom", "48 ur pred terminom"]);
    expect(deadline).toHaveAccessibleDescription(
      "Po tem roku stranka termina ne more več sama prestaviti. Še vedno ga lahko odpove, vi pa vidite oznako „Pozna odpoved“."
    );
    expect(deadline).toHaveClass("h-11");
    fireEvent.change(deadline, { target: { value: "2" } });
    await save();
    expect(mocks.update).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ selfCancelHours: 2 }));
  });

  it("the mail about a new visit: its switch, the address it goes to, saved with the rest", async () => {
    render(<OnlineBookingView />);
    const name = "E-pošta ob novi spletni rezervaciji Prejmete jo na info@salon-lina.example.";
    expect(toggle(name)).toBeChecked();
    flip(name);
    await save();
    expect(mocks.update.mock.calls[0][0]).toMatchObject({ on: false, visitEmail: false });
  });

  it("an address with an apostrophe is written as it is; without one there is only the switch", () => {
    data = { ...ONLINE_SETTINGS, visitEmailTo: "o'hara@example.com" };
    const { unmount } = render(<OnlineBookingView />);
    expect(screen.getByText("Prejmete jo na o'hara@example.com.")).toBeVisible();
    unmount();
    data = { ...ONLINE_SETTINGS, visitEmailTo: null };
    render(<OnlineBookingView />);
    expect(toggle("E-pošta ob novi spletni rezervaciji")).toBeChecked();
  });

  it("how late and how far ahead customers may book, each one of four values", async () => {
    render(<OnlineBookingView />);
    const late = screen.getByRole("combobox", { name: "Rezervacija najkasneje" });
    const ahead = screen.getByRole("combobox", { name: "Rezervacija vnaprej" });
    const options = (list: HTMLElement) =>
      within(list)
        .getAllByRole("option")
        .map((option) => option.textContent);
    expect(options(late)).toEqual([
      "1 uro pred terminom",
      "2 uri pred terminom",
      "4 ure pred terminom",
      "24 ur pred terminom",
    ]);
    expect(options(ahead)).toEqual(["največ 14 dni", "največ 30 dni", "največ 60 dni", "največ 90 dni"]);
    expect([late, ahead].map((list) => (list as HTMLSelectElement).value)).toEqual(["120", "60"]);
    for (const list of [late, ahead]) expect(list).toHaveClass("h-11");

    fireEvent.change(late, { target: { value: "1440" } });
    fireEvent.change(ahead, { target: { value: "14" } });
    await save();
    expect(mocks.update.mock.calls[0][0]).toMatchObject({ noticeMinutes: 1440, horizonDays: 14 });
  });

  it("everything can be prepared and saved while the page is off", async () => {
    render(<OnlineBookingView />);
    flip(/^Barvanje & nega/);
    await save();
    expect(mocks.update.mock.calls[0][0]).toMatchObject({ on: false, services: [{}, { open: true }, {}] });
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it("names what is missing for switching on and keeps the edits", async () => {
    mocks.update.mockResolvedValue({ status: "missing", missing: ["phone", "service", "privacyNotice"] });
    render(<OnlineBookingView />);
    flip(MAIN);
    flip("Petra");
    await save();
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("Za vklop vpišite telefonsko številko podjetja.");
    expect(alert).toHaveTextContent("Za vklop izberite vsaj eno storitev in delavca, ki jo opravlja.");
    expect(alert).toHaveTextContent("Za vklop dodajte obvestilo o zasebnosti.");
    expect(alert).toHaveFocus(); // it stands at the top, „Shrani“ at the end
    expect(mocks.toast).not.toHaveBeenCalled();
    expect(toggle(MAIN)).toBeChecked();
    expect(toggle("Petra")).toBeChecked();

    mocks.update.mockResolvedValue({ status: "saved" });
    await save();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  describe("the privacy notice", () => {
    const choices = () => screen.getByRole("radiogroup", { name: "Obvestilo o zasebnosti" });
    const choose = (name: string) => fireEvent.click(within(choices()).getByRole("radio", { name }));
    const field = () => screen.getByRole("textbox", { name: "Obvestilo o zasebnosti" });
    const type = (value: string) => fireEvent.change(field(), { target: { value } });
    const sent = () => mocks.update.mock.calls.at(-1)?.[0].privacyNotice;

    it("is a link or a text; what was typed stays while the owner looks at the other one", async () => {
      render(<OnlineBookingView />);
      expect(within(choices()).getByRole("radio", { name: "Povezava" })).toBeChecked();
      expect(screen.getByText("Stranke ga vidijo, ko vpisujejo podatke.")).toBeVisible();
      type("https://salon-lina.si/zasebnost");
      choose("Besedilo");
      expect(field()).toHaveValue("");
      type("Kdo smo\n\nSalon <b>Lina</b>");
      choose("Povezava");
      expect(field()).toHaveValue("https://salon-lina.si/zasebnost");
      await save();
      expect(sent()).toEqual({ kind: "link", url: "https://salon-lina.si/zasebnost" });
      choose("Besedilo");
      await save();
      expect(sent()).toEqual({ kind: "text", text: "Kdo smo\n\nSalon <b>Lina</b>" });
    });

    it("the stored text is shown, and emptied it is sent as none", async () => {
      data = { ...ONLINE_SETTINGS, privacyNotice: { kind: "text", text: "Kdo smo" } };
      render(<OnlineBookingView />);
      expect(within(choices()).getByRole("radio", { name: "Besedilo" })).toBeChecked();
      expect(field()).toHaveValue("Kdo smo");
      type("  ");
      await save();
      expect(sent()).toBeNull();
    });

    it("a link without https and a text that is too long say so at the field and nothing is sent", async () => {
      render(<OnlineBookingView />);
      type("salon-lina.si/zasebnost");
      await save();
      expect(screen.getByRole("alert")).toHaveTextContent("Vpišite povezavo, ki se začne s https://");
      expect(field()).toBeInvalid();
      expect(field()).toHaveFocus(); // „Shrani“ is far below it
      expect(field()).toHaveAccessibleDescription("Vpišite povezavo, ki se začne s https://");
      choose("Besedilo");
      expect(screen.queryByRole("alert")).toBeNull();
      type("a".repeat(20_001));
      await save();
      expect(screen.getByRole("alert")).toHaveTextContent("Dolžina mora biti največ 20000 znakov");
      expect(mocks.update).not.toHaveBeenCalled();
      type("a".repeat(20_000));
      await save();
      expect(screen.queryByRole("alert")).toBeNull();
      expect(mocks.update).toHaveBeenCalledTimes(1);
    });
  });

  it("somebody else saved meanwhile: the stored settings come back with a notice", async () => {
    mocks.update.mockRejectedValue(trpcError("settings_changed"));
    render(<OnlineBookingView />);
    flip("Petra");
    await save();
    expect(mocks.refetch).toHaveBeenCalledTimes(1);
    expect(
      screen.getByText(
        "Nastavitve je medtem spremenil nekdo drug. Prikazane so trenutne nastavitve; vnesite spremembe znova."
      )
    ).toBeVisible();
  });

  it.each([
    [trpcError("forbidden", "FORBIDDEN"), "Za to nimate dovoljenja."],
    [trpcError("Rate limit exceeded", "TOO_MANY_REQUESTS"), "Preveč zahtev. Poskusite znova čez trenutek."],
    [new Error("fetch failed"), "Nekaj je šlo narobe."],
  ])("a save that failed says why and keeps the edits (%s)", async (failure, text) => {
    mocks.update.mockRejectedValue(failure);
    render(<OnlineBookingView />);
    flip("Petra");
    await save();
    expect(mocks.toast.mock.calls).toEqual([[expect.stringContaining(text), "error"]]);
    expect(toggle("Petra")).toBeChecked();
  });

  it("an owner who works alone goes back to the profile after switching the page off", async () => {
    data = { ...ONLINE_SETTINGS, on: true, workers: [ONLINE_SETTINGS.workers[0]] };
    mocks.fetchMe.mockResolvedValue({ hidesCalScreens: false });
    render(<OnlineBookingView />);
    flip(MAIN);
    await save();
    expect(mocks.push).toHaveBeenCalledWith("/settings/podjetje/profil");
    expect(mocks.invalidateSettings).not.toHaveBeenCalled();
  });

  it("saved but not read again: „Osveži“ before the next save", async () => {
    mocks.invalidateSettings.mockRejectedValueOnce(new Error("offline"));
    render(<OnlineBookingView />);
    flip("Petra");
    await save();
    expect(screen.getByText("Prikaza ni bilo mogoče osvežiti. Kliknite „Osveži“.")).toBeVisible();
    expect(saveButton()).toBeDisabled();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Osveži" }));
    });
    expect(screen.queryByText("Prikaza ni bilo mogoče osvežiti. Kliknite „Osveži“.")).toBeNull();
  });

  it("loading, and a load that failed with a way to try again", () => {
    data = undefined;
    const { unmount } = render(<OnlineBookingView />);
    expect(screen.getByTestId("flowko-online-settings-loading")).toBeInTheDocument();
    unmount();
    error = trpcError("offline");
    render(<OnlineBookingView />);
    expect(screen.getByText("Nastavitev ni bilo mogoče naložiti.")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Poskusi znova" }));
    expect(mocks.refetch).toHaveBeenCalledTimes(1);
  });

  it("a salon without services has no empty list", () => {
    data = { ...ONLINE_SETTINGS, services: [] };
    render(<OnlineBookingView />);
    expect(screen.queryByText("Storitve na spletu")).toBeNull();
  });

  it("speaks English too, and every row is at least 44 px high", () => {
    mocks.lang = "en";
    render(<OnlineBookingView />);
    expect(toggle("Customers can book online")).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "1 hour before the appointment" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "up to 90 days" })).toBeInTheDocument();
    for (const name of ["Services online", "Staff online"]) {
      const group = screen.getByRole("group", { name });
      for (const row of within(group).getAllByRole("listitem")) {
        expect(row.querySelector("[role=label] > .min-h-11")).not.toBeNull();
      }
    }
    for (const radio of screen.getAllByRole("radio")) {
      expect(radio.parentElement?.querySelector("label > .min-h-11")).not.toBeNull();
    }
    expect(screen.getByRole("button", { name: "Copy" })).toHaveClass("h-11");
    expect(screen.getByRole("button", { name: "Save" })).toHaveClass("h-11");
  });
});
