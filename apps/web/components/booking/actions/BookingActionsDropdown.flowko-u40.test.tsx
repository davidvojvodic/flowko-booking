// Flowko U40: the actions menu of a visit (the bookings list and the details sheet share it). For a person who is booked
// only through the business a visit from before offers no „move“ and no „ask for a new time“, and not for a moment while
// the answer (viewer.flowko.business.me) is on its way; everything else stays. An owner who works alone has them all.
import { BookingStatus } from "@calcom/prisma/enums";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BookingItemProps } from "../types";
import { BookingActionsDropdown } from "./BookingActionsDropdown";
import { BookingActionsStoreProvider } from "./BookingActionsStoreProvider";

const mockMe = vi.fn();
const mutation = vi.hoisted(() => () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false }));
vi.mock("@calcom/trpc/react", () => ({
  trpc: {
    useUtils: () => ({}),
    viewer: {
      flowko: { business: { me: { useQuery: () => mockMe() } } },
      loggedInViewerRouter: { markNoShow: { useMutation: mutation } },
      bookings: { editLocation: { useMutation: mutation }, confirm: { useMutation: mutation } },
    },
  },
}));
vi.mock("@calcom/lib/hooks/useLocale", () => ({
  useLocale: () => ({ t: (key: string) => key, i18n: { language: "sl" } }),
}));
vi.mock("@components/dialog/AddGuestsDialog", () => ({ AddGuestsDialog: () => null }));
vi.mock("@components/dialog/CancelBookingDialog", () => ({ CancelBookingDialog: () => null }));
vi.mock("@components/dialog/ChargeCardDialog", () => ({ ChargeCardDialog: () => null }));
vi.mock("@components/dialog/EditLocationDialog", () => ({ EditLocationDialog: () => null }));
vi.mock("@components/dialog/ReassignDialog", () => ({ ReassignDialog: () => null }));
vi.mock("@components/dialog/RejectionReasonDialog", () => ({ RejectionReasonDialog: () => null }));
vi.mock("@components/dialog/ReportBookingDialog", () => ({ ReportBookingDialog: () => null }));
vi.mock("@components/dialog/RescheduleDialog", () => ({ RescheduleDialog: () => null }));
vi.mock("@components/dialog/WrongAssignmentDialog", () => ({ WrongAssignmentDialog: () => null }));

const OLGA = 7;
const MOVING = ["reschedule", "reschedule_request"];
const OTHERS = ["change_location", "add_members", "no_show", "report", "cancel"];

function visit(hostId: number): BookingItemProps {
  const start = Date.now() + 24 * 60 * 60 * 1000;
  return {
    id: 1,
    uid: "visit",
    title: "Posvet",
    status: BookingStatus.ACCEPTED,
    startTime: new Date(start).toISOString(),
    endTime: new Date(start + 30 * 60 * 1000).toISOString(),
    recurringEventId: null,
    fromReschedule: null,
    listingStatus: "upcoming",
    location: "Ljubljana",
    paid: false,
    payment: [],
    report: null,
    seatsReferences: [],
    attendees: [{ id: 1, name: "Ana", email: "ana@example.com", noShow: false, phoneNumber: null }],
    user: { id: hostId, name: "Olga" },
    loggedInUser: { userId: OLGA, userEmail: "olga@example.com" },
    eventType: { id: 1, metadata: null, disableGuests: false },
  } as unknown as BookingItemProps;
}

async function openMenu(context: "list" | "details", hostId = OLGA): Promise<string[]> {
  render(
    <BookingActionsStoreProvider>
      <BookingActionsDropdown booking={visit(hostId)} context={context} />
    </BookingActionsStoreProvider>
  );
  await userEvent.setup().click(screen.getByTestId("booking-actions-dropdown"));
  return [...MOVING, ...OTHERS].filter((id) => screen.queryByTestId(id));
}

const member = (role: string, hidesCalScreens: boolean) => ({ data: { role, hidesCalScreens } });

describe("the actions of a visit from before the team (Flowko U40)", () => {
  afterEach(() => cleanup());

  describe.each(["list", "details"] as const)("in the %s", (context) => {
    it.each([
      ["the owner of a team", member("OWNER", true)],
      ["a worker", member("WORKER", true)],
      ["anyone before the answer is there", { data: undefined }],
    ])("%s is offered neither moving nor asking for a new time, and everything else", async (_name, me) => {
      mockMe.mockReturnValue(me);
      expect(await openMenu(context)).toEqual(OTHERS);
    });

    it.each([
      ["an owner who works alone", member("OWNER", false)],
      ["a user in no business", { data: null }],
    ])("%s is offered everything", async (_name, me) => {
      mockMe.mockReturnValue(me);
      expect(await openMenu(context)).toEqual([...MOVING, ...OTHERS]);
    });
  });

  it("a visit at somebody else's, which the owner of a team only attends, can still be moved", async () => {
    mockMe.mockReturnValue(member("OWNER", true));
    expect(await openMenu("list", 99)).toEqual(expect.arrayContaining(MOVING));
  });
});
