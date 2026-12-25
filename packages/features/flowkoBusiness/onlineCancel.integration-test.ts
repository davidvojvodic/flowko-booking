// @vitest-environment node
// Flowko U41: a customer's own cancellation on a real Postgres, through the services the page and the calendar use: late or
// in time by the owner's deadline, who gets which mail, and the time that is free again. Online visits are written as rows
// here; saving one has its own tests. Runs only with VITEST_MODE=integration against the throwaway database.
import { wallClockToMs } from "@calcom/lib/flowkoSalon";
import prisma from "@calcom/prisma";
import { FlowkoBusinessRole } from "@calcom/prisma/enums";
import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { cancelBusinessBooking, cancelBusinessBookingAsCustomer, moveBusinessBooking } from "./bookingChange";
import { sendBusinessBookingCancelled, sendBusinessCancelNotice } from "./bookingMail";
import { createBusinessBooking } from "./bookingWriter";
import { addLoginMember, createBusiness } from "./business";
import { finishFormCancel, receiveFormCancel } from "./cancelByForm";
import { type DeskCancelled, getDeskDay } from "./desk";
import { getOnlineDay } from "./onlineTimes";
import { setUsualWeek } from "./roster";
import { saveService } from "./services";
import { readCancelForm, readVisitPage } from "./visitPage";

const transport = vi.hoisted(() => ({ sent: [] as Array<Record<string, unknown>> }));
vi.mock("nodemailer", () => ({
  createTransport: () => ({
    sendMail: (payload: Record<string, unknown>, callback: (error: Error | null, info: unknown) => void) => {
      transport.sent.push(payload);
      callback(null, {});
    },
  }),
}));

/** Google answers nothing busy here and counts how often the booking page asked. */
const google = vi.hoisted(() => ({ asked: 0 }));
vi.mock("./bookingDay", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./bookingDay")>()),
  googleBusyFor: async () => {
    google.asked += 1;
    return { busy: [], unavailable: false };
  },
}));

const RUN = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const TZ = "Europe/Ljubljana";
const at = (date: string, time: string) => new Date(wallClockToMs(date, time, TZ));
/** A Friday; the visit is at 13:00. */
const DAY = "2027-01-15";
const quiet = { sendMails: false, syncGoogle: async () => undefined };
const HOURS = [{ from: "08:00", to: "20:00" }];
const WEEK = { mon: HOURS, tue: HOURS, wed: HOURS, thu: HOURS, fri: HOURS, sat: [], sun: [] };
let seq = 0;

async function realUser(name: string): Promise<{ id: number; email: string }> {
  seq += 1;
  const username = `${name.toLowerCase()}${seq}-${RUN}`;
  return prisma.user.create({
    data: { email: `${username}@example.com`, username, name, timeZone: TZ, completedOnboarding: true },
    select: { id: true, email: true },
  });
}

type SentMail = { to: string; subject: string; text: string; html: string };
/** The mails that left since the last call, by address. */
function mails(): SentMail[] {
  return transport.sent
    .splice(0)
    .map((mail) => ({
      to: (mail.to as Array<{ address: string }>)[0].address,
      subject: String(mail.subject),
      text: String(mail.text),
      html: String(mail.html),
    }))
    .sort((a, b) => a.to.localeCompare(b.to));
}

let olga: number;
let ana: number;
let anaEmail: string;
let businessId: number;
let slug: string;
let anaMemberId: number;
let cut: number;

const settings = (data: { onlinePageOn?: boolean; selfCancelHours?: number }) =>
  prisma.flowkoBusiness.update({ where: { id: businessId }, data, select: { id: true } });

async function visit(
  time = "13:00",
  over: { workerMemberId?: number; name?: string; email?: string } = {}
): Promise<{ bookingId: number; uid: string }> {
  const { workerMemberId = anaMemberId, name = "Katja Zupan", email = "katja@example.com" } = over;
  const saved = await createBusinessBooking(
    prisma,
    olga,
    {
      workerMemberId,
      serviceIds: [cut],
      start: at(DAY, time),
      customer: { name, email, phone: "041 123 456" },
      confirmOverride: true,
    },
    at("2027-01-04", "08:00"),
    { ...quiet, googleBusy: async () => ({ busy: [], unavailable: false }) }
  );
  if (saved.status !== "created") throw new Error(`not created: ${saved.status}`);
  return saved;
}

