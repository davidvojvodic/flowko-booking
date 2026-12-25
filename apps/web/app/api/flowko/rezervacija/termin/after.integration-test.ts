// @vitest-environment node
// Flowko U41: what follows a visit booked on the page, on a real Postgres and with the real mail templates (the
// payloads are collected, nothing is sent): the customer's confirmation, the salon's and the worker's mail, the reminder.
import {
  sendBusinessBookingCreated,
  sendBusinessBookingMoved,
} from "@calcom/features/flowkoBusiness/bookingMail";
import { createBusinessBooking } from "@calcom/features/flowkoBusiness/bookingWriter";
import { afterOnlineVisit, saveOnlineVisit } from "@calcom/features/flowkoBusiness/onlineBooking";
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
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const logs = vi.hoisted(() => ({ error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() }));
vi.mock("@calcom/lib/logger", () => ({ default: { getSubLogger: () => logs, ...logs } }));
const notice = vi.hoisted(() => ({ fails: false }));
vi.mock("@calcom/emails/email-manager", async (original) => {
  const real = await original<typeof import("@calcom/emails/email-manager")>();
  const send: typeof real.sendFlowkoOnlineNoticeEmail = (...args) =>
    notice.fails ? Promise.reject(new Error("Marija 040")) : real.sendFlowkoOnlineNoticeEmail(...args);
  return { ...real, sendFlowkoOnlineNoticeEmail: send };
});

const NOW = new Date("2027-02-10T05:00:00Z"); // Wed 06:00 in Ljubljana
const THU = "2027-02-11";
const FREE = "Rezervacija je brezplačna in vas ne zavezuje. Storitev plačate ob obisku.";
/** Flowko U42: „odpoveste“ alone once the visit is past the deadline. */
const ask = (time: string, what = "prestavite ali odpoveste") =>
  `Če ne morete priti, vas prosimo, da termin ${what} vsaj ${time} prej.`;

let count = 0;
let salon: Salon;
let ana: Person;

beforeEach(async () => {
  // Flowko U42: what a mail offers depends on the moment it is sent
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  count += 1;
  salon = await makeSalon(`Potem${count}`);
  ana = await addWorker(salon, "Ana", [{ from: "08:00", to: "16:00" }]);
  await openPage(salon);
  resetTestEmails();
  logs.error.mockReset();
  logs.warn.mockReset();
});
afterEach(() => {
  vi.useRealTimers();
});

const bookOnline = async (time: string, workerId: number | null = null): Promise<number> => {
  const { bookingId } = await saveOnlineVisit(
    prisma,
    {
      slug: salon.slug,
      serviceIds: [salon.services.cut],
      workerId,
      start: iso(THU, time),
      minutes: 30,
      priceCents: null,
      formKey: crypto.randomUUID(),
      name: "Marija Novak",
      phone: "040 111 222",
      email: "marija@example.com",
      website: "",
    },
    NOW,
    { googleBusy: nothingInGoogle }
  );
  if (bookingId === null) throw new Error("fixture: not saved");
  return bookingId;
};
const plain = (html: string) =>
  html
    .replace(/<(style|title)[^>]*>[\s\S]*?<\/\1>/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ");
type Mail = { to: string; replyTo?: string; subject: string; html: string; text: string };
const mails = () => getTestEmails() as unknown as Mail[];
const mailTo = (address: string) => {
  const found = mails().filter((mail) => mail.to.includes(address));
  if (found.length !== 1) throw new Error(`${found.length} mails to ${address}`);
  return found[0];
};

const emailOf = async (userId: number): Promise<string> =>
  (await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { email: true } })).email;
