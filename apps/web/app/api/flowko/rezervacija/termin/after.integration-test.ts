// @vitest-environment node
// Flowko U41: what follows a visit booked on the page, on a real Postgres and with the real mail templates (the
// payloads are collected, nothing is sent): the customer's confirmation, the worker's mail, the reminder.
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
import { beforeEach, describe, expect, it, vi } from "vitest";

const logs = vi.hoisted(() => ({ error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() }));
vi.mock("@calcom/lib/logger", () => ({ default: { getSubLogger: () => logs, ...logs } }));

const NOW = new Date("2027-02-10T05:00:00Z"); // Wed 06:00 in Ljubljana
const THU = "2027-02-11";
const FREE = "Rezervacija je brezplačna in vas ne zavezuje. Storitev plačate ob obisku.";
const cancelAsk = (time: string) => `Če ne morete priti, vas prosimo, da termin odpoveste vsaj ${time} prej.`;

let count = 0;
let salon: Salon;
let ana: Person;

beforeEach(async () => {
  count += 1;
  salon = await makeSalon(`Potem${count}`);
  ana = await addWorker(salon, "Ana", [{ from: "08:00", to: "16:00" }]);
  await openPage(salon);
  resetTestEmails();
  logs.error.mockReset();
});

const bookOnline = async (time: string): Promise<number> => {
  const { bookingId } = await saveOnlineVisit(
    prisma,
    {
      slug: salon.slug,
      serviceIds: [salon.services.cut],
      workerId: null,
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
type Mail = { to: string; html: string; text: string };
const mails = () => (getTestEmails() as unknown as Mail[]).map(({ to, html, text }) => ({ to, html, text }));
const mailTo = (address: string) => {
  const found = mails().filter((mail) => mail.to.includes(address));
  if (found.length !== 1) throw new Error(`${found.length} mails to ${address}`);
  return found[0];
};

describe("after a visit booked on the page", () => {
  it("the customer gets today's confirmation with the two sentences and the cancel link", async () => {
    const bookingId = await bookOnline("09:00");
    expect(mails()).toHaveLength(0);
    await afterOnlineVisit(prisma, bookingId);
    const { uid } = await prisma.booking.findUniqueOrThrow({
      where: { id: bookingId },
      select: { uid: true },
    });
    const { html, text } = mailTo("marija@example.com");
    const sentences = `${FREE} ${cancelAsk("24 ur")}`;
    expect(plain(html)).toContain("Termin je rezerviran");
    expect(plain(html)).toContain(sentences);
    expect(plain(html).split(FREE)).toHaveLength(2);
    expect(text).toContain(sentences);
    expect(html).toContain(uid);
    // The worker's mail is today's.
    expect(mails()).toHaveLength(2);
    const others = mails().filter((mail) => !mail.to.includes("marija@example.com"));
    expect(plain(others[0].html)).not.toContain("brezplačna");
    expect(others[0].text).not.toContain("brezplačna");
  });

  it.each([
    [2, "2 uri"],
    [12, "12 ur"],
    [48, "48 ur"],
  ])("the hours are the salon's own: %i", async (selfCancelHours, words) => {
    await prisma.flowkoBusiness.update({ where: { id: salon.id }, data: { selfCancelHours } });
    await afterOnlineVisit(prisma, await bookOnline("09:00"));
    expect(plain(mailTo("marija@example.com").html)).toContain(cancelAsk(words));
  });

  it("a visit made by staff and the mail of a moved visit stay as they are", async () => {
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

  it("the reminder a day ahead picks it like a visit made by staff", async () => {
    const bookingId = await bookOnline("09:00");
    const dayAhead = new Date(at(THU, "09:00") - 24 * 3_600_000);
    const due = await prisma.booking.findMany({ where: dueCandidatesWhere(dayAhead), select: { id: true } });
    expect(due.map(({ id }) => id)).toContain(bookingId);
  });
});
