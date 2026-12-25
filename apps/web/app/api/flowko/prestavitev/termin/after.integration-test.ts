// @vitest-environment node
// Flowko U42: what follows a visit the customer has moved by the link, on a real Postgres and with the real mail templates
// (the payloads are collected, nothing is sent): the reminder, the worker's Google calendar and the mails.
import { cancelBusinessBooking, moveBusinessBooking } from "@calcom/features/flowkoBusiness/bookingChange";
import { createBusinessBooking } from "@calcom/features/flowkoBusiness/bookingWriter";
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
const notice = vi.hoisted(() => ({ fails: false }));
vi.mock("@calcom/emails/email-manager", async (original) => {
  const real = await original<typeof import("@calcom/emails/email-manager")>();
  const send: typeof real.sendFlowkoMoveNoticeEmail = (...args) =>
    notice.fails ? Promise.reject(new Error("Marija 040")) : real.sendFlowkoMoveNoticeEmail(...args);
  return { ...real, sendFlowkoMoveNoticeEmail: send };
});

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
  notice.fails = false;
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

type Mail = {
  to: string;
  replyTo?: string;
  subject: string;
  html: string;
  text: string;
  icalEvent?: { content: string };
};
const mails = () => getTestEmails() as unknown as Mail[];
const plain = (html: string) =>
  html
    .replace(/<(style|title)[^>]*>[\s\S]*?<\/\1>/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ");
const emailOf = async (userId: number): Promise<string> =>
  (await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { email: true } })).email;
const FOR_THE_SALON = "Stranka je prestavila termin: ";
/** The mails by who they are for; the salon's is known by its subject. */
async function received() {
  const worker = await emailOf(ana.userId);
  const [all, isSalons] = [mails(), (mail: Mail) => mail.subject.startsWith(FOR_THE_SALON)];
  const sorted = {
    customer: all.filter((mail) => mail.to.includes("marija@example.com")),
    salon: all.filter(isSalons),
    worker: all.filter((mail) => mail.to === worker && !isSalons(mail)),
  };
  expect(sorted.customer.length + sorted.salon.length + sorted.worker.length).toBe(all.length);
  return sorted;
}
const howMany = async () => {
  const { customer, salon: salons, worker } = await received();
  return { customer: customer.length, salon: salons.length, worker: worker.length };
};
const setSalon = (data: { email?: string; onlineVisitEmail?: boolean }) =>
  prisma.flowkoBusiness.update({ where: { id: salon.id }, data, select: { id: true } });
const PREVIOUS = "Prejšnji termin";

