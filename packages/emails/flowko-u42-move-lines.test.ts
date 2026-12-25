/**
 * Flowko U42: what the mails of a business booking say about its link. The event carries the hours of the deadline only
 * when the customer can move the visit by the link; without them every mail stays as it was. Real translations and
 * templates; the database and the mail transport are out (INTEGRATION_TEST_MODE collects the payloads).
 */
import { getTranslation } from "@calcom/i18n/server";
import { getRichDescription, getRichDescriptionHTML } from "@calcom/lib/CalEventParser";
import { getTestEmails, resetTestEmails } from "@calcom/lib/testEmails";
import type { CalendarEvent, Person } from "@calcom/types/Calendar";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import AttendeeCancelledEmail from "./templates/attendee-cancelled-email";
import AttendeeReminderEmail from "./templates/attendee-reminder-email";
import AttendeeRescheduledEmail from "./templates/attendee-rescheduled-email";
import AttendeeScheduledEmail from "./templates/attendee-scheduled-email";
import OrganizerRescheduledEmail from "./templates/organizer-rescheduled-email";
import OrganizerScheduledEmail from "./templates/organizer-scheduled-email";

vi.mock("@calcom/prisma", () => ({ prisma: {}, default: {} }));
vi.mock("@calcom/features/flags/features.repository", () => ({
  FeaturesRepository: class {
    checkIfFeatureIsEnabledGlobally = async () => false;
  },
}));
vi.mock("@calcom/features/flags/operations/check-if-user-has-feature.controller", () => ({
  checkIfUserHasFeatureController: vi.fn(async () => false),
}));

type Mail = { html: string; text: string; icalEvent?: { content: string } };
const lastMail = () => (getTestEmails() as unknown as Mail[]).slice(-1)[0];

const SALON = { name: "Salon Lina", phone: "+38640000123" };
const LINK = "https://booking.example.com/booking/booking-uid?cancel=true&allRemainingBookings=false";

const person = async (locale: string, name: string, email: string): Promise<Person> => ({
  name,
  email,
  timeZone: "Europe/Ljubljana",
  language: { translate: await getTranslation(locale, "common"), locale },
});
const eventOf = async (flowkoBusiness: CalendarEvent["flowkoBusiness"], locale = "sl") => {
  const booker = await person(locale, "Katja Bizjak", "katja@example.com");
  const calEvent = {
    bookerUrl: "https://booking.example.com",
    type: "Salon Lina",
    title: "Striženje",
    uid: "booking-uid",
    iCalUID: "booking-uid@example.com",
    startTime: "2027-01-22T12:00:00.000Z",
    endTime: "2027-01-22T12:45:00.000Z",
    organizer: await person("sl", "Maja", "maja@example.com"),
    attendees: [booker],
    location: "",
    length: 45,
    flowkoBusiness,
  } as unknown as CalendarEvent;
  return { calEvent, booker };
};

