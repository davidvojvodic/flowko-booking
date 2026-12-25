// Flowko U41: /booking/<uid> as the server renders it, the address in every mail to a customer: a visit on a business's
// calendar opens as „Vaš termin“ in the visitor's language, everything else goes on to the page it had before. This
// file lives outside apps/web/app on purpose (as call-page.test.tsx).
import type { VisitPage } from "@calcom/lib/flowkoBusiness/onlineCancel";
import { cleanup, render, screen } from "@testing-library/react";
import { AppRouterI18nProvider } from "app/AppRouterI18nProvider";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  language: "sl-SI,sl;q=0.9",
  read: vi.fn(),
  calPage: vi.fn(),
  session: vi.fn(),
  redirect: vi.fn((to: string) => {
    throw new Error(`redirect ${to}`);
  }),
}));

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "accept-language": mocks.language }),
  cookies: async () => ({ getAll: () => [], get: () => undefined }),
}));
vi.mock("next/navigation", () => ({
  redirect: mocks.redirect,
  useRouter: () => ({ refresh: () => undefined }),
}));
vi.mock("@calcom/features/auth/lib/getServerSession", () => ({ getServerSession: mocks.session }));
vi.mock("@calcom/features/flowkoBusiness/visitPage", () => ({
  readVisitPage: (_db: unknown, input: unknown, now: Date) => mocks.read(input, now),
}));
vi.mock("~/bookings/views/bookings-single-view", () => ({ default: () => <p>Cal page</p> }));
vi.mock("~/bookings/views/bookings-single-view.getServerSideProps", () => ({ getServerSideProps: vi.fn() }));
vi.mock("app/WithAppDirSsr", () => ({ withAppDirSsr: () => mocks.calPage }));
vi.mock("app/WithEmbedSSR", () => ({ default: () => mocks.calPage }));
vi.mock("app/_utils", () => ({ _generateMetadata: async () => ({ title: "Cal page" }) }));
vi.mock("@lib/booking/getBookerPageLocale", () => ({ getEventTypePageLocale: async () => null }));

const VISIT: VisitPage = {
  salon: { name: "Salon Lina & Maja", address: null, phone: null },
  bookAgain: null,
  state: { is: "open" },
  date: "2027-01-15",
  time: "13:00",
  services: ["Striženje"],
  minutes: 45,
  worker: "Maja",
  priceCents: null,
};
const props = (uid: string) => ({
  params: Promise.resolve({ uid }),
  searchParams: Promise.resolve({ cancel: "true", allRemainingBookings: "false" }),
});
const load = () => import("app/(booking-page-wrapper)/booking/[uid]/page");
async function open(uid: string) {
  const { default: Page } = await load();
  return render(
    <AppRouterI18nProvider translations={{}} locale="sl" ns="common">
      {(await Page(props(uid))) as ReactElement}
    </AppRouterI18nProvider>
  );
}

beforeEach(() => {
  mocks.language = "sl-SI,sl;q=0.9";
  mocks.session.mockReset();
  mocks.session.mockResolvedValue(null);
  mocks.read.mockReset();
  mocks.read.mockImplementation(async ({ uid }: { uid: string }) => (uid === "visit" ? VISIT : null));
  mocks.calPage.mockReset();
  mocks.calPage.mockResolvedValue({ bookingInfo: { status: "ACCEPTED" }, eventType: {} });
});
afterEach(cleanup);

describe("/booking/<uid> (U41)", () => {
  it("a visit on a business's calendar: „Vaš termin“, and nothing is loaded of the page before", async () => {
    await open("visit");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Salon Lina & Maja");
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("Vaš termin");
    expect(screen.getByRole("button").textContent).toBe("Odpovej termin");
    expect(mocks.read).toHaveBeenCalledExactlyOnceWith(
      { uid: "visit", sessionUserId: null },
      expect.any(Date)
    );
    expect(mocks.calPage).not.toHaveBeenCalled();
  });

  it("in the visitor's language, not listed by search engines", async () => {
    mocks.language = "en-US,en;q=0.9";
    const { container } = await open("visit");
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("Your booking");
    expect(container.querySelector("[lang]")?.getAttribute("lang")).toBe("en");
    expect(await (await load()).generateMetadata(props("visit"))).toMatchObject({
      title: expect.stringMatching(/^Your booking: Salon Lina & Maja \| /),
      robots: { index: false, follow: false },
    });
  });

  it("somebody who is signed in is told apart by the read; without an answer the page is the one before", async () => {
    mocks.session.mockResolvedValue({ user: { id: 7 } });
    await open("other");
    expect(mocks.read).toHaveBeenCalledWith({ uid: "other", sessionUserId: 7 }, expect.any(Date));
    expect(screen.getByText("Cal page")).toBeInTheDocument();
    expect(await (await load()).generateMetadata(props("other"))).toMatchObject({ title: "Cal page" });
  });

  it("the embedded address of such a visit leads to the page itself; any other stays embedded", async () => {
    const { default: Embed } = await import("app/(booking-page-wrapper)/booking/[uid]/embed/page");
    await expect(Embed(props("visit"))).rejects.toThrow("redirect /booking/visit");
    await Embed(props("other"));
    expect(mocks.calPage).toHaveBeenCalledTimes(1);
  });
});
