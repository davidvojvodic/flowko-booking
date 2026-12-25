// @vitest-environment node
// Flowko U42: every mail to a customer about a visit that stands, on a real Postgres and through the functions that send
// it: the page's confirmation, a visit the salon enters or moves, the reminder. Moving by the link is offered only while
// it is possible at the moment of sending; otherwise the mail has the two lines it always had. Real templates; the mails
// are collected, nothing is sent. Runs only with VITEST_MODE=integration against the throwaway database.
import { moveBusinessBooking } from "@calcom/features/flowkoBusiness/bookingChange";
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
import type { Prisma } from "@calcom/prisma/client";
import { POST } from "app/api/cron/attendeeReminder/route";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const logs = vi.hoisted(() => ({ error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() }));
vi.mock("@calcom/lib/logger", () => ({ default: { getSubLogger: () => logs, ...logs } }));

const SECRET = "r".repeat(40);
const MINUTE_MS = 60_000;
/** Every visit is on this Tuesday at 13:00. */
const DAY = "2027-02-16";
const START = at(DAY, "13:00");
/** The deadline is 24 hours. */
const BEFORE_IT = new Date(at("2027-02-15", "12:00"));
const AFTER_IT = new Date(at("2027-02-15", "14:00"));
const LONG_BEFORE = new Date(at("2027-02-10", "06:00"));
const quiet = { googleBusy: nothingInGoogle, sendMails: false, syncGoogle: async () => undefined };
const withMails = { googleBusy: nothingInGoogle, syncGoogle: async () => undefined };

let count = 0;
let salon: Salon;
let ana: Person;

