// Flowko U40: every place that offers Cal's own screens (event types, availability, out of office), with the server's
// answer (viewer.flowko.business.me) supplied and the real hooks: the menu, the phone's bar and „more“ list, the user
// menu, the settings menu and the quick search. Open screens are offered as before; for the owner of a team none of
// them, and nobody sees them before the answer is there.
import { act, render, screen } from "@testing-library/react";
import { useKBar } from "kbar";
import React, { useEffect } from "react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { useTabs } from "app/(use-page-wrapper)/settings/(settings-layout)/SettingsLayoutAppDirClient";
import { KBarContent, KBarRoot } from "./Kbar";
import { MobileNavigationContainer, MobileNavigationMoreItems, Navigation } from "./navigation/Navigation";
import { UserDropdown } from "./user-dropdown/UserDropdown";

const mockMe = vi.fn();
const mockEventTypes = vi.fn();
vi.mock("@calcom/trpc/react", () => ({
  trpc: {
    useUtils: () => ({}),
    viewer: {
      me: { get: { useQuery: () => ({ data: { name: "Olga", avatarUrl: null } }) } },
      flowko: { business: { me: { useQuery: () => mockMe() } } },
      eventTypes: {
        getEventTypesFromGroup: { useInfiniteQuery: (...args: unknown[]) => mockEventTypes(...args) },
      },
      bookings: { get: { useQuery: () => ({ data: undefined }) } },
    },
  },
}));
vi.mock("@calcom/trpc/react/hooks/useMeQuery", () => ({
  default: () => ({
    data: { username: "olga", name: "Olga", avatarUrl: null, avatar: null },
    isPending: false,
  }),
}));
vi.mock("next-auth/react", () => ({
  signOut: vi.fn(),
  useSession: () => ({ status: "authenticated", data: { user: { id: 2, role: "USER", username: "olga" } } }),
}));
vi.mock("next/navigation", () => ({
  usePathname: () => "/koledar",
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock("@calcom/embed-core/embed-iframe", () => ({ useIsEmbed: () => false }));
vi.mock("@calcom/lib/hooks/useIsStandalone", () => ({ useIsStandalone: () => false }));
vi.mock("@calcom/lib/hooks/useLocale", () => ({
  useLocale: () => ({ t: (key: string) => key, i18n: { language: "sl" }, isLocaleReady: true }),
}));
vi.mock("@calcom/app-store/appStoreMetaData", () => ({ appStoreMetadata: {} }));
vi.mock("../bookings/components/UnconfirmedBookingBadge", () => ({ default: () => null }));
vi.mock("./navigation/useShouldDisplayNavigationItem", () => ({
  useShouldDisplayNavigationItem: () => true,
}));
vi.mock("~/shell/Shell", () => ({ default: () => null }));
vi.mock("@calcom/ui/components/avatar", () => ({ Avatar: () => <div /> }));
vi.mock("@calcom/ui/components/tooltip", () => ({
  Tooltip: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock("@coss/ui/components/menu", () => {
  const passthrough = ({ children }: { children: React.ReactNode }) => <div>{children}</div>;
  const item = ({ children, render: as }: { children: React.ReactNode; render?: React.ReactElement }) =>
    as ? React.cloneElement(as, {}, children) : <div>{children}</div>;
  return {
    Menu: passthrough,
    MenuTrigger: item,
    MenuPopup: passthrough,
    MenuItem: item,
    MenuSeparator: () => <hr />,
    MenuSub: passthrough,
    MenuSubTrigger: passthrough,
    MenuSubPopup: passthrough,
  };
});

const member = (role: string, hidesCalScreens: boolean) => ({
  data: { businessId: 9, businessName: "Salon", businessSlug: "salon", memberId: 1, role, hidesCalScreens },
});
const LOADING = { data: undefined, isPending: true };
const TEAM_OWNER = member("OWNER", true);
const OWNER_ALONE = member("OWNER", false);
const NO_BUSINESS = { data: null };

const hrefsOf = (ui: React.ReactElement): string[] => {
  const { container, unmount } = render(ui);
  const hrefs = Array.from(container.querySelectorAll("a[href]")).map((a) => a.getAttribute("href") ?? "");
  unmount();
  return hrefs;
};

function SettingsMenu(): JSX.Element {
  const tabs = useTabs({ isDelegationCredentialEnabled: false, isPbacEnabled: false });
  return (
    <>
      {tabs
        .flatMap((tab) => tab.children ?? [])
        .map((child) => (
          <a key={child.name} href={child.href}>
            {child.name}
          </a>
        ))}
    </>
  );
}

// kbar's animator calls element.animate, which jsdom does not have
beforeAll(() => {
  Object.defineProperty(Element.prototype, "animate", {
    configurable: true,
    value: () => ({ cancel: () => undefined, finish: () => undefined, onfinish: null }),
  });
});
function OpenPalette(): null {
  const { query } = useKBar();
  useEffect(() => {
    query.toggle();
  }, [query]);
  return null;
}
function ActionIds(): JSX.Element {
  const { actions } = useKBar((state) => ({ actions: state.actions }));
  return <div data-testid="action-ids">{Object.keys(actions).join(",")}</div>;
}
const palette = (): JSX.Element => (
  <KBarRoot>
    <OpenPalette />
    <ActionIds />
    <KBarContent />
  </KBarRoot>
);
const quickSearch = (): string[] => screen.getByTestId("action-ids").textContent?.split(",") ?? [];
const CAL_ACTIONS = ["event-types", "schedule", "event-type-7"];
const calActions = (): string[] => quickSearch().filter((id) => CAL_ACTIONS.includes(id));

/** Every address the menus offer that belongs to one of Cal's screens. */
const calScreensOffered = (): string[] =>
  [
    ...hrefsOf(<Navigation />),
    ...hrefsOf(<MobileNavigationContainer />),
    ...hrefsOf(<MobileNavigationMoreItems />),
    ...hrefsOf(<UserDropdown />),
    ...hrefsOf(<SettingsMenu />),
  ].filter((href) => /event-types|availability|out-of-office/.test(href));

beforeEach(() => {
  vi.clearAllMocks();
  // the pages of an earlier query stay in the browser's cache, whoever asks
  mockEventTypes.mockReturnValue({ data: { pages: [{ eventTypes: [{ id: 7, title: "Posvet" }] }] } });
});

describe("the menus and Cal's screens (U40)", () => {
  it.each([
    ["the owner of a team", TEAM_OWNER],
    ["a worker", member("WORKER", true)],
    ["reception", member("STAFF", true)],
    ["anybody while the answer loads", LOADING],
  ])("offer none of them to %s", (_name, answer) => {
    mockMe.mockReturnValue(answer);
    expect(calScreensOffered()).toEqual([]);
  });

  it.each([
    ["an owner who works alone", OWNER_ALONE],
    ["a user in no business", NO_BUSINESS],
  ])("offer all of them to %s", (_name, answer) => {
    mockMe.mockReturnValue(answer);
    expect(calScreensOffered()).toEqual([
      "/event-types", // the menu
      "/availability",
      "/event-types", // the phone's bar
      "/availability",
      "/settings/my-account/out-of-office", // the user menu
      "/settings/my-account/out-of-office", // the settings menu
    ]);
  });

  it("the owner of a team keeps the calendar, the bookings, the business and the account's settings", () => {
    mockMe.mockReturnValue(TEAM_OWNER);
    expect(hrefsOf(<Navigation />)).toEqual(expect.arrayContaining(["/koledar", "/bookings/upcoming"]));
    expect(hrefsOf(<SettingsMenu />)).toEqual(
      expect.arrayContaining([
        "/settings/podjetje/profil",
        "/settings/podjetje/storitve",
        "/settings/podjetje/delavci",
        "/settings/my-account/profile",
        "/settings/my-account/general",
        "/settings/my-account/calendars",
      ])
    );
  });
});

describe("the quick search and Cal's screens (U40)", () => {
  it.each([
    ["the owner of a team", TEAM_OWNER],
    ["a worker", member("WORKER", true)],
    ["anybody while the answer loads", LOADING],
  ])("offers neither the screens nor the event types to %s, and does not ask for them", (_name, answer) => {
    mockMe.mockReturnValue(answer);
    render(palette());
    expect(quickSearch()).toContain("upcoming-bookings");
    expect(calActions()).toEqual([]);
    expect(mockEventTypes.mock.calls.at(-1)?.[1]).toMatchObject({ enabled: false });
  });

  it.each([
    ["an owner who works alone", OWNER_ALONE],
    ["a user in no business", NO_BUSINESS],
  ])("offers both to %s", (_name, answer) => {
    mockMe.mockReturnValue(answer);
    render(palette());
    expect(calActions().sort()).toEqual([...CAL_ACTIONS].sort());
  });

  it("drops them when a second worker makes the business a team", () => {
    mockMe.mockReturnValue(OWNER_ALONE);
    const { rerender } = render(palette());
    expect(calActions()).toHaveLength(3);

    mockMe.mockReturnValue(TEAM_OWNER);
    act(() => rerender(palette()));
    expect(calActions()).toEqual([]);
  });
});
