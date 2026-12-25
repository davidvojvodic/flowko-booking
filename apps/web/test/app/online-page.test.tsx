// Flowko U41: /<business> as the server renders it, with the real translations and provider: the visitor's browser
// chooses between Slovene and English, search engines are told not to list the page, and a name without a booking page
// goes on to the page it had before. This file lives outside apps/web/app on purpose (as call-page.test.tsx).
import type { OnlinePage } from "@calcom/lib/flowkoBusiness/online";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { AppRouterI18nProvider } from "app/AppRouterI18nProvider";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  language: "sl-SI,sl;q=0.9,en;q=0.8" as string | null,
  read: vi.fn(),
  readNotice: vi.fn(),
  calPage: vi.fn(),
}));

vi.mock("next/headers", () => ({
  headers: async () => new Headers(mocks.language === null ? {} : { "accept-language": mocks.language }),
  cookies: async () => ({ getAll: () => [], get: () => undefined }),
}));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock("@calcom/features/flowkoBusiness/onlinePage", () => ({
  readOnlinePage: (_db: unknown, slug: string) => mocks.read(slug),
  readPrivacyNotice: (_db: unknown, slug: string) => mocks.readNotice(slug),
}));
vi.mock("@server/lib/[user]/[type]/getServerSideProps", () => ({ getServerSideProps: vi.fn() }));
vi.mock("@lib/booking/getBookerPageLocale", () => ({
  getEventTypePageLocale: async () => null,
  getUserPageLocale: async () => null,
}));
vi.mock("~/users/views/users-type-public-view", () => ({ default: () => <p>Cal event type</p> }));
vi.mock("@server/lib/[user]/getServerSideProps", () => ({ getServerSideProps: vi.fn() }));
vi.mock("app/WithAppDirSsr", () => ({ withAppDirSsr: () => mocks.calPage }));
vi.mock("~/users/views/users-public-view", () => ({ default: () => <p>Cal page</p> }));
vi.mock("app/_utils", () => ({ generateMeetingMetadata: async () => ({ title: "Cal page" }) }));

const PAGE: OnlinePage = {
  on: true,
  salon: { name: "Salon Lina & Maja", address: null, phone: "040 000 123" },
  privacyHref: null,
  cancelHours: 24,
  services: [{ id: 1, name: "Striženje", category: null, minutes: 45, priceCents: 2500, workerIds: [1] }],
  closedServices: [],
};
const props = (user: string) => ({ params: Promise.resolve({ user }), searchParams: Promise.resolve({}) });
/** Inside the root layout's provider, which is Slovene for a visitor who is not signed in. */
const show = (page: ReactElement) =>
  render(
    <AppRouterI18nProvider translations={{}} locale="sl" ns="common">
      {page}
    </AppRouterI18nProvider>
  );
async function open(user: string) {
  const { default: Page } = await import("app/(booking-page-wrapper)/[user]/page");
  return show((await Page(props(user))) as ReactElement);
}
async function metadataOf(user: string) {
  const { generateMetadata } = await import("app/(booking-page-wrapper)/[user]/page");
  return generateMetadata(props(user));
}
const typeProps = (user: string, type: string) => ({
  params: Promise.resolve({ user, type }),
  searchParams: Promise.resolve({}),
});
const typePage = () => import("app/(booking-page-wrapper)/[user]/[type]/page");
const CAL_PROFILE = {
  profile: { name: "Olga", username: null, allowSEOIndexing: true, image: "" },
  markdownStrippedBio: "",
};

beforeEach(() => {
  mocks.language = "sl-SI,sl;q=0.9,en;q=0.8";
  mocks.read.mockReset();
  mocks.read.mockImplementation(async (slug: string) => (slug === "salon-lina" ? PAGE : null));
  mocks.readNotice.mockReset();
  mocks.readNotice.mockImplementation(async (slug: string) =>
    slug === "salon-lina" ? { name: "Salon Lina & Maja", address: null, text: "Kdo smo" } : null
  );
  mocks.calPage.mockReset();
  mocks.calPage.mockResolvedValue(CAL_PROFILE);
});
afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

