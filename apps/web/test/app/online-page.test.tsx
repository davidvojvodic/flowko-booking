// Flowko U41: /<business> as the server renders it, with the real translations and provider: the visitor's browser
// chooses between Slovene and English, search engines are told not to list the page, and a name without a booking page
// goes on to the page it had before. This file lives outside apps/web/app on purpose (as call-page.test.tsx).
import type { OnlinePage } from "@calcom/lib/flowkoBusiness/online";
import { cleanup, render, screen } from "@testing-library/react";
import { AppRouterI18nProvider } from "app/AppRouterI18nProvider";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  language: "sl-SI,sl;q=0.9,en;q=0.8" as string | null,
  read: vi.fn(),
  calPage: vi.fn(),
}));

vi.mock("next/headers", () => ({
  headers: async () => new Headers(mocks.language === null ? {} : { "accept-language": mocks.language }),
  cookies: async () => ({ getAll: () => [], get: () => undefined }),
}));
vi.mock("@calcom/features/flowkoBusiness/onlinePage", () => ({
  readOnlinePage: (_db: unknown, slug: string) => mocks.read(slug),
}));
vi.mock("@server/lib/[user]/getServerSideProps", () => ({ getServerSideProps: vi.fn() }));
vi.mock("app/WithAppDirSsr", () => ({ withAppDirSsr: () => mocks.calPage }));
vi.mock("~/users/views/users-public-view", () => ({ default: () => <p>Cal page</p> }));
vi.mock("app/_utils", () => ({ generateMeetingMetadata: async () => ({ title: "Cal page" }) }));

const PAGE: OnlinePage = {
  on: true,
  salon: { name: "Salon Lina & Maja", address: null, phone: "040 000 123" },
  services: [{ id: 1, name: "Striženje", category: null, minutes: 45, priceCents: 2500, workerIds: [1] }],
  closedServices: [],
};
const props = (user: string) => ({ params: Promise.resolve({ user }), searchParams: Promise.resolve({}) });
async function open(user: string) {
  const { default: Page } = await import("app/(booking-page-wrapper)/[user]/page");
  const page = (await Page(props(user))) as ReactElement;
  // the root layout's provider, which is Slovene for a visitor who is not signed in
  return render(
    <AppRouterI18nProvider translations={{}} locale="sl" ns="common">
      {page}
    </AppRouterI18nProvider>
  );
}
async function metadataOf(user: string) {
  const { generateMetadata } = await import("app/(booking-page-wrapper)/[user]/page");
  return generateMetadata(props(user));
}
const CAL_PROFILE = {
  profile: { name: "Olga", username: null, allowSEOIndexing: true, image: "" },
  markdownStrippedBio: "",
};

beforeEach(() => {
  mocks.language = "sl-SI,sl;q=0.9,en;q=0.8";
  mocks.read.mockReset();
  mocks.read.mockImplementation(async (slug: string) => (slug === "salon-lina" ? PAGE : null));
  mocks.calPage.mockReset();
  mocks.calPage.mockResolvedValue(CAL_PROFILE);
});
afterEach(cleanup);

describe("/<business> (U41)", () => {
  it("shows the booking page, however the name is written, and asks for nothing of the page it replaces", async () => {
    await open("Salon-Lina");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Salon Lina & Maja");
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("Izberite storitve");
    expect(mocks.calPage).not.toHaveBeenCalled();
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