/** What a person reads in the HTML part, one paragraph a line; a link as „words <address>“. */
const readHtml = (html: string) =>
  html
    .slice(html.indexOf("<body"))
    .replace(/<a [^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g, "$2 [$1]")
    .replace(/<br\/?>|<\/p>/g, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean);
const readText = (text: string) => text.split("\n").filter(Boolean);
/** The DESCRIPTION of the .ics, unfolded and unescaped. */
const readIcs = (ics: string) => {
  const lines = ics.replace(/\r?\n[ \t]/g, "").split(/\r?\n/);
  const description = lines.find((line) => line.startsWith("DESCRIPTION:")) ?? "";
  return readText(
    description
      .slice("DESCRIPTION:".length)
      .replace(/\\n/gi, "\n")
      .replace(/\\([,;\\])/g, "$1")
  );
};
const read = ({ html, text, icalEvent }: Mail) => ({
  html: readHtml(html),
  text: readText(text),
  ics: icalEvent ? readIcs(icalEvent.content) : null,
});

const TO_CUSTOMER = [
  ["the confirmation", AttendeeScheduledEmail],
  ["the mail of a moved visit", AttendeeRescheduledEmail],
  ["the reminder", AttendeeReminderEmail],
] as const;

beforeAll(() => {
  vi.stubEnv("INTEGRATION_TEST_MODE", "true");
  vi.stubEnv("NEXT_PUBLIC_WEBAPP_URL", "https://booking.example.com");
  vi.stubEnv("CALENDSO_ENCRYPTION_KEY", "abcdefghjnmkljhjklmnhjklkmnbhjui");
});
afterAll(() => {
  vi.unstubAllEnvs();
});
beforeEach(() => {
  resetTestEmails();
  vi.spyOn(console, "log").mockImplementation(() => undefined);
});

describe("a visit that is moved by calling only (U42)", () => {
  // recorded before U42
  it.each(TO_CUSTOMER)("%s is word for word the one before", async (_name, Template) => {
    const { calEvent, booker } = await eventOf(SALON);
    await new Template(calEvent, booker).sendEmail();
    expect(read(lastMail())).toMatchSnapshot();
  });
});

const HERE = "Termin lahko prestavite ali odpoveste tukaj:";
const CALL = {
  2: "Če je do termina manj kot 2 uri, za prestavitev pokličite 040 000 123.",
  12: "Če je do termina manj kot 12 ur, za prestavitev pokličite 040 000 123.",
  24: "Če je do termina manj kot 24 ur, za prestavitev pokličite 040 000 123.",
  48: "Če je do termina manj kot 48 ur, za prestavitev pokličite 040 000 123.",
};

describe("a visit the customer can move by the link (U42)", () => {
  it.each(
    TO_CUSTOMER
  )("%s: one link for moving and cancelling, and until when, in every form", async (_name, Template) => {
    const { calEvent, booker } = await eventOf({ ...SALON, moveHours: 24 });
    await new Template(calEvent, booker).sendEmail();
    const { html, text, ics } = read(lastMail());
    expect(html.slice(-2)).toEqual([
      `&nbsp;${HERE}Vaš termin [${LINK}&cancelledBy=katja%40example.com]`,
      CALL[24],
    ]);
    expect(text.slice(-2)).toEqual([`${HERE} ${LINK}`, CALL[24]]);
    if (Template === AttendeeReminderEmail) expect(ics).toBeNull();
    else expect(ics?.slice(-2)).toEqual([`${HERE} ${LINK}`, CALL[24]]);
    for (const line of [...html, ...text, ...(ics ?? [])]) {
      expect(line).not.toMatch(/Odpovej|Za prestavitev termina|\+386/);
    }
  });

  it.each([2, 12, 24, 48] as const)("the hours are the salon's own: %i", async (moveHours) => {
    const { calEvent, booker } = await eventOf({ ...SALON, moveHours });
    await new AttendeeScheduledEmail(calEvent, booker).sendEmail();
    const { html, text, ics } = read(lastMail());
    expect([html, text, ics].map((lines) => lines?.at(-1))).toEqual(Array(3).fill(CALL[moveHours]));
  });

  it("a visit booked online: the sentence of the booking page speaks of moving exactly when the link does", async () => {
    const free = "Rezervacija je brezplačna in vas ne zavezuje. Storitev plačate ob obisku.";
    const ask = (what: string) =>
      `${free} Če ne morete priti, vas prosimo, da termin ${what} vsaj 24 ur prej.`;
    for (const [business, sentence] of [
      [{ ...SALON, moveHours: 24 }, ask("prestavite ali odpoveste")],
      [SALON, ask("odpoveste")],
    ] as const) {
      const { calEvent, booker } = await eventOf(business);
      await new AttendeeScheduledEmail({ ...calEvent, flowkoOnlineCancelHours: 24 }, booker).sendEmail();
      const { html, text } = read(lastMail());
      expect(html.filter((line) => line.includes(free))).toEqual([sentence]);
      expect(text.filter((line) => line.includes(free))).toEqual([sentence]);
    }
  });

  it("in English", async () => {
    const { calEvent, booker } = await eventOf({ ...SALON, moveHours: 2 }, "en");
    await new AttendeeScheduledEmail(calEvent, booker).sendEmail();
    const { html, text } = read(lastMail());
    const call = "If the appointment is less than 2 hours away, call 040 000 123 to move it.";
    expect(html.slice(-2)).toEqual([
      expect.stringContaining("You can move or cancel the appointment here:Your appointment ["),
      call,
    ]);
    expect(text.slice(-2)).toEqual([`You can move or cancel the appointment here: ${LINK}`, call]);
  });

  it.each([
    ["the worker's mail", OrganizerScheduledEmail],
    ["the worker's mail of a moved visit", OrganizerRescheduledEmail],
  ] as const)("%s does not change", async (_name, Template) => {
    for (const business of [SALON, { ...SALON, moveHours: 24 }]) {
      const { calEvent } = await eventOf(business);
      await new Template({ calEvent }).sendEmail();
    }
    const [before, after] = (getTestEmails() as unknown as Mail[]).map(read);
    expect(after).toEqual(before);
    expect(after.text.at(-1)).toBe("Za prestavitev termina pokličite +38640000123.");
  });

  it("a cancelled visit is not moved by the link, whatever the event says", async () => {
    const { calEvent, booker } = await eventOf({ ...SALON, moveHours: 24 });
    await new AttendeeCancelledEmail(calEvent, booker).sendEmail();
    const { html, text, ics } = read(lastMail());
    for (const lines of [html, text, ics ?? []]) {
      expect(lines.join("\n")).not.toMatch(/lahko prestavite|Če je do termina|cancel=true/);
      expect(lines.at(-1)).toMatch(/Za prestavitev termina pokličite \+38640000123\.$/);
    }
  });

  it("a description built from the same event says the same", async () => {
    const { calEvent } = await eventOf({ ...SALON, moveHours: 24 });
    expect(readText(getRichDescription(calEvent)).slice(-2)).toEqual([`${HERE} ${LINK}`, CALL[24]]);
    expect(getRichDescriptionHTML(calEvent).split("\n").at(-1)).toBe(
      `<p><strong>${HERE}</strong> <a href="${LINK}">Vaš termin</a></p><p>${CALL[24]}</p>`
    );
  });
});