/** The app's layout forbids zooming; a customer's page takes that back, every other page changes nothing. */
const ZOOM = { maximumScale: 5, userScalable: true };

describe("/<business> (U41)", () => {
  it("can be enlarged with two fingers, and nothing changes for the page of a user", async () => {
    const { generateViewport } = await import("app/(booking-page-wrapper)/[user]/page");
    expect(await generateViewport(props("salon-lina"))).toEqual(ZOOM);
    expect(await generateViewport(props("olga"))).toEqual({});
  });

  it("shows the booking page, however the name is written, and asks for nothing of the page it replaces", async () => {
    await open("Salon-Lina");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Salon Lina & Maja");
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("Izberite storitve");
    expect(mocks.calPage).not.toHaveBeenCalled();
  });

  it("asks for the free times under the address of the page, and says who has them in whole sentences", async () => {
    const requests: unknown[] = [];
    const worker = (id: number, name: string) => ({ id, name, firstStart: null, dates: [] });
    vi.stubGlobal("scrollTo", vi.fn());
    vi.stubGlobal("fetch", async (url: string, init: { body: string }) => {
      requests.push([url, JSON.parse(init.body)]);
      return Response.json({
        code: "ok",
        timeZone: "Europe/Ljubljana",
        horizonDays: 60,
        firstDate: "2027-01-14",
        lastDate: "2027-03-15",
        workers: [worker(1, "Maja & Co"), worker(2, "Petra")],
      });
    });
    await open("Salon-Lina");
    fireEvent.click(screen.getByRole("button", { name: /^Striženje/ }));
    fireEvent.click(screen.getByRole("button", { name: "Naprej" }));
    fireEvent.click(await screen.findByRole("button", { name: /^Maja & Co/ }));
    expect(requests).toEqual([["/api/flowko/rezervacija/pregled", { slug: "salon-lina", serviceIds: [1] }]]);
    expect(screen.getByText("Striženje · Maja & Co")).toBeVisible();
    expect(screen.getByText(/^V naslednjih/).textContent).toBe(
      "V naslednjih 60 dneh ni prostih terminov. Pokličite 040 000 123."
    );
    vi.unstubAllGlobals();
  });

  it.each([
    [
      "sl",
      ["Naprej", "torek, 19. januar, ob 13:00", "Rezerviraj termin"],
      "Rezervacija je brezplačna in vas ne zavezuje. Storitev plačate ob obisku. Če ne morete priti, vas prosimo, da termin prestavite ali odpoveste vsaj 24 ur prej.",
      "Termina ni bilo mogoče rezervirati. Poskusite znova.",
    ],
    [
      "en",
      ["Next", "Tuesday 19 January at 13:00", "Book appointment"],
      "Booking is free and does not bind you. You pay for the service at your appointment. If you cannot come, please move or cancel your appointment at least 24 hours in advance.",
      "Your appointment could not be booked. Please try again.",
    ],
  ])("has every text of the last step (%s)", async (language, [next, when, book], sentences, failed) => {
    mocks.language = language;
    // Flowko U42: what the page says about moving depends on the time left until the visit
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2027-01-14T11:00:00.000Z"));
    const zone = "Europe/Ljubljana";
    const start = "2027-01-19T12:00:00.000Z";
    vi.stubGlobal("scrollTo", vi.fn());
    vi.stubGlobal("fetch", async (url: string) => {
      if (url.endsWith("/dan")) return Response.json({ code: "ok", timeZone: zone, starts: [start] });
      if (url.endsWith("/termin")) return Response.json({ code: "failed" });
      const maja = { id: 1, name: "Maja", firstStart: start, dates: ["2027-01-19"] };
      const days = { horizonDays: 60, firstDate: "2027-01-14", lastDate: "2027-03-15" };
      return Response.json({ code: "ok", timeZone: zone, ...days, workers: [maja] });
    });
    const { container } = await open("salon-lina");
    const text = () => container.textContent?.replaceAll("\u00a0", " ");
    fireEvent.click(screen.getByRole("button", { name: /^Striženje/ }));
    fireEvent.click(screen.getByRole("button", { name: next }));
    fireEvent.click(await screen.findByRole("button", { name: /^Maja/ }));
    fireEvent.click(await screen.findByRole("button", { name: "13:00" }));
    expect(text()).toContain(when);
    expect(text()).toContain(sentences);
    const [name, phone, email] = screen.getAllByRole("textbox");
    fireEvent.change(name, { target: { value: "Katja Novak" } });
    fireEvent.change(phone, { target: { value: "041 123 456" } });
    fireEvent.change(email, { target: { value: "katja@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: book }));
    expect((await screen.findByRole("alert")).textContent).toBe(failed);
    expect(text()).not.toMatch(/flowko_/);
    vi.unstubAllGlobals();
  });

  it.each([
    ["en-US,en;q=0.9", "en", "Choose services"],
    ["de-DE,de;q=0.9,en;q=0.7", "en", "Choose services"],
    ["en;q=0.5,sl;q=0.9", "sl", "Izberite storitve"],
    ["de-DE,de;q=0.9", "sl", "Izberite storitve"],
    ["*", "sl", "Izberite storitve"],
    [null, "sl", "Izberite storitve"],
  ])("a browser that asks for %s gets %s", async (language, locale, heading) => {
    mocks.language = language;
    const { container } = await open("salon-lina");
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe(heading);
    expect(container.querySelector("[lang]")?.getAttribute("lang")).toBe(locale);
  });

  it("is not offered to search engines", async () => {
    expect(await metadataOf("salon-lina")).toMatchObject({
      title: expect.stringMatching(/^Rezervacija termina: Salon Lina & Maja \| /),
      robots: { index: false, follow: false },
    });
    expect(mocks.calPage).not.toHaveBeenCalled();
  });

  it("a name without a booking page goes on as before", async () => {
    await open("olga");
    expect(screen.getByText("Cal page")).toBeInTheDocument();
    expect(await metadataOf("olga")).toMatchObject({
      title: "Cal page",
      robots: { index: true, follow: true },
    });
  });
});

describe("/<business>/zasebnost (U41)", () => {
  const openType = async (user: string, type: string) => {
    const { default: Page } = await typePage();
    return show((await Page(typeProps(user, type))) as ReactElement);
  };

  it("shows the salon's text in the visitor's language and is not offered to search engines", async () => {
    mocks.language = "en-US";
    await openType("Salon-Lina", "zasebnost");
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("Privacy notice");
    expect(screen.getByText("Kdo smo")).toBeInTheDocument();
    const { generateMetadata, generateViewport } = await typePage();
    expect(await generateViewport(typeProps("salon-lina", "zasebnost"))).toEqual(ZOOM);
    expect(await generateMetadata(typeProps("salon-lina", "zasebnost"))).toMatchObject({
      title: expect.stringMatching(/^Privacy notice: Salon Lina & Maja \| /),
      robots: { index: false, follow: false },
    });
    expect(mocks.calPage).not.toHaveBeenCalled();
  });

  it("without a text, and for every other address, the page is the one it was", async () => {
    mocks.calPage.mockResolvedValue({
      eventData: { title: "Posvet", profile: { name: "Olga", image: "" }, subsetOfUsers: [] },
    });
    for (const [user, type] of [
      ["olga", "zasebnost"],
      ["salon-lina", "posvet"],
    ]) {
      await openType(user, type);
      expect(screen.getByText("Cal event type")).toBeInTheDocument();
      cleanup();
      const { generateMetadata, generateViewport } = await typePage();
      expect(await generateViewport(typeProps(user, type))).toEqual({});
      expect(await generateMetadata(typeProps(user, type))).toMatchObject({ title: "Cal page" });
    }
    expect(mocks.readNotice.mock.calls.flat()).not.toContain("salon-lina");
  });
});