/** What the calendar's day says about the cancelled visit. */
async function onTheCalendar(bookingId: number): Promise<DeskCancelled | null | undefined> {
  const day = await getDeskDay(prisma, olga, { date: DAY }, at(DAY, "19:00"), {
    googleBusy: async () => ({ busy: [], unavailable: false }),
  });
  return day.days[0].bookings.find((b) => b.bookingId === bookingId)?.cancelled;
}

const byLink = (uid: string, now: Date, sessionUserId: number | null = null) =>
  cancelBusinessBookingAsCustomer(prisma, { uid, sessionUserId }, now, quiet);

beforeEach(async () => {
  olga = (await realUser("Olga")).id;
  ({ id: ana, email: anaEmail } = await realUser("Ana"));
  slug = `salon-cancel-${seq}-${RUN}`;
  ({ businessId } = await createBusiness(prisma, {
    ownerUserId: olga,
    name: "Salon Lina",
    slug,
    templateId: null,
    phone: "040 000 123",
    address: "Lipova ulica 8, Celje",
    openingHours: WEEK,
  }));
  anaMemberId = (await addLoginMember(prisma, businessId, ana, FlowkoBusinessRole.WORKER)).memberId;
  await setUsualWeek(prisma, olga, {
    memberId: anaMemberId,
    usualWeek: WEEK,
    confirmOutsideOpening: false,
  });
  cut = (
    await saveService(prisma, olga, {
      name: "Striženje",
      category: null,
      steps: [{ kind: "busy", minutes: 45 }],
      priceCents: 2500,
      workerMemberIds: [anaMemberId],
    })
  ).serviceId;
  await settings({ onlinePageOn: true, selfCancelHours: 24 });
});

/** Everything the page behind the link may know. A field added later fails here first. */
const allowed = z
  .object({
    salon: z
      .object({ name: z.string(), address: z.string().nullable(), phone: z.string().nullable() })
      .strict(),
    bookAgain: z.string().nullable(),
    state: z.union([
      z.object({ is: z.enum(["open", "started", "cancelled"]) }).strict(),
      z.object({ is: z.literal("late"), hours: z.number() }).strict(),
    ]),
    date: z.string(),
    time: z.string(),
    services: z.array(z.string()),
    minutes: z.number(),
    worker: z.string(),
    priceCents: z.number().nullable(),
    moveFrom: z.string().nullable(),
  })
  .strict();
async function opened(uid: string, now: Date, sessionUserId: number | null = null) {
  const page = await readVisitPage(prisma, { uid, sessionUserId }, now);
  return page === null ? null : allowed.parse(page);
}

describe("what the link shows (U41)", () => {
  it("a visit by staff: day, time, services, person, the salon, and no price", async () => {
    const { uid } = await visit("13:00");
    expect(await opened(uid, at("2027-01-10", "08:00"))).toEqual({
      salon: { name: "Salon Lina", address: "Lipova ulica 8, Celje", phone: "040 000 123" },
      bookAgain: slug,
      state: { is: "open" },
      date: DAY,
      time: "13:00",
      services: ["Striženje"],
      minutes: 45,
      worker: "Ana",
      priceCents: null,
      // This salon has opened no service on its page.
      moveFrom: null,
    });
  });

  it("an online visit: the price the customer saw, whatever the salon charges now", async () => {
    const { bookingId, uid } = await visit("13:00");
    await prisma.flowkoOnlineVisit.create({
      data: { bookingId, businessId, formKey: randomUUID(), totalPriceCents: 2500 },
    });
    await prisma.flowkoService.update({
      where: { id: cut },
      data: { priceCents: 3000 },
      select: { id: true },
    });
    expect(await opened(uid, at(DAY, "08:00"))).toMatchObject({ priceCents: 2500 });
  });

  it("open, late, started, cancelled; opening it changes nothing", async () => {
    const { uid } = await visit("13:00");
    expect(await opened(uid, at("2027-01-14", "13:00"))).toMatchObject({ state: { is: "open" } });
    expect(await opened(uid, at("2027-01-14", "13:01"))).toMatchObject({ state: { is: "late", hours: 24 } });
    expect(await opened(uid, at(DAY, "13:00"))).toMatchObject({ state: { is: "started" } });
    expect(await prisma.booking.findUniqueOrThrow({ where: { uid }, select: { status: true } })).toEqual({
      status: "ACCEPTED",
    });
    await byLink(uid, at(DAY, "12:00"));
    expect(await opened(uid, at(DAY, "12:00"))).toMatchObject({ state: { is: "cancelled" } });
    expect(await opened(uid, at(DAY, "18:00"))).toMatchObject({ state: { is: "cancelled" } });
  });

  it("while the page is off nobody is late and there is no way to book again", async () => {
    const { uid } = await visit("13:00");
    await settings({ onlinePageOn: false });
    expect(await opened(uid, at(DAY, "12:00"))).toMatchObject({ state: { is: "open" }, bookAgain: null });
  });

  it("a signed-in member of the business and a link without a visit get the page of today", async () => {
    const { uid } = await visit("13:00");
    const now = at("2027-01-10", "08:00");
    const stranger = (await realUser("Tujec")).id;
    expect(await opened(uid, now, ana)).toBeNull();
    expect(await opened(uid, now, olga)).toBeNull();
    expect(await opened(uid, now, stranger)).toMatchObject({ worker: "Ana" });
    expect(await opened("no-such-visit", now)).toBeNull();
  });
});