beforeEach(async () => {
  count += 1;
  salon = await makeSalon(`Posta${count}`);
  await settings({ reminderOffsets: [1440, 120], selfCancelHours: 24, onlineHorizonDays: 30 });
  ana = await addWorker(salon, "Ana", [{ from: "08:00", to: "20:00" }]);
  await prisma.user.update({ where: { id: ana.userId }, data: { locale: "sl" }, select: { id: true } });
  await openPage(salon);
  vi.stubEnv("FLOWKO_REMINDER_CRON_SECRET", SECRET);
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(LONG_BEFORE);
  resetTestEmails();
  logs.error.mockReset();
  logs.warn.mockReset();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const settings = (data: Prisma.FlowkoBusinessUpdateInput) =>
  prisma.flowkoBusiness.update({ where: { id: salon.id }, data, select: { id: true } });

const customer = () => ({ name: "Katja Bizjak", email: `katja${count}@example.com`, phone: "041 222 333" });
async function enter(time: string, now: Date, deps: typeof quiet | typeof withMails): Promise<number> {
  const input = {
    workerMemberId: ana.memberId,
    serviceIds: [salon.services.cut],
    start: new Date(at(DAY, time)),
    customer: customer(),
    confirmOverride: false,
  };
  const saved = await createBusinessBooking(prisma, salon.ownerUserId, input, now, deps);
  if (saved.status !== "created") throw new Error(saved.status);
  return saved.bookingId;
}
async function remind(offsetMinutes: number): Promise<void> {
  vi.setSystemTime(START - offsetMinutes * MINUTE_MS + 2 * MINUTE_MS); // the sweep runs every 5 minutes
  const request = new NextRequest("http://localhost/api/cron/attendeeReminder", {
    method: "POST",
    headers: { authorization: `Bearer ${SECRET}` },
  });
  const response = await POST(request, { params: Promise.resolve({}) });
  expect(response.status).toBe(200);
}

/** Each kind of mail, sent at `now`; `meanwhile` happens just before. */
type Kind = (now: Date, meanwhile: () => Promise<unknown>) => Promise<void>;
const bookedOnline: Kind = async (now, meanwhile) => {
  const input = {
    slug: salon.slug,
    serviceIds: [salon.services.cut],
    workerId: ana.memberId,
    start: iso(DAY, "13:00"),
    minutes: 30,
    priceCents: null,
    formKey: crypto.randomUUID(),
    ...customer(),
    website: "",
  };
  vi.setSystemTime(now);
  const { answer, bookingId } = await saveOnlineVisit(prisma, input, now, { googleBusy: nothingInGoogle });
  if (bookingId === null) throw new Error(answer.code);
  await meanwhile();
  await afterOnlineVisit(prisma, bookingId);
};
const enteredByStaff: Kind = async (now, meanwhile) => {
  await meanwhile();
  vi.setSystemTime(now);
  await enter("13:00", now, withMails);
};
const movedByStaff: Kind = async (now, meanwhile) => {
  const bookingId = await enter("17:00", LONG_BEFORE, quiet);
  await meanwhile();
  vi.setSystemTime(now);
  const input = { bookingId, start: new Date(START), confirmOverride: false };
  const moved = await moveBusinessBooking(prisma, salon.ownerUserId, input, now, withMails);
  expect(moved.status).toBe("moved");
};
const KINDS: [string, Kind][] = [
  ["the confirmation of a visit booked online", bookedOnline],
  ["the mail of a visit entered by the salon", enteredByStaff],
  ["the mail of a visit moved by the salon", movedByStaff],
];

type Mail = { to: string; html: string; text: string; icalEvent?: { content: string } };
const mails = () => getTestEmails() as unknown as Mail[];
/** What the customer's only mail says about the visit's link, in each form; the address of the link as „<link>“. */
async function linesOf() {
  const { email } = customer();
  const found = mails().filter((mail) => mail.to.includes(email));
  expect(found).toHaveLength(1);
  const { uid } = await prisma.booking.findFirstOrThrow({
    where: { attendees: { some: { email } } },
    select: { uid: true },
  });
  const [{ html, text, icalEvent }] = found;
  const lines = (words: string) =>
    words
      .split("\n")
      .map((line) => line.replace(/\s+/g, " ").trim())
      .filter((line) => /lahko|pokličite|Če ne morete/.test(line))
      .map((line) =>
        line.replace(new RegExp(`https?://\\S+/booking/${uid}\\?cancel=true[^\\s\\]]*`), "<link>")
      );
  const paragraphs = html
    .slice(html.indexOf("<body"))
    .replaceAll("&amp;", "&")
    .replaceAll("&nbsp;", " ")
    .replace(/<a [^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g, "$2 $1")
    .replace(/<br\/?>|<\/p>/g, "\n")
    .replace(/<[^>]*>/g, "");
  const description = icalEvent?.content.replace(/\r?\n[ \t]/g, "").match(/^DESCRIPTION:(.*)$/m)?.[1];
  const ics = description?.replace(/\\n/gi, "\n").replace(/\\([,;\\])/g, "$1");
  return { html: lines(paragraphs), text: lines(text), ics: ics === undefined ? null : lines(ics) };
}

const FREE = "Rezervacija je brezplačna in vas ne zavezuje. Storitev plačate ob obisku.";
/** The lines of a mail as they have to be; `note` = the sentence only a visit booked online has, `ics` = it has an .ics. */
const expected = (moves: boolean, over: { hours?: string; note?: boolean; ics?: boolean } = {}) => {
  const { hours = "24 ur", note = false, ics = true } = over;
  const [here, name, call] = moves
    ? [
        "Termin lahko prestavite ali odpoveste tukaj:",
        "Vaš termin",
        `Če je do termina manj kot ${hours}, za prestavitev pokličite 040 000 123.`,
      ]
    : ["Termin lahko odpoveste tukaj:", "Odpovej", "Za prestavitev termina pokličite 040 000 123."];
  const what = moves ? "prestavite ali odpoveste" : "odpoveste";
  const ask = note ? [`${FREE} Če ne morete priti, vas prosimo, da termin ${what} vsaj ${hours} prej.`] : [];
  return {
    html: [...ask, `${here}${name} <link>`, call],
    text: [`${here} <link>`, call, ...ask],
    ics: ics ? [`${here} <link>`, call] : null,
  };
};
const nothing = async () => undefined;

describe("the link in the customer's mails (U42)", () => {
  it.each(
    KINDS
  )("%s: before the deadline the link moves and cancels, and the mail says from when on to call", async (_name, send) => {
    const note = send === bookedOnline;
    await send(BEFORE_IT, nothing);
    expect(await linesOf()).toEqual(expected(true, { note }));
  });

  it.each(KINDS)("%s: past the deadline it has the lines it always had", async (_name, send) => {
    const note = send === bookedOnline;
    await send(AFTER_IT, nothing);
    expect(await linesOf()).toEqual(expected(false, { note }));
  });

  it.each(KINDS)("%s: with the booking page off it is as it always was", async (_name, send) => {
    const note = send === bookedOnline;
    await send(BEFORE_IT, () => settings({ onlinePageOn: false }));
    expect(await linesOf()).toEqual(expected(false, { note }));
  });

  it.each(KINDS)("%s: it asks the whole rule, not the deadline alone", async (_name, send) => {
    const note = send === bookedOnline;
    const closed = { where: { id: salon.services.cut }, data: { openOnline: false }, select: { id: true } };
    await send(BEFORE_IT, () => prisma.flowkoService.update(closed));
    expect(await linesOf()).toEqual(expected(false, { note }));
  });

  it("when that cannot be found out, the mail goes out with the lines it always had, and the log says so", async () => {
    vi.spyOn(prisma.flowkoBookingAction, "count").mockRejectedValue(new Error("Katja 041"));
    await enteredByStaff(BEFORE_IT, nothing);
    expect(await linesOf()).toEqual(expected(false));
    expect(logs.warn).toHaveBeenCalledWith("flowko_move_offer_unknown", { error: "Error" });
    expect(logs.error).not.toHaveBeenCalled();
  });

  it("the worker's mail about the same visit never offers it", async () => {
    await enteredByStaff(BEFORE_IT, nothing);
    const others = mails().filter((mail) => !mail.to.includes(customer().email));
    expect(others).toHaveLength(1);
    const [{ html, text, icalEvent }] = others;
    for (const form of [html, text, icalEvent?.content.replace(/\r?\n[ \t]/g, "") ?? ""]) {
      expect(form).toContain("Za prestavitev termina pokličite 040 000 123.");
      expect(form).not.toMatch(/lahko prestavite|Če je do termina|cancel=true/);
    }
  });
});

describe("the link in the reminders (U42)", () => {
  // The first leaves a day before the visit, the second two hours before it.
  it.each([
    [2, "2 uri", true, false],
    [12, "12 ur", true, false],
    [24, "24 ur", false, false],
    [48, "48 ur", false, false],
  ] as const)("a deadline of %i hours", async (selfCancelHours, hours, dayBefore, twoHoursBefore) => {
    await settings({ selfCancelHours });
    await enter("13:00", LONG_BEFORE, quiet);
    await remind(1440);
    expect(await linesOf()).toEqual(expected(dayBefore, { hours, ics: false }));
    resetTestEmails();
    await remind(120);
    expect(await linesOf()).toEqual(expected(twoHoursBefore, { hours, ics: false }));
  });

  it("with the booking page off both are as they always were", async () => {
    await settings({ selfCancelHours: 2, onlinePageOn: false });
    await enter("13:00", LONG_BEFORE, quiet);
    await remind(1440);
    expect(await linesOf()).toEqual(expected(false, { ics: false }));
    resetTestEmails();
    await remind(120);
    expect(await linesOf()).toEqual(expected(false, { ics: false }));
  });
});
