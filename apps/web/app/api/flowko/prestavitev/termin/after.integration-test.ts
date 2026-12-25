// @vitest-environment node
// Flowko U42: what follows a visit the customer has moved by the link, on a real Postgres and with the real mail templates
// (the payloads are collected, nothing is sent): the reminder, the worker's Google calendar and the mails.
import { afterCustomerMove, saveCustomerMove } from "@calcom/features/flowkoBusiness/moveByCustomer";
import { saveOnlineVisit } from "@calcom/features/flowkoBusiness/onlineBooking";
import { keptGoogleBusyFor } from "@calcom/features/flowkoBusiness/onlineGoogle";
import {
  addWorker,
  at,
  iso,
  makeSalon,
  nothingInGoogle,
  openPage,
  type Person,
  type Salon,
} from "@calcom/features/flowkoBusiness/onlineSalon.fixture";
import { getTestEmails, resetTestEmails } from "@calcom/lib/testEmails";
import prisma from "@calcom/prisma";
import { dueCandidatesWhere } from "@lib/flowko/attendeeReminders";
import { beforeEach, describe, expect, it, vi } from "vitest";

const logs = vi.hoisted(() => ({ error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() }));
vi.mock("@calcom/lib/logger", () => ({ default: { getSubLogger: () => logs, ...logs } }));
const google = vi.hoisted(() => ({ sync: vi.fn() }));
vi.mock("@calcom/features/flowkoBusiness/googleStepSync", () => ({ syncBookingStepEvents: google.sync }));

const NOW = new Date("2027-02-10T05:00:00Z"); // Wed 06:00 in Ljubljana
const FRI = "2027-02-12";
const MON = "2027-02-15";

let count = 0;
let salon: Salon;
let ana: Person;

beforeEach(async () => {
  count += 1;
  salon = await makeSalon(`Zatem${count}`);
  ana = await addWorker(salon, "Ana", [{ from: "08:00", to: "16:00" }]);
  await openPage(salon);
  resetTestEmails();
  logs.error.mockReset();
  logs.warn.mockReset();
  google.sync.mockReset().mockResolvedValue(undefined);
});

type Visit = { bookingId: number; uid: string };
/** A visit booked on the page: a haircut with Ana on Friday at 13:00. */
async function online(): Promise<Visit> {
  const input = {
    slug: salon.slug,
    serviceIds: [salon.services.cut],
    workerId: ana.memberId,
    start: iso(FRI, "13:00"),
    minutes: 30,
    priceCents: null,
    formKey: crypto.randomUUID(),
    name: "Marija Novak",
    phone: "040 111 222",
    email: "marija@example.com",
    website: "",
  };
  const { bookingId } = await saveOnlineVisit(prisma, input, NOW, { googleBusy: nothingInGoogle });
  if (bookingId === null) throw new Error("fixture: not saved");
  const { uid } = await prisma.booking.findUniqueOrThrow({
    where: { id: bookingId },
    select: { uid: true },
  });
  return { bookingId, uid };
}
/** The customer's move, without what follows it. */
async function move({ uid }: Visit, from: string, to: string) {
  const asked = { uid, from, to, sessionUserId: null };
  const { moved } = await saveCustomerMove(prisma, asked, NOW, { googleBusy: nothingInGoogle });
  if (moved === null) throw new Error("fixture: not moved");
  return moved;
}
const HOME = iso(FRI, "13:00");
const AWAY = iso(MON, "10:00");

describe("after a customer has moved a visit (U42)", () => {
  it("the reminder comes a day before the new time, not before the old one, also when one was sent already", async () => {
    const visit = await online();
    await prisma.flowkoAttendeeReminder.create({
      data: { bookingId: visit.bookingId, offsetMinutes: 1440 },
    });
    await move(visit, HOME, AWAY);
    const dueADayBefore = async (start: string) => {
      const dayAhead = new Date(Date.parse(start) - 24 * 3_600_000);
      const due = await prisma.booking.findMany({
        where: dueCandidatesWhere(dayAhead),
        select: { id: true },
      });
      return due.some(({ id }) => id === visit.bookingId);
    };
    expect([await dueADayBefore(HOME), await dueADayBefore(AWAY)]).toEqual([false, true]);
  });

  it("the worker's Google calendar follows, and only then the kept answer about it is dropped", async () => {
    const moved = await move(await online(), HOME, AWAY);
    const forget = vi.spyOn(keptGoogleBusyFor, "forget");
    let finish = () => {};
    google.sync.mockReturnValue(
      new Promise<void>((resolve) => {
        finish = resolve;
      })
    );
    const after = afterCustomerMove(prisma, moved);
    await vi.waitFor(() => expect(google.sync).toHaveBeenCalledTimes(1));
    expect(google.sync.mock.calls[0].slice(0, 2)).toEqual([prisma, moved.bookingId]);
    expect(forget).not.toHaveBeenCalled();
    finish();
    await after;
    expect(forget.mock.calls).toEqual([[ana.userId]]);
    forget.mockRestore();
  });

  it("Google and a mail that fail undo nothing and are logged by their class only", async () => {
    const visit = await online();
    const moved = await move(visit, HOME, AWAY);
    google.sync.mockRejectedValue(new Error("Marija 040"));
    // Without its worker's calendar entry the mails cannot be built.
    await prisma.flowkoWorkerMirror.delete({ where: { memberId: ana.memberId } });
    await expect(afterCustomerMove(prisma, moved)).resolves.toBeUndefined();
    expect(getTestEmails()).toHaveLength(0);
    const { startTime, status } = await prisma.booking.findUniqueOrThrow({
      where: { id: visit.bookingId },
      select: { startTime: true, status: true },
    });
    expect([startTime.getTime(), status]).toEqual([at(MON, "10:00"), "ACCEPTED"]);
    expect(logs.error).toHaveBeenCalled();
    expect(JSON.stringify([logs.error.mock.calls, logs.warn.mock.calls])).not.toMatch(/marija|040|\+386/i);
  });
});