describe("late or in time (U41)", () => {
  it("a customer's cancellation is late once less than the deadline is left, and stays late when the deadline changes", async () => {
    const [late, inTime] = [await visit("13:00"), await visit("14:00")];
    await byLink(late.uid, at("2027-01-14", "13:01"));
    await byLink(inTime.uid, at("2027-01-14", "14:00"));
    const expected = [
      { by: "customer", at: expect.any(String), late: true },
      { by: "customer", at: expect.any(String) },
    ];
    expect([await onTheCalendar(late.bookingId), await onTheCalendar(inTime.bookingId)]).toEqual(expected);

    await settings({ selfCancelHours: 2 });
    expect(await onTheCalendar(late.bookingId)).toEqual(expected[0]);
    await settings({ selfCancelHours: 48 });
    expect(await onTheCalendar(inTime.bookingId)).toEqual(expected[1]);
  });

  it("nobody is late while the page is off, and a cancellation by the business never is", async () => {
    const minutesBefore = at(DAY, "12:50");
    const [byStaff, bySignedIn, pageOff] = [await visit("13:00"), await visit("14:00"), await visit("15:00")];
    const desk = { by: "desk", at: expect.any(String) };

    await cancelBusinessBooking(prisma, olga, { bookingId: byStaff.bookingId }, minutesBefore, quiet);
    await byLink(bySignedIn.uid, minutesBefore, ana);
    expect(await onTheCalendar(byStaff.bookingId)).toEqual(desk);
    expect(await onTheCalendar(bySignedIn.bookingId)).toEqual(desk);

    await settings({ onlinePageOn: false });
    await byLink(pageOff.uid, minutesBefore);
    expect(await onTheCalendar(pageOff.bookingId)).toEqual({ by: "customer", at: expect.any(String) });
  });

  it("late is counted from the time the visit has now, not from the one it was moved from", async () => {
    const { bookingId, uid } = await visit("13:00");
    const moved = await moveBusinessBooking(
      prisma,
      olga,
      { bookingId, start: at("2027-01-18", "13:00"), confirmOverride: true },
      at("2027-01-04", "08:00"),
      { ...quiet, googleBusy: async () => ({ busy: [], unavailable: false }) }
    );
    expect(moved.status).toBe("moved");
    await byLink(uid, at(DAY, "12:00"));
    const actions = await prisma.flowkoBookingAction.findMany({
      where: { bookingId, action: "CANCELLED" },
      select: { details: true },
    });
    expect(actions).toEqual([{ details: { by: "customer" } }]);
  });

  it("the link works to the minute of the start, once; two taps at the same moment cancel one time", async () => {
    const started = await visit("13:00");
    await expect(byLink(started.uid, at(DAY, "13:00"))).rejects.toThrow("booking_not_active");
    await byLink(started.uid, at(DAY, "12:59"));
    await expect(byLink(started.uid, at(DAY, "12:59"))).rejects.toThrow("booking_not_active");

    const twice = await visit("15:00");
    const taps = await Promise.allSettled([1, 2].map(() => byLink(twice.uid, at(DAY, "12:00"))));
    expect(taps.map((tap) => tap.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(
      await prisma.flowkoBookingAction.count({ where: { bookingId: twice.bookingId, action: "CANCELLED" } })
    ).toBe(1);
  });
});

describe("the time is free at once (U41)", () => {
  const freeAt = async (time: string) => {
    const day = await getOnlineDay(
      prisma,
      {
        businessId,
        memberIds: [anaMemberId],
        serviceIds: [cut],
        limits: { noticeMinutes: 120, horizonDays: 60 },
        date: DAY,
      },
      at("2027-01-14", "08:00")
    );
    return day.people[0].starts.includes(at(DAY, time).toISOString());
  };

  it("on the booking page too, which asks Google again instead of using the answer it kept", async () => {
    const { uid } = await visit("13:00");
    google.asked = 0;
    expect(await freeAt("13:00")).toBe(false);
    expect(await freeAt("14:00")).toBe(true);
    expect(google.asked).toBe(1);
    await byLink(uid, at("2027-01-14", "08:00"));
    expect(await freeAt("13:00")).toBe(true);
    expect(google.asked).toBe(2);
  });

  it("the customer's answer does not wait for the mails and Google; the visit is cancelled by then", async () => {
    const { bookingId, uid } = await visit("13:00");
    const syncGoogle = vi.fn(async () => undefined);
    const tasks: Array<() => Promise<void>> = [];
    await cancelBusinessBookingAsCustomer(prisma, { uid, sessionUserId: null }, at(DAY, "08:00"), {
      sendMails: false,
      syncGoogle,
      later: (task) => tasks.push(task),
    });
    expect(await onTheCalendar(bookingId)).toMatchObject({ by: "customer", late: true });
    expect(syncGoogle).not.toHaveBeenCalled();
    for (const task of tasks) await task();
    expect(syncGoogle).toHaveBeenCalledExactlyOnceWith(bookingId);
  });
});

describe("who gets which mail (U41)", () => {
  const withMails = { syncGoogle: async () => undefined };
  const SALON = "salon@example.com";
  const CUSTOMER = "katja@example.com";

  beforeEach(async () => {
    vi.stubEnv("INTEGRATION_TEST_MODE", "false");
    await prisma.flowkoBusiness.update({
      where: { id: businessId },
      data: { email: SALON },
      select: { id: true },
    });
    transport.sent.length = 0;
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  const cancelledAt = (bookingId: number, createdAt: Date) =>
    prisma.flowkoBookingAction.updateMany({ where: { bookingId, action: "CANCELLED" }, data: { createdAt } });

  it("cancelled by the customer: the receipt to her, a notice to the salon, today's mail to the worker", async () => {
    const { bookingId, uid } = await visit("13:00");
    await cancelBusinessBookingAsCustomer(prisma, { uid, sessionUserId: null }, at(DAY, "08:12"), withMails);
    const [worker, customer, salon] = mails();
    expect([worker.to, customer.to, salon.to]).toEqual([anaEmail, CUSTOMER, SALON]);
    for (const body of [customer.text, customer.html]) {
      expect(body).toContain("Prejeli smo odpoved termina oziroma odstop od pogodbe: Striženje, ");
    }
    expect(worker.text + worker.html).not.toContain("Prejeli smo");
    expect(salon.subject).toBe("Pozna odpoved: Striženje, petek, 15. januar, 13:00");

    // The same mails again, with the time of the cancellation set: both say when, and a repeat is the same receipt.
    await cancelledAt(bookingId, at("2027-01-14", "20:14"));
    await sendBusinessBookingCancelled(bookingId);
    expect(mails()[1].text).toContain(
      "Prejeli smo odpoved termina oziroma odstop od pogodbe: Striženje, petek, 15. januar 2027, ob 13:00. Oddano 14. januarja 2027 ob 20:14."
    );
    await sendBusinessCancelNotice(bookingId);
    expect(mails()[0].text).toContain("Čas odpovedi: četrtek, 14. januar 2027, 20:14");
  });

  it("in time, the salon's notice is today's", async () => {
    const { uid } = await visit("13:00");
    await cancelBusinessBookingAsCustomer(
      prisma,
      { uid, sessionUserId: null },
      at("2027-01-10", "08:00"),
      withMails
    );
    expect(mails()[2].subject).toBe("Stranka je odpovedala termin: Katja Zupan, pet., 15. 1. 2027 ob 13:00");
  });

  it("cancelled or handed over by staff: no receipt, nothing to the salon, not one word more than before", async () => {
    const [cancelled, handedOver] = [await visit("13:00"), await visit("14:00")];
    const now = at(DAY, "12:00");
    const owner = await prisma.flowkoBusinessMember.findUniqueOrThrow({
      where: { userId: olga },
      select: { id: true },
    });
    await cancelBusinessBooking(prisma, olga, { bookingId: cancelled.bookingId }, now, withMails);
    const byStaff = mails();
    expect(byStaff.map((mail) => mail.to)).toEqual([anaEmail, CUSTOMER]);
    await cancelBusinessBooking(
      prisma,
      olga,
      { bookingId: handedOver.bookingId, handoverToMemberId: owner.id },
      now,
      withMails
    );
    const byHandover = mails();
    expect(byHandover.map((mail) => mail.to)).toEqual([anaEmail, CUSTOMER]);
    for (const mail of [...byStaff, ...byHandover])
      expect(mail.text + mail.html).not.toContain("Prejeli smo");

    // The customer's own cancellation of the same visit differs from it by the sentence alone.
    await prisma.flowkoBookingAction.updateMany({
      where: { bookingId: cancelled.bookingId, action: "CANCELLED" },
      data: { details: { by: "customer" }, createdAt: at("2027-01-14", "20:14") },
    });
    await sendBusinessBookingCancelled(cancelled.bookingId);
    const own = mails();
    const sentence =
      "Prejeli smo odpoved termina oziroma odstop od pogodbe: Striženje, petek, 15. januar 2027, ob 13:00. Oddano 14. januarja 2027 ob 20:14.";
    expect(own[1].text.replace(sentence, "").trim()).toBe(byStaff[1].text.trim());
    expect(own[1].html.split(sentence)).toHaveLength(2);
    expect(own[0]).toEqual(byStaff[0]);
  });
});

describe("cancelled without the e-mail: by name, e-mail and time (U41)", () => {
  const SALON = "salon@example.com";
  const CUSTOMER = "katja@example.com";
  const SENT = at("2027-01-14", "20:14");
  let olgaMemberId: number;

  beforeEach(async () => {
    vi.stubEnv("INTEGRATION_TEST_MODE", "false");
    await prisma.flowkoBusiness.update({
      where: { id: businessId },
      data: { email: SALON },
      select: { id: true },
    });
    ({ id: olgaMemberId } = await prisma.flowkoBusinessMember.findUniqueOrThrow({
      where: { userId: olga },
      select: { id: true },
    }));
    await prisma.flowkoServiceWorker.create({ data: { serviceId: cut, memberId: olgaMemberId } });
    transport.sent.length = 0;
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  const form = (over: Partial<{ name: string; email: string; date: string; time: string }> = {}) => ({
    slug,
    name: "Katja Zupan",
    email: CUSTOMER,
    date: DAY,
    time: "13:00",
    ...over,
  });
  /** The whole way of one request, as the route takes it. */
  async function send(over: Parameters<typeof form>[0] = {}, now = SENT): Promise<string> {
    const received = await receiveFormCancel(prisma, form(over), now);
    if (received.code === "received")
      await finishFormCancel(prisma, received.cancel, { syncGoogle: async () => undefined });
    return received.code;
  }
  const isCancelled = async (bookingId: number) =>
    (await prisma.booking.findUniqueOrThrow({ where: { id: bookingId }, select: { status: true } }))
      .status === "CANCELLED";

  it("one visit: cancelled as from the link, with the same mails and the same „Pozna odpoved“", async () => {
    const [byForm, byItsLink] = [await visit("13:00"), await visit("14:00")];
    expect(await send()).toBe("received");
    expect(await onTheCalendar(byForm.bookingId)).toMatchObject({ by: "customer", late: true });
    const formMails = mails();
    expect(formMails.map((mail) => mail.to)).toEqual([anaEmail, CUSTOMER, SALON]);
    expect(formMails[1].text).toContain("Prejeli smo odpoved termina oziroma odstop od pogodbe: Striženje, ");
    expect(formMails[2].subject).toBe("Pozna odpoved: Striženje, petek, 15. januar, 13:00");

    await cancelBusinessBookingAsCustomer(prisma, { uid: byItsLink.uid, sessionUserId: null }, SENT, {
      syncGoogle: async () => undefined,
    });
    const withoutTimes = (sent: SentMail[]) =>
      sent.map(({ to, subject }) => [to, subject.replace(/\d+:\d\d/g, "")]);
    expect(withoutTimes(mails())).toEqual(withoutTimes(formMails));
  });

  it("finds it whatever the case of the address and without the name, as long as there is one", async () => {
    const { bookingId } = await visit("13:00");
    await visit("14:00");
    await visit("13:00", { workerMemberId: olgaMemberId, name: "Nina Kos", email: "nina@example.com" });
    await send({ email: " KATJA@Example.com ", name: "Katja" });
    expect(await isCancelled(bookingId)).toBe(true);
  });

  it("two at that time under one address: the name decides, however it is written", async () => {
    const katja = await visit("13:00");
    const nina = await visit("13:00", { workerMemberId: olgaMemberId, name: "Nina Kovač" });
    await send({ name: "  nina   KOVAC " });
    expect([await isCancelled(katja.bookingId), await isCancelled(nina.bookingId)]).toEqual([false, true]);
  });

  const NOT_FOUND =
    "Prejeli smo odpoved termina oziroma odstop od pogodbe: petek, 15. januar 2027, ob 13:00. Oddano 14. januarja 2027 ob 20:14. Termina s temi podatki nismo našli, zato ni odpovedan. Pokličite 040 000 123.";

  it("no visit: the customer's mail says so without the typed name, the salon gets everything that was typed", async () => {
    const { bookingId } = await visit("13:00");
    expect(await send({ email: "someone@example.com", name: "Eva Novak" })).toBe("received");
    expect(await isCancelled(bookingId)).toBe(false);
    const [salon, customer, ...more] = mails();
    expect(more).toEqual([]);
    expect([customer.to, salon.to]).toEqual(["someone@example.com", SALON]);

    expect(customer.subject).toBe("Termin ni odpovedan: Salon Lina");
    expect(customer.text).toContain(NOT_FOUND);
    expect(customer.subject + customer.text + customer.html).not.toMatch(/Eva|Novak|Striženje|Katja/);

    expect(salon.subject).toBe("Odpoved, preverite termin: petek, 15. januar, 13:00");
    for (const line of [
      "Termina ni bilo mogoče zanesljivo določiti, zato ni odpovedan.",
      "Ime in priimek: Eva Novak",
      "E-pošta: someone@example.com",
      "Datum in ura termina: petek, 15. januar 2027, ob 13:00",
    ])
      expect(salon.text).toContain(line);
    expect(salon.text).toContain(`/koledar?view=day&date=${DAY}`);
  });

  it("not clear which: nothing is cancelled and both are told", async () => {
    const katja = await visit("13:00");
    const nina = await visit("13:00", { workerMemberId: olgaMemberId, name: "Nina Kovač" });
    await send({ name: "Eva Novak" });
    expect([await isCancelled(katja.bookingId), await isCancelled(nina.bookingId)]).toEqual([false, false]);
    const [customer, salon] = mails();
    expect([customer.to, salon.to]).toEqual([CUSTOMER, SALON]);
    expect(customer.text).toContain(NOT_FOUND);
    expect(salon.text).toContain("Ime in priimek: Eva Novak");
  });

  it("without a phone number and an e-mail of the business: no sentence about calling, the owner is told", async () => {
    const owner = await prisma.flowkoBusiness.update({
      where: { id: businessId },
      data: { phone: null, email: null },
      select: { members: { where: { userId: olga }, select: { user: { select: { email: true } } } } },
    });
    await send();
    const all = mails();
    expect(all.map((mail) => mail.to).sort()).toEqual([CUSTOMER, owner.members[0].user?.email].sort());
    const customer = all.find((mail) => mail.to === CUSTOMER);
    expect(customer?.text).toContain("zato ni odpovedan.");
    expect(customer?.text).not.toContain("Pokličite");
  });

  it("cancelled already: the same receipt again, and nothing to the salon or the worker", async () => {
    const { bookingId } = await visit("13:00");
    await send();
    const [, first] = mails();
    await send({ name: "Katja Z." }, at(DAY, "09:00"));
    const again = mails();
    expect(again).toEqual([first]);
    expect(await onTheCalendar(bookingId)).toMatchObject({ by: "customer" });
  });

  it("sent twice at once: cancelled once, one notice to the salon, a receipt for each", async () => {
    const { bookingId } = await visit("13:00");
    await Promise.all([send(), send()]);
    expect(await isCancelled(bookingId)).toBe(true);
    expect(await prisma.flowkoBookingAction.count({ where: { bookingId, action: "CANCELLED" } })).toBe(1);
    const all = mails().map((mail) => mail.to);
    expect(all.filter((to) => to === SALON)).toHaveLength(1);
    expect(all.filter((to) => to === CUSTOMER)).toHaveLength(2);
  });

  it("cancelled by the salon before: the receipt has the time the form was sent", async () => {
    const { bookingId } = await visit("13:00");
    await cancelBusinessBooking(prisma, olga, { bookingId }, at("2027-01-10", "08:00"), quiet);
    await send();
    const sent = mails();
    expect(sent.map((mail) => mail.to)).toEqual([CUSTOMER]);
    expect(sent[0].text).toContain("ob 13:00. Oddano 14. januarja 2027 ob 20:14.");
  });

  it("handed to another worker before: the visit that stands is cancelled", async () => {
    const old = await visit("13:00");
    await cancelBusinessBooking(
      prisma,
      olga,
      { bookingId: old.bookingId, handoverToMemberId: olgaMemberId },
      at("2027-01-10", "08:00"),
      quiet
    );
    const standing = await visit("13:00", { workerMemberId: olgaMemberId });
    await send();
    expect(await isCancelled(standing.bookingId)).toBe(true);
    transport.sent.length = 0;
    await send();
    expect(mails().map((mail) => mail.to)).toEqual([CUSTOMER]);
  });

  it("a visit without an e-mail is never found, whatever address is typed", async () => {
    const placeholder = await visit("13:00", { email: "" });
    const stored = await prisma.attendee.findFirstOrThrow({
      where: { bookingId: placeholder.bookingId },
      select: { email: true },
    });
    await send({ email: stored.email });
    expect(await isCancelled(placeholder.bookingId)).toBe(false);
  });

  it("the page's answer: past by the clock alone, off without such a page, received for everything else", async () => {
    await visit("13:00");
    expect(await send({}, at(DAY, "13:00"))).toBe("past");
    expect(await send({ email: "someone@example.com" }, at(DAY, "13:00"))).toBe("past");
    expect((await receiveFormCancel(prisma, { ...form(), slug: "no-such-salon" }, SENT)).code).toBe("off");
    await settings({ onlinePageOn: false });
    expect(await send()).toBe("received");
  });

  it("the page knows the salon and where its privacy notice is, switched on or off, and nothing else", async () => {
    const salon = { name: "Salon Lina", address: "Lipova ulica 8, Celje", phone: "040 000 123" };
    const notice = (privacyNoticeUrl: string | null, privacyNoticeText: string | null) =>
      prisma.flowkoBusiness.update({
        where: { id: businessId },
        data: { privacyNoticeUrl, privacyNoticeText },
        select: { id: true },
      });
    expect(await readCancelForm(prisma, slug)).toStrictEqual({ salon, privacyHref: null });
    await notice("https://salon-lina.si/zasebnost", null);
    expect(await readCancelForm(prisma, slug)).toStrictEqual({
      salon,
      privacyHref: "https://salon-lina.si/zasebnost",
    });
    await notice(null, "Kdo smo");
    await settings({ onlinePageOn: false });
    expect(await readCancelForm(prisma, slug)).toStrictEqual({ salon, privacyHref: `/${slug}/zasebnost` });
    expect(await readCancelForm(prisma, "no-such-salon")).toBeNull();
  });
});
