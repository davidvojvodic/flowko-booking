import { getTranslation } from "@calcom/i18n/server";
import { describe, expect, it } from "vitest";

import en from "./en/common.json";
import sl from "./sl/common.json";

// Flowko U39 (David, 2026-12-24): „termin“ is the visit, „rezervacija“ the request; never the office words of the
// calendar app. Names and dates stay in their basic form and no verb has a gender: the app cannot decline a name.
const SL: Record<string, string> = {
  meeting_is_scheduled: "Termin je rezerviran",
  your_event_has_been_rescheduled: "Termin je prestavljen",
  event_cancelled: "Termin je odpovedan",
  flowko_booking_declined: "Rezervacija je zavrnjena",
  event_is_in_the_past: "Termin je že mimo",
  emailed_host_and_attendee: "Podrobnosti smo poslali po e-pošti.",
  host: "Izvajalec",
  cancel_event: "Odpovej termin",
  contact_organizer: "Če imate vprašanja, se obrnite na ponudnika storitve.",
  booking_fail: "Termina ni bilo mogoče rezervirati.",
  reschedule_fail: "Termina ni bilo mogoče prestaviti.",
  error_booking_event: "Pri rezervaciji je prišlo do napake. Osvežite stran in poskusite znova.",
  booker_event_not_found: "Storitve, ki jo želite rezervirati, nismo našli.",
  timeslot_missing_description: "Za rezervacijo izberite termin.",
  booking_time_out_of_bounds_error: "Te storitve v tem času ni mogoče rezervirati. Izberite drug termin.",
  booker_upcoming_limit_reached:
    "Dosegli ste največje dovoljeno število prihajajočih rezervacij ({{count}}).",
  your_event_has_been_scheduled: "Termin je rezerviran",
  event_has_been_rescheduled: "Termin je prestavljen",
  event_request_cancelled: "Termin je odpovedan",
  event_request_declined: "Vaša rezervacija je zavrnjena",
  event_location_changed: "Lokacija termina je spremenjena",
  event_has_been_updated: "Termin je posodobljen",
  emailed_you_and_any_other_attendees: "Podrobnosti so spodaj.",
  organizer: "Izvajalec",
  booking_submitted_subject: "Rezervacija oddana: {{title}}, {{date}}",
  location_changed_event_type_subject: "Sprememba lokacije: {{eventType}} ({{name}}), {{date}}",
  requested_to_reschedule_subject_attendee: "Izberite nov termin: {{eventType}}",
  request_reschedule_booking: "Izberite nov termin",
  request_reschedule_subtitle:
    "Vaš prejšnji termin je odpovedan. {{organizer}} vas prosi, da izberete nov termin.",
  new_event_scheduled: "Nova rezervacija",
  event_awaiting_approval: "Rezervacija čaka na vašo potrditev",
  event_still_awaiting_approval: "Rezervacija še vedno čaka na vašo potrditev",
  awaiting_approval: "Čaka na potrditev",
  event_awaiting_approval_subject: "Čaka na potrditev: {{title}}, {{date}}",
  request_reschedule_title_organizer: "Prošnja za prestavitev je poslana: {{attendee}}",
  rescheduled_event_type_subject: "Prošnja za prestavitev je poslana: {{eventType}} ({{name}}), {{date}}",
  confirmed_event_type_subject: "Potrjeno: {{eventType}} ({{name}}), {{date}}",
  flowko_mail_customer: "Stranka",
  round_robin_emailed_host_and_attendee: "Podrobnosti smo poslali po e-pošti.",
};

const slovene: Record<string, string> = sl;
const english: Record<string, string> = en;

describe("the texts a customer sees", () => {
  it.each(Object.entries(SL))("%s", (key, text) => {
    expect(slovene[key]).toBe(text);
    expect(text).not.toMatch(/sestan|dogod|gostitelj|organizator|udeležen|števk| dne |\bz {{| med {{/i);
  });

  it("each text takes only values that the English one has too", () => {
    const values = (text: string) => [...text.matchAll(/{{(\w+)}}/g)].map((m) => m[1]);
    for (const key of Object.keys(SL))
      expect(values(english[key] ?? "")).toEqual(expect.arrayContaining(values(SL[key])));
  });

  it("the notes field has no typing hint, not even the English one", async () => {
    expect(slovene.share_additional_notes).toBe("");
    expect((await getTranslation("sl", "common"))("share_additional_notes")).toBe("");
  });

  it.each([
    ["sl", "Rezervacija je zavrnjena"],
    ["de", "Termin abgelehnt"],
    ["en", "Booking rejected"],
  ])("a declined booking in %s", async (locale, text) => {
    const t = await getTranslation(locale, "common");
    expect(t("flowko_booking_declined", { defaultValue: t("booking_rejected") })).toBe(text);
  });

  it("a guest the customer adds stays a guest", () => {
    expect(slovene.guest).toBe("Gost");
  });

  // Without our own text the app takes the older one, so a German page never shows an English word.
  it("our two own texts are only Slovene", () => {
    for (const key of ["flowko_booking_declined", "flowko_mail_customer"])
      expect(english[key]).toBeUndefined();
    for (const key of ["booking_rejected", "guest"]) expect(english[key]).toBeDefined();
  });
});
