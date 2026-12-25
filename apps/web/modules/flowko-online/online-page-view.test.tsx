// Flowko U41: the booking page of a team (/<business>), whole screen with a supplied answer: the salon, the services
// under its categories with length and price, up to five of them for one visit, what needs its own visit, what is booked
// by phone, the bar with the choice, and the page switched off.
import { readdirSync, readFileSync } from "node:fs";
import type { OnlinePage, OnlineService } from "@calcom/lib/flowkoBusiness/online";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { localeStrings, localeT } from "../flowko-settings/settings.fixture";
import OnlinePageView from "./online-page-view";

const mocks = vi.hoisted(() => ({ lang: "sl" as "sl" | "en" }));
vi.mock("@calcom/lib/hooks/useLocale", () => ({ useLocale: () => ({ t: localeT(mocks.lang) }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const salon = { name: "Salon Lina", address: "Lipova ulica 8, Celje", phone: "040 000 123" };
const service = (
  id: number,
  name: string,
  category: string | null,
  minutes: number,
  priceCents: number | null,
  workerIds: number[]
): OnlineService => ({ id, name, category, minutes, priceCents, workerIds });
// Maja 1, Petra 2, Nejc 3, Tina 5
const services = [
  service(10, "Striženje", "Lasje", 45, 2500, [1, 2, 3]),
  service(11, "Moško striženje", "Lasje", 30, 1650, [1, 3]),
  service(12, "Barvanje & nega", "Lasje", 105, 6000, [1, 2]),
  service(13, "Manikura", "Nohti", 60, 2800, [2]),
  service(14, "Masaža hrbta", "Masaža", 30, 3000, [5]),
  service(15, "Nega obraza", null, 60, null, [2, 5]),
];
const PAGE: OnlinePage = {
  on: true,
  salon,
  privacyHref: "https://salon-lina.si/zasebnost",
  cancelHours: 24,
  services,
  closedServices: ["Podaljševanje las", "Trajna"],
};

beforeEach(() => {
  mocks.lang = "sl";
});

const plain = (element: Element | null) => element?.textContent?.replaceAll("\u00a0", " ");
const row = (name: string) => screen.getByRole("button", { name: new RegExp(`^${name}`) });
const tap = (name: string) => fireEvent.click(row(name));
const pressed = () =>
  screen
    .getAllByRole("button", { pressed: true })
    .map((button) => button.querySelector("[data-name]")?.textContent);
const grey = () =>
  screen
    .getAllByRole("button")
    .filter((button) => button.getAttribute("aria-disabled") === "true")
    .map(plain);
const bar = () => plain(screen.getByRole("status"));

describe("the booking page of a team (U41)", () => {
  it("shows the salon's name, address and phone, which can be called", () => {
    render(<OnlinePageView page={PAGE} slug="salon-lina" />);
    expect(screen.getByRole("heading", { level: 1, name: "Salon Lina" })).toBeVisible();
    expect(screen.getByText("Lipova ulica 8, Celje")).toBeVisible();
    const call = screen.getByRole("link", { name: "Pokliči 040 000 123" });
    expect(call).toHaveAttribute("href", "tel:040000123");
    expect(call).toHaveTextContent("040 000 123");
  });

  it("the services stand under the salon's categories with length and price; no price, nothing there", () => {
    render(<OnlinePageView page={PAGE} slug="salon-lina" />);
    expect(screen.getByRole("heading", { level: 2, name: "Izberite storitve" })).toBeVisible();
    expect(screen.getAllByRole("heading", { level: 3 }).map(plain)).toEqual(["Lasje", "Nohti", "Masaža"]);
    const list = screen.getByRole("list", { name: "Lasje" });
    expect(within(list).getAllByRole("button").map(plain)).toEqual([
      "Striženje 45 min 25 €",
      "Moško striženje 30 min 16,50 €",
      "Barvanje & nega 1 h 45 min 60 €",
    ]);
    expect(plain(row("Nega obraza"))).toBe("Nega obraza 1 h ");
  });

  it("a visitor sees the four steps and where they are", () => {
    render(<OnlinePageView page={PAGE} slug="salon-lina" />);
    const steps = ["Storitve", "Izvajalec", "Čas", "Podatki"].map((name) =>
      screen.getAllByText(name).find((element) => element.closest("li"))
    );
    expect(steps.map((step) => step?.closest("li")?.getAttribute("aria-current"))).toEqual([
      "step",
      null,
      null,
      null,
    ]);
  });

  it("the bar shows the choice in the salon's order, the total length and the total price", () => {
    render(<OnlinePageView page={PAGE} slug="salon-lina" />);
    expect(bar()).toBe("");
    tap("Barvanje & nega");
    tap("Striženje");
    expect(pressed()).toEqual(["Striženje", "Barvanje & nega"]);
    expect(bar()).toBe("Striženje, Barvanje & nega 2 h 30 min · 85 €");
    tap("Barvanje & nega");
    expect(bar()).toBe("Striženje 45 min · 25 €");
    tap("Striženje");
    expect(bar()).toBe("");
  });

  it("a chosen service without a price: the total shows no price either", () => {
    render(<OnlinePageView page={PAGE} slug="salon-lina" />);
    tap("Striženje");
    tap("Nega obraza");
    expect(bar()).toBe("Striženje, Nega obraza 1 h 45 min");
  });

  it("what nobody does together with the choice is grey, says so and cannot be chosen", () => {
    render(<OnlinePageView page={PAGE} slug="salon-lina" />);
    expect(grey()).toEqual([]);
    tap("Striženje");
    expect(grey()).toEqual(["Masaža hrbta 30 min, potreben je ločen termin "]);
    tap("Masaža hrbta");
    expect(pressed()).toEqual(["Striženje"]);
    tap("Striženje");
    expect(grey()).toEqual([]);
    expect(plain(row("Masaža hrbta"))).toBe("Masaža hrbta 30 min 30 €");
  });

  it("up to five services; the sixth needs its own visit, and one can be taken out again", () => {
    const six = ["Ena", "Dva", "Tri", "Štiri", "Pet", "Šest"];
    const page = { ...PAGE, services: six.map((name, i) => service(i + 1, name, null, 15, 500, [1])) };
    render(<OnlinePageView page={page} slug="salon-lina" />);
    for (const name of six) tap(name);
    expect(pressed()).toEqual(six.slice(0, 5));
    expect(grey()).toEqual(["Šest 15 min, potreben je ločen termin "]);
    expect(bar()).toBe("Ena, Dva, Tri, Štiri, Pet 1 h 15 min · 25 €");
    tap("Pet");
    tap("Šest");
    expect(pressed()).toEqual(["Ena", "Dva", "Tri", "Štiri", "Šest"]);
  });

  it("services that are not online stand by name with the phone number", () => {
    render(<OnlinePageView page={PAGE} slug="salon-lina" />);
    const texts = ["Podaljševanje las", "Trajna"].map((name) =>
      plain(
        screen.getByText((_text, element) => element?.tagName === "LI" && !!plain(element)?.startsWith(name))
      )
    );
    expect(texts).toEqual([
      "Podaljševanje las: rezervirajte po telefonu 040 000 123",
      "Trajna: rezervirajte po telefonu 040 000 123",
    ]);
  });
});

describe("the booking page switched off (U41)", () => {
  it("shows the name, the address and one way to book: the phone", () => {
    render(<OnlinePageView page={{ on: false, salon }} slug="salon-lina" />);
    expect(screen.getByRole("heading", { level: 1, name: "Salon Lina" })).toBeVisible();
    expect(screen.getByText("Lipova ulica 8, Celje")).toBeVisible();
    expect(screen.getByRole("heading", { level: 2, name: "Rezervacija termina" })).toBeVisible();
    expect(screen.getByText("Termin rezervirajte po telefonu.")).toBeVisible();
    expect(screen.getAllByRole("link", { name: "Pokliči 040 000 123" })).toHaveLength(1);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("without a phone number it names the salon, and the only link is the one to cancel", () => {
    const { container } = render(
      <OnlinePageView
        page={{ on: false, salon: { name: "Frizerstvo Maja s.p.", address: null, phone: null } }}
        slug="frizerstvo-maja"
      />
    );
    expect(
      screen.getByText(
        "Za rezervacijo, prestavitev ali odpoved termina se obrnite na ponudnika storitve: Frizerstvo Maja s.p."
      )
    ).toBeVisible();
    expect(Array.from(container.querySelectorAll("a")).map(plain)).toEqual(["Odpoved termina"]);
  });

  it("a page that is on without a service to choose shows the phone too, never an empty list", () => {
    render(<OnlinePageView page={{ ...PAGE, services: [] }} slug="salon-lina" />);
    expect(screen.getByText("Termin rezervirajte po telefonu.")).toBeVisible();
    expect(screen.queryByText("Izberite storitve")).toBeNull();
  });
});

describe("„Odpoved termina“ on the booking page (U41)", () => {
  it.each([
    ["switched on, under the services", PAGE],
    ["switched off", { on: false as const, salon }],
  ])("%s it leads to cancelling without the e-mail", (_name, page) => {
    render(<OnlinePageView page={page} slug="salon-lina" />);
    expect(screen.getByRole("link", { name: "Odpoved termina" })).toHaveAttribute(
      "href",
      "/salon-lina/odpoved"
    );
  });
});

describe("reading and tapping on a small phone (U41)", () => {
  it("everything that can be tapped is at least 44 px high", () => {
    const { container, unmount } = render(<OnlinePageView page={PAGE} slug="salon-lina" />);
    const tall = /\bmin-h-(11|12|\[60px\])(\s|$)/;
    const targets = Array.from(container.querySelectorAll("a, button"));
    expect(targets.length).toBeGreaterThan(services.length);
    for (const target of targets) expect(target.className).toMatch(tall);
    unmount();
    render(<OnlinePageView page={{ on: false, salon }} slug="salon-lina" />);
    const links = screen.getAllByRole("link");
    expect(links).toHaveLength(2);
    for (const link of links) expect(link.className).toMatch(tall);
  });

  it("speaks English", () => {
    mocks.lang = "en";
    render(<OnlinePageView page={PAGE} slug="salon-lina" />);
    expect(screen.getByRole("heading", { level: 2, name: "Choose services" })).toBeVisible();
    tap("Striženje");
    expect(grey()).toEqual(["Masaža hrbta 30 min, needs a separate appointment "]);
    expect(screen.getByRole("link", { name: "Call 040 000 123" })).toBeVisible();
  });
});

describe("what only the styles decide (U41)", () => {
  it("the ground is the lilac of the salon's page, not the grey another library calls muted", () => {
    const { container } = render(<OnlinePageView page={PAGE} slug="salon-lina" />);
    expect(container.innerHTML).toContain("sm:bg-cal-muted");
    expect(container.innerHTML).not.toMatch(/[\s":]bg-muted[\s"]/);
  });

  it("a stored number is written the way it is dialled at home and called with its country", () => {
    render(
      <OnlinePageView page={{ ...PAGE, salon: { ...salon, phone: "+38640000123" } }} slug="salon-lina" />
    );
    const call = screen.getByRole("link", { name: "Pokliči 040 000 123" });
    expect(call).toHaveTextContent("040 000 123");
    expect(call).toHaveAttribute("href", "tel:+38640000123");
  });
});

describe("the code of the booking page (U41)", () => {
  const read = (file: string) => readFileSync(`${__dirname}/${file}`, "utf8");
  // The rules for the details come on the last step only (the test below), so they are not part of what everybody loads.
  const files = readdirSync(__dirname).filter(
    (file) => /\.tsx?$/.test(file) && !/\.(test|fixture)\./.test(file) && file !== "checkDetails.ts"
  );
  const sources = files.map(read);

  it("loads nothing of the calendar, of the signed-in app or a database", () => {
    const allowed = [
      /^\.\//,
      /^react$/,
      /^next\/navigation$/,
      /^@calcom\/lib\/(flowkoBusiness\/(online|printPhone|sentence)|hooks\/useLocale)$/,
      /^@calcom\/ui\/classNames$/,
      /^@coss\/ui\/icons$/,
      /^@calcom\/web\/lib\/flowko\/i18nRaw$/,
      /^uuid$/,
    ];
    // the types of the requests are free, their rules would bring the schema library to the visitor
    const types = /import type \{[^}]*\} from "@calcom\/lib\/flowkoBusiness\/onlineRequests"/g;
    const imports = sources.flatMap((source) =>
      Array.from(
        source.replace(types, "").matchAll(/(?:from|import)\s*\(?\s*"([^"]+)"/g),
        (match) => match[1]
      )
    );
    expect(imports.length).toBeGreaterThan(5);
    expect(imports.filter((path) => !allowed.some((rule) => rule.test(path)))).toEqual([]);
  });

  it("the rules for the details, with every country's phone numbers, are fetched only by the form", () => {
    const mentions = files.flatMap((file) =>
      Array.from(read(file).matchAll(/^.*"\.\/checkDetails".*$/gm)).map(([line]) => [file, line.trim()])
    );
    expect(mentions.filter(([, line]) => !line.startsWith("import type "))).toEqual([
      ["DetailsForm.tsx", expect.stringContaining('import("./checkDetails")')],
    ]);
  });

  it("uses only texts the page is given", () => {
    const keys = sources.flatMap((source) =>
      Array.from(source.matchAll(/"(flowko_\w+)"/g)).map((match) => match[1])
    );
    expect(keys.length).toBeGreaterThan(5);
    for (const key of keys) {
      expect(key === "flowko_call_body_no_phone" || /^flowko_(online|mail_online)_/.test(key), key).toBe(
        true
      );
      expect(localeStrings.sl[key] ?? localeStrings.sl[`${key}_other`], key).toBeDefined();
    }
  });
});
