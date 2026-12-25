// Flowko U40: where a booking is written in the owner's calendar. The account's own choice (Settings, Calendars) stays
// with the owner of a team; the choice of one event type belongs to Cal's screens, which are closed there.
import prismaMock from "@calcom/testing/lib/__mocks__/prismaMock";
import { getUsersCredentialsIncludeServiceAccountKey } from "@calcom/app-store/delegationCredential";
import { getConnectedCalendars } from "@calcom/features/calendars/lib/CalendarManager";
import { DestinationCalendarRepository } from "@calcom/features/calendars/repositories/DestinationCalendarRepository";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { setDestinationCalendarHandler } from "./setDestinationCalendar.handler";

vi.mock("@calcom/features/calendars/lib/CalendarManager", () => ({
  getConnectedCalendars: vi.fn(),
  getCalendarCredentials: vi.fn((credentials: unknown) => credentials),
}));
vi.mock("@calcom/app-store/delegationCredential", () => ({
  getUsersCredentialsIncludeServiceAccountKey: vi.fn(),
}));
vi.mock("@calcom/features/calendars/repositories/DestinationCalendarRepository", () => ({
  DestinationCalendarRepository: { upsert: vi.fn() },
}));

const OLGA = 12;
const EVENT_TYPE_ID = 40;
const CALENDAR = { integration: "google_calendar", externalId: "olga@example.com" };
const ctx = { user: { id: OLGA, email: "olga@example.com", userLevelSelectedCalendars: [] } };

function olgaOwns(otherActiveWorkers: { id: number }[]) {
  prismaMock.flowkoBusinessMember.findUnique.mockResolvedValue({
    role: "OWNER",
    business: { slug: "salon-test", members: otherActiveWorkers },
  } as never);
}

describe("setDestinationCalendar for a business owner (U40)", () => {
  beforeEach(() => {
    vi.mocked(DestinationCalendarRepository.upsert).mockReset();
    vi.mocked(getUsersCredentialsIncludeServiceAccountKey).mockResolvedValue([] as never);
    vi.mocked(getConnectedCalendars).mockResolvedValue({
      connectedCalendars: [
        {
          calendars: [
            { ...CALENDAR, readOnly: false, primary: true, email: "olga@example.com", credentialId: 7 },
          ],
        },
      ],
    } as never);
    prismaMock.eventType.findFirst.mockResolvedValue({ id: EVENT_TYPE_ID } as never);
  });

  it("the owner of a team chooses the account's calendar", async () => {
    olgaOwns([{ id: 5 }]);

    await setDestinationCalendarHandler({ ctx, input: CALENDAR });

    expect(DestinationCalendarRepository.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: OLGA } })
    );
  });

  it("the owner of a team is refused the calendar of one event type", async () => {
    olgaOwns([{ id: 5 }]);

    await expect(
      setDestinationCalendarHandler({ ctx, input: { ...CALENDAR, eventTypeId: EVENT_TYPE_ID } })
    ).rejects.toMatchObject({ code: "FORBIDDEN", message: "flowko_cal_screen" });

    expect(DestinationCalendarRepository.upsert).not.toHaveBeenCalled();
  });

  it("an owner who works alone chooses it as before", async () => {
    olgaOwns([]);

    await setDestinationCalendarHandler({ ctx, input: { ...CALENDAR, eventTypeId: EVENT_TYPE_ID } });

    expect(DestinationCalendarRepository.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ where: { eventTypeId: EVENT_TYPE_ID } })
    );
  });
});
