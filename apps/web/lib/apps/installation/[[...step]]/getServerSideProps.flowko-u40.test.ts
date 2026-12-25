// Flowko U40: the last step of installing an app picks event types for it. It is part of Cal's own screens: while they
// are closed the installation ends on the list of installed apps, as for an app that has nothing to do there.
import type { GetServerSidePropsContext } from "next";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getServerSideProps } from "./getServerSideProps";

const OLGA = 12;
const mocks = vi.hoisted(() => ({ member: vi.fn() }));
vi.mock("@calcom/prisma", () => {
  const prisma = {
    app: { findUnique: async () => ({ slug: "zoom", enabled: true, dirName: "zoomvideo" }) },
    credential: { findMany: async () => [{ id: 3, userId: 12, teamId: null }] },
    user: {
      findUnique: async () => ({ id: 12, username: "olga", name: "Olga", avatarUrl: null, eventTypes: [] }),
    },
    destinationCalendar: { findFirst: async () => null },
    flowkoBusinessMember: { findUnique: mocks.member },
  };
  return { default: prisma, prisma };
});
vi.mock("@calcom/features/auth/lib/getServerSession", () => ({
  getServerSession: async () => ({ user: { id: OLGA } }),
}));
vi.mock("@calcom/features/users/repositories/UserRepository", () => ({
  UserRepository: class {
    getUserAdminTeams = async () => ({ id: 12, username: "olga", name: "Olga", avatarUrl: null, teams: [] });
  },
}));

const open = (step: string) =>
  getServerSideProps({
    query: { slug: "zoom" },
    params: { step: [step] },
    req: {},
  } as unknown as GetServerSidePropsContext);
const olgaOwns = (activeWorkers: { id: number }[]) =>
  mocks.member.mockResolvedValue({ role: "OWNER", business: { slug: "salon", members: activeWorkers } });

describe("installing an app: the step with the event types (U40)", () => {
  beforeEach(() => vi.clearAllMocks());

  it("the owner of a team ends on the list of installed apps", async () => {
    olgaOwns([{ id: 5 }]);
    expect(await open("event-types")).toEqual({
      redirect: { permanent: false, destination: "/apps/installed/conferencing?hl=zoom" },
    });
    // the first step no longer announces it either, so Zoom's sign-in does not come back to it
    expect(await open("accounts")).toMatchObject({ props: { step: "accounts", showEventTypesStep: false } });
  });

  it.each([
    ["an owner who works alone", () => olgaOwns([])],
    ["a user in no business", () => mocks.member.mockResolvedValue(null)],
  ])("%s gets it as before", async (_name, given) => {
    given();
    expect(await open("event-types")).toMatchObject({
      props: { step: "event-types", showEventTypesStep: true },
    });
    expect(await open("accounts")).toMatchObject({ props: { step: "accounts", showEventTypesStep: true } });
  });
});
