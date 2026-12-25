// Flowko U40: Cal's set-up wizard (/getting-started, any step) also has the working hours. Somebody whose Cal screens
// are closed goes to the desk from there once the set-up is done; before that they stay, because the shell sends
// everybody with an unfinished set-up to this page. This file lives outside apps/web/app on purpose, like
// call-page.test.tsx. The rule itself is calScreensPage.test.ts.
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ closed: false, completedOnboarding: true }));

vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({}) }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`);
  },
}));
vi.mock("@lib/buildLegacyCtx", () => ({ buildLegacyRequest: () => ({}) }));
vi.mock("@calcom/features/auth/lib/getServerSession", () => ({
  getServerSession: async () => ({ user: { id: 7 } }),
}));
vi.mock("@calcom/features/users/repositories/UserRepository", () => ({
  UserRepository: class {
    findUserTeams = async () => ({ teams: [] });
  },
}));
vi.mock("@calcom/prisma", () => ({ default: {}, prisma: {} }));
vi.mock("@calcom/trpc/server/routers/viewer/me/_router", () => ({ meRouter: {} }));
vi.mock("app/_trpc/context", () => ({
  createRouterCaller: async () => ({
    get: async () => ({ id: 7, completedOnboarding: mocks.completedOnboarding }),
  }),
}));
vi.mock("app/_utils", () => ({ _generateMetadata: vi.fn() }));
vi.mock("~/getting-started/[[...step]]/onboarding-view", () => ({ default: () => null }));
vi.mock("@calcom/features/flowkoBusiness/mirror", () => ({
  calScreensClosedFor: async (_db: unknown, userId: number) =>
    mocks.closed && userId === 7 ? { businessSlug: "salon-a" } : null,
}));

async function open(step: string) {
  const { default: Page } = await import("app/(use-page-wrapper)/getting-started/[[...step]]/page");
  return Page({ params: Promise.resolve({ step: [step] }), searchParams: Promise.resolve({}) });
}

describe("/getting-started (Flowko U40)", () => {
  beforeEach(() => {
    mocks.closed = false;
    mocks.completedOnboarding = true;
  });

  it.each([
    "setup-availability",
    "user-settings",
  ])("%s leads to the desk when the screens are closed", async (step) => {
    mocks.closed = true;
    await expect(open(step)).rejects.toThrow("NEXT_REDIRECT /koledar");
  });

  it("stays for somebody whose set-up is not finished", async () => {
    mocks.closed = true;
    mocks.completedOnboarding = false;
    await expect(open("user-settings")).resolves.toBeTruthy();
  });

  it("stays for an owner who works alone and a user in no business", async () => {
    await expect(open("setup-availability")).resolves.toBeTruthy();
  });
});