describe("the mails about a move by the customer (U42)", () => {
  // Her own mails are in the language of her login.
  beforeEach(() =>
    prisma.user.update({
      where: { id: ana.userId },
      data: { locale: "sl", timeFormat: 24 },
      select: { id: true },
    })
  );

  it("the salon reads who, what, with whom and from when to when; an answer goes to the customer", async () => {
    await afterCustomerMove(prisma, await move(await online(), HOME, AWAY));
    expect(await howMany()).toEqual({ customer: 1, salon: 1, worker: 1 });
    const [mail] = (await received()).salon;
    // No business e-mail yet: the owner's login.
    expect(mail.to).toBe(await emailOf(salon.ownerUserId));
    expect(mail.replyTo).toBe("marija@example.com");
    expect(mail.subject).toBe(`${FOR_THE_SALON}Marija Novak, 12. 2. 13:00 → 15. 2. 10:00`);
    expect(mail.text.split("\n").filter(Boolean)).toEqual([
      "Stranka: Marija Novak",
      "Telefon: 040 111 222",
      "Storitve: Moško striženje",
      "Delavec: Ana",
      "Prejšnji termin: petek, 12. februar 2027, 13:00–13:30",
      "Novi termin: ponedeljek, 15. februar 2027, 10:00–10:30",
      "Termin je v koledarju že prestavljen.",
    ]);
  });

  it("it goes to the business e-mail, also with the mail for new online visits switched off", async () => {
    await setSalon({ email: "info@salon-lina.example", onlineVisitEmail: false });
    await afterCustomerMove(prisma, await move(await online(), HOME, AWAY));
    expect(await howMany()).toEqual({ customer: 1, salon: 1, worker: 1 });
    expect((await received()).salon[0].to).toBe("info@salon-lina.example");
  });

  it("the customer gets today's mail with the previous time, and the calendar entry moves along", async () => {
    const visit = await online();
    await afterCustomerMove(prisma, await move(visit, HOME, AWAY));
    const { customer, worker } = await received();
    const [mail] = customer;
    expect(plain(mail.html)).toContain("Termin je prestavljen");
    expect(plain(mail.html)).toMatch(
      /Kdaj ponedeljek, 15\. februar 2027 \| 10:00 - 10:30 \(Europe\/Ljubljana\) Prejšnji termin petek, 12\. februar 2027 \| 13:00 - 13:30 Kdo/
    );
    expect(mail.text).toContain("Prejšnji termin: 13:00 - 13:30, petek, 12. februar 2027");
    const { iCalUID } = await prisma.booking.findUniqueOrThrow({
      where: { id: visit.bookingId },
      select: { iCalUID: true },
    });
    const entry = mail.icalEvent?.content.replaceAll("\r\n ", "") ?? "";
    expect(entry).toContain(`UID:${iCalUID}`);
    expect(entry).toContain("DTSTART:20270215T090000Z");
    expect(entry).toMatch(/SEQUENCE:[1-9]/);
    // The worker's is the one of a move by reception.
    expect(plain(worker[0].html)).toContain("10:00 - 10:30");
    expect(`${worker[0].html}${worker[0].text}`).not.toContain(PREVIOUS);
  });

  it("one mail per address: only the salon's when it is the worker's too, unless that one failed", async () => {
    await setSalon({ email: (await emailOf(ana.userId)).toUpperCase() });
    const visit = await online();
    await afterCustomerMove(prisma, await move(visit, HOME, AWAY));
    expect(await howMany()).toEqual({ customer: 1, salon: 1, worker: 0 });
    resetTestEmails();
    logs.warn.mockReset();
    notice.fails = true;
    await afterCustomerMove(prisma, await move(visit, AWAY, HOME));
    expect(await howMany()).toEqual({ customer: 1, salon: 0, worker: 1 });
    expect(logs.warn.mock.calls).toEqual([
      ["flowko_move_notice_not_sent", { bookingId: visit.bookingId, error: "Error" }],
    ]);
  });

  it("two moves in a row: the salon reads both, each with its own times; the others only where the visit stands", async () => {
    const visit = await online();
    const later = iso(MON, "11:00");
    const moves = [await move(visit, HOME, AWAY), await move(visit, AWAY, later)];
    for (const moved of moves) await afterCustomerMove(prisma, moved);
    const { customer, salon: salons, worker } = await received();
    expect(salons.map(({ subject }) => subject)).toEqual([
      `${FOR_THE_SALON}Marija Novak, 12. 2. 13:00 → 15. 2. 10:00`,
      `${FOR_THE_SALON}Marija Novak, 15. 2. 10:00 → 15. 2. 11:00`,
    ]);
    expect([customer.length, worker.length]).toEqual([1, 1]);
    expect(plain(customer[0].html)).toContain("11:00 - 11:30");
    expect(plain(customer[0].html)).toContain("Prejšnji termin ponedeljek, 15. februar 2027 | 10:00 - 10:30");
    expect(plain(worker[0].html)).toContain("11:00 - 11:30");
  });

  it("the salon has moved it on since: its own mails tell the last time, the older ones stay away", async () => {
    const visit = await online();
    const moved = await move(visit, HOME, AWAY);
    const deps = { googleBusy: nothingInGoogle, syncGoogle: async () => undefined };
    const target = { bookingId: visit.bookingId, start: new Date(iso(MON, "14:00")), confirmOverride: false };
    await moveBusinessBooking(prisma, salon.ownerUserId, target, NOW, deps);
    await afterCustomerMove(prisma, moved);
    expect(await howMany()).toEqual({ customer: 1, salon: 1, worker: 1 });
    expect(plain((await received()).customer[0].html)).toContain("14:00 - 14:30");
  });

  it("cancelled since: no mail about the move after it, except to the salon", async () => {
    const visit = await online();
    const moved = await move(visit, HOME, AWAY);
    const deps = { syncGoogle: async () => undefined };
    await cancelBusinessBooking(prisma, salon.ownerUserId, { bookingId: visit.bookingId }, NOW, deps);
    const before = await howMany();
    await afterCustomerMove(prisma, moved);
    expect(await howMany()).toEqual({ ...before, salon: before.salon + 1 });
  });

  it("when the salon moves the visit, nobody reads a previous time and the salon gets no mail", async () => {
    const visit = await online();
    const deps = { googleBusy: nothingInGoogle, syncGoogle: async () => undefined };
    const target = { bookingId: visit.bookingId, start: new Date(AWAY), confirmOverride: false };
    await moveBusinessBooking(prisma, salon.ownerUserId, target, NOW, deps);
    expect(await howMany()).toEqual({ customer: 1, salon: 0, worker: 1 });
    expect(mails().some(({ html, text }) => `${html}${text}`.includes(PREVIOUS))).toBe(false);
  });

  it("a customer known by phone only: the salon still gets its mail, without an address to answer to", async () => {
    const visit = await createBusinessBooking(
      prisma,
      salon.ownerUserId,
      {
        workerMemberId: ana.memberId,
        serviceIds: [salon.services.cut],
        start: new Date(HOME),
        customer: { name: "Marija Novak", phone: "040 111 222" },
        confirmOverride: false,
      },
      NOW,
      { googleBusy: nothingInGoogle, sendMails: false, syncGoogle: async () => undefined }
    );
    if (visit.status !== "created") throw new Error("fixture: not created");
    await afterCustomerMove(prisma, await move(visit, HOME, AWAY));
    const salons = mails().filter(({ subject }) => subject.startsWith(FOR_THE_SALON));
    expect(salons).toHaveLength(1);
    expect(salons[0]).not.toHaveProperty("replyTo");
  });
});