const SUBJECT = "Nova spletna rezervacija: Moško striženje, četrtek, 11. februar, 09:00";
/** How many mails went to whom; the salon's is known by its subject. */
const receivers = async () => {
  const [all, worker] = [mails(), await emailOf(ana.userId)];
  const count = {
    customer: all.filter((mail) => mail.to.includes("marija@example.com")).length,
    salon: all.filter((mail) => mail.subject === SUBJECT).length,
    worker: all.filter((mail) => mail.to === worker && mail.subject !== SUBJECT).length,
  };
  expect(count.customer + count.salon + count.worker).toBe(all.length);
  return count;
};
const setSalon = (data: { email?: string; onlineVisitEmail?: boolean }) =>
  prisma.flowkoBusiness.update({ where: { id: salon.id }, data, select: { id: true } });

describe("the salon's mail for a visit booked on the page", () => {
  it("goes to the owner's login as long as there is no business e-mail; the worker's stays", async () => {
    await afterOnlineVisit(prisma, await bookOnline("09:00"));
    expect(await receivers()).toEqual({ customer: 1, salon: 1, worker: 1 });
    const mail = mailTo(await emailOf(salon.ownerUserId));
    expect(mail.replyTo).toBe("marija@example.com");
    expect(mail.text.split("\n").filter(Boolean)).toEqual([
      "Stranka: Marija Novak",
      "Telefon: 040 111 222",
      "Storitve: Moško striženje",
      "Delavec: Ana",
      "Termin: četrtek, 11. februar 2027, 09:00–09:30",
      "Termin je že v koledarju.",
    ]);
  });

  it("goes to the business e-mail and then not to the owner", async () => {
    await setSalon({ email: "info@salon-lina.example" });
    await afterOnlineVisit(prisma, await bookOnline("09:00"));
    expect(await receivers()).toEqual({ customer: 1, salon: 1, worker: 1 });
    expect(mailTo("info@salon-lina.example").subject).toBe(SUBJECT);
  });

  it("the owner's switch turns only this one off", async () => {
    await setSalon({ onlineVisitEmail: false });
    await afterOnlineVisit(prisma, await bookOnline("09:00"));
    expect(await receivers()).toEqual({ customer: 1, salon: 0, worker: 1 });
  });

  it("one mail per address: only the salon's when it is the worker's too, however it is written", async () => {
    await setSalon({ email: (await emailOf(ana.userId)).toUpperCase() });
    await afterOnlineVisit(prisma, await bookOnline("09:00"));
    expect(await receivers()).toEqual({ customer: 1, salon: 1, worker: 0 });
  });

  it("the same address and the switch off: the worker's own mail stays", async () => {
    await setSalon({ email: await emailOf(ana.userId), onlineVisitEmail: false });
    await afterOnlineVisit(prisma, await bookOnline("09:00"));
    expect(await receivers()).toEqual({ customer: 1, salon: 0, worker: 1 });
  });

  it("none to a locked owner and none to an address that is only a placeholder", async () => {
    const setOwner = (data: { locked: boolean; email?: string }) =>
      prisma.user.update({ where: { id: salon.ownerUserId }, data, select: { id: true } });
    await setOwner({ locked: true });
    const bookingId = await bookOnline("09:00");
    await afterOnlineVisit(prisma, bookingId);
    expect(await receivers()).toEqual({ customer: 1, salon: 0, worker: 1 });
    expect(logs.warn).toHaveBeenCalledWith("flowko_online_notice_not_sent", {
      bookingId,
      outcome: "no_recipient",
    });
    await setOwner({ locked: false, email: `olga-${salon.id}@Flowko.invalid` });
    resetTestEmails();
    await afterOnlineVisit(prisma, await bookOnline("10:00"));
    expect(await receivers()).toEqual({ customer: 1, salon: 0, worker: 1 });
  });
});

