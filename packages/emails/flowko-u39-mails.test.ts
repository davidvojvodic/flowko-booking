/**
 * U39: the mails of a visit in the app's own words. Real templates and Slovene texts; nothing is sent.
 */
import { getTranslation } from "@calcom/i18n/server";
import type { CalendarEvent, Person } from "@calcom/types/Calendar";
import { beforeAll, describe, expect, it, vi } from "vitest";
import AttendeeScheduledEmail from "./templates/attendee-scheduled-email";
import AttendeeWasRequestedToRescheduleEmail from "./templates/attendee-was-requested-to-reschedule-email";
import OrganizerScheduledEmail from "./templates/organizer-scheduled-email";

vi.mock("@calcom/prisma", () => ({ prisma: {}, default: {} }));

type Mail = { getNodeMailerPayload(): Promise<{ subject: string; html: string; text: string }> };
const read = async (mail: unknown) => {
  const { subject, html } = await (mail as Mail).getNodeMailerPayload();
  const body = html.replace(/<(style|title)[^>]*>[\s\S]*?<\/\1>/g, " ").replace(/<[^>]+>/g, " ");
  return { subject, body: body.replace(/\s+/g, " ") };
};

let customer: Person;
let evt: CalendarEvent;

beforeAll(async () => {
  const language = { translate: await getTranslation("sl", "common"), locale: "sl" };
  const person = (name: string) => ({
    name,
    email: `${name.split(" ")[0].toLowerCase()}@example.com`,
    timeZone: "Europe/Ljubljana",
    language,
  });
  customer = person("Ana Novak");
  evt = {
    bookerUrl: "https://booking.example.com",
    type: "Barvanje",
    title: "Barvanje (Petra, Ana Novak)",
    uid: "u39",
    startTime: "2027-01-14T08:00:00.000Z",
    endTime: "2027-01-14T10:30:00.000Z",
    organizer: person("Petra"),
    attendees: [customer, person("Bor Kos")],
    location: "Slovenska cesta 1, Ljubljana",
  } as unknown as CalendarEvent;
});

describe("mails of a visit (U39)", () => {
  it("booked: who is who", async () => {
    const { body } = await read(new AttendeeScheduledEmail(evt, customer));
    expect(body).toContain("Termin je rezerviran");
    expect(body).toContain("Podrobnosti so spodaj.");
    expect(body).toContain("Petra - Izvajalec");
    expect(body).toContain("Ana Novak - Stranka");
    expect(body).toContain("Bor Kos - Gost");
  });

  it("a group visit: everybody booked", async () => {
    const { body } = await read(new OrganizerScheduledEmail({ calEvent: { ...evt, seatsPerTimeSlot: 5 } }));
    expect(body).toContain("Ana Novak - Stranka");
    expect(body).toContain("Bor Kos - Stranka");
  });

  it("another language keeps its own word", async () => {
    const german = {
      ...customer,
      language: { translate: await getTranslation("de", "common"), locale: "de" },
    };
    const { body } = await read(new AttendeeScheduledEmail({ ...evt, attendees: [german] }, german));
    expect(body).toContain("Ana Novak - Gast");
  });

  it("booked, for the client", async () => {
    const { body } = await read(new OrganizerScheduledEmail({ calEvent: evt }));
    expect(body).toContain("Nova rezervacija");
    expect(body).toContain("Ana Novak - Stranka");
  });

  it("please choose again: right for every name", async () => {
    const link = { rescheduleLink: "https://booking.example.com/reschedule/u39" };
    const { subject, body } = await read(new AttendeeWasRequestedToRescheduleEmail(evt, link));
    expect(subject).toBe("Izberite nov termin: Barvanje");
    expect(body).toContain("Vaš prejšnji termin je odpovedan. Petra vas prosi, da izberete nov termin.");
  });
});