describe("after a visit booked on the page", () => {
  it("the customer gets the confirmation with the two sentences, which speak of moving too (U42), and the link", async () => {
    const bookingId = await bookOnline("09:00");
    expect(mails()).toHaveLength(0);
    await afterOnlineVisit(prisma, bookingId);
    const { uid } = await prisma.booking.findUniqueOrThrow({
      where: { id: bookingId },
      select: { uid: true },
    });
    const { html, text } = mailTo("marija@example.com");
    const sentences = `${FREE} ${ask("24 ur")}`;
    expect(plain(html)).toContain("Termin je rezerviran");
    expect(plain(html)).toContain(sentences);
    expect(plain(html).split(FREE)).toHaveLength(2);
    expect(text).toContain(sentences);
    expect(html).toContain(uid);
    const others = mails().filter((mail) => !mail.to.includes("marija@example.com"));
    expect(others).toHaveLength(2);
    for (const mail of others) expect(plain(mail.html) + mail.text).not.toContain("brezplačna");
  });

  it.each([
    [2, ask("2 uri")],
    [12, ask("12 ur")],
    [48, ask("48 ur", "odpoveste")], // the visit is 27 hours away
  ])("the hours are the salon's own: %i", async (selfCancelHours, sentence) => {
    await prisma.flowkoBusiness.update({ where: { id: salon.id }, data: { selfCancelHours } });
    await afterOnlineVisit(prisma, await bookOnline("09:00"));
    expect(plain(mailTo("marija@example.com").html)).toContain(sentence);
  });

  it("a visit made by staff and the mail of a moved visit do not have the two sentences", async () => {
    const online = await bookOnline("09:00");
    await sendBusinessBookingMoved(online);
    const staff = await createBusinessBooking(
      prisma,
      salon.ownerUserId,
      {
        workerMemberId: ana.memberId,
        serviceIds: [salon.services.cut],
        start: new Date(at(THU, "11:00")),
        customer: { name: "Stranka salona", email: "salon@example.com" },
        confirmOverride: false,
      },
      NOW,
      { googleBusy: nothingInGoogle, sendMails: false, syncGoogle: async () => undefined }
    );
    if (staff.status !== "created") throw new Error("fixture: not created");
    await sendBusinessBookingCreated(staff.bookingId);
    expect(mails().length).toBeGreaterThanOrEqual(4);
    for (const mail of mails()) expect(plain(mail.html) + mail.text).not.toContain("brezplačna");
  });

  it("a mail that fails undoes nothing and is logged by its class only", async () => {
    const bookingId = await bookOnline("09:00");
    // Without its worker's calendar entry the mail cannot be built.
    await prisma.flowkoWorkerMirror.delete({ where: { memberId: ana.memberId } });
    await expect(afterOnlineVisit(prisma, bookingId)).resolves.toBeUndefined();
    expect(mails()).toHaveLength(0);
    expect(await prisma.booking.count({ where: { id: bookingId, status: "ACCEPTED" } })).toBe(1);
    expect(logs.error).toHaveBeenCalled();
    expect(JSON.stringify(logs.error.mock.calls)).not.toMatch(/marija|040|\+386/i);
  });

  it("a mail to the salon that fails takes nothing from the customer and the worker", async () => {
    const bookingId = await bookOnline("09:00");
    const read = vi
      .spyOn(prisma.flowkoBusinessMember, "findFirst")
      .mockRejectedValue(new Error("Marija 040"));
    await afterOnlineVisit(prisma, bookingId);
    read.mockRestore();
    expect(await receivers()).toEqual({ customer: 1, salon: 0, worker: 1 });
    expect(logs.warn).toHaveBeenCalledWith("flowko_online_notice_not_sent", { bookingId, error: "Error" });
  });

  it("the same address and the salon's mail fails: the worker's own goes there instead", async () => {
    await setSalon({ email: await emailOf(ana.userId) });
    const bookingId = await bookOnline("09:00");
    notice.fails = true;
    await afterOnlineVisit(prisma, bookingId);
    notice.fails = false;
    expect(await receivers()).toEqual({ customer: 1, salon: 0, worker: 1 });
  });

  it("the reminder a day ahead picks it like a visit made by staff", async () => {
    const bookingId = await bookOnline("09:00");
    const dayAhead = new Date(at(THU, "09:00") - 24 * 3_600_000);
    const due = await prisma.booking.findMany({ where: dueCandidatesWhere(dayAhead), select: { id: true } });
    expect(due.map(({ id }) => id)).toContain(bookingId);
  });
});
