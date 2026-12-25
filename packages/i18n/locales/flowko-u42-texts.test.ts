import { describe, expect, it } from "vitest";
import en from "./en/common.json";
import sl from "./sl/common.json";

// Flowko U42 (David, 2026-12-25): the texts with which a customer moves a visit by the link, on the page and in the mails
// about it, word for word as approved.
// „termin“ is the visit; the first button only opens the times, the last one moves the visit, so they say different
// things; no sentence claims more than the page knows.
const SL: Record<string, string> = {
  flowko_online_move_open: "Prestavi termin",
  flowko_online_move_choose: "Izberite nov čas",
  flowko_online_move_present: "Dosedanji termin: {{when}}.",
  flowko_online_move_holds: "Velja, dokler ne potrdite novega.",
  flowko_online_move_still: "Še vedno velja.",
  flowko_online_move_late_two:
    "Do termina je manj kot {{count}} uri. Za prestavitev pokličite {{phone}}. Termin lahko odpoveste tukaj.",
  flowko_online_move_late_other:
    "Do termina je manj kot {{count}} ur. Za prestavitev pokličite {{phone}}. Termin lahko odpoveste tukaj.",
  flowko_online_move_confirm_title: "Potrdite novi termin",
  flowko_online_move_from: "Dosedanji termin",
  flowko_online_move_to: "Novi termin",
  flowko_online_move_confirm: "Potrdi prestavitev",
  flowko_online_move_moving: "Prestavljam …",
  flowko_online_move_done: "Termin je prestavljen",
  flowko_online_move_mail: "Potrdilo prejmete po e-pošti.",
  flowko_online_move_email_note: "Na ta naslov prejmete potrdilo in povezavo za prestavitev ali odpoved.",
  flowko_online_move_booked_link: "Povezava za to je v potrdilu.",
  flowko_online_move_failed: "Termin ni prestavljen. Poskusite znova.",
  flowko_online_move_unknown:
    "Ni znano, ali je termin prestavljen. Preverite internetno povezavo in poskusite znova.",
  flowko_online_move_unsure: "Spodnji termin morda ne velja več. Preverite internetno povezavo.",
  flowko_online_move_changed: "Termin se je medtem spremenil. Veljajo spodnji podatki.",
};

/** What the mails say about a move, and what page and mails say while a visit can be moved by the link. */
const MENTIONS_SL: Record<string, string> = {
  flowko_mail_move_subject: "Stranka je prestavila termin: {{name}}, {{from}} → {{to}}",
  flowko_mail_move_from: "Prejšnji termin",
  flowko_mail_move_to: "Novi termin",
  flowko_mail_move_in_calendar: "Termin je v koledarju že prestavljen.",
  flowko_mail_online_move_two:
    "Če ne morete priti, vas prosimo, da termin prestavite ali odpoveste vsaj {{count}} uri prej.",
  flowko_mail_online_move_other:
    "Če ne morete priti, vas prosimo, da termin prestavite ali odpoveste vsaj {{count}} ur prej.",
  flowko_mail_move_here: "Termin lahko prestavite ali odpoveste tukaj:",
  flowko_mail_move_call_two: "Če je do termina manj kot {{count}} uri, za prestavitev pokličite {{phone}}.",
  flowko_mail_move_call_other: "Če je do termina manj kot {{count}} ur, za prestavitev pokličite {{phone}}.",
};
const MENTIONS_EN: Record<string, string> = {
  flowko_mail_move_subject: "A customer has moved an appointment: {{name}}, {{from}} → {{to}}",
  flowko_mail_move_from: "Previous appointment",
  flowko_mail_move_to: "New appointment",
  flowko_mail_move_in_calendar: "The appointment has already been moved in the calendar.",
  flowko_mail_online_move_other:
    "If you cannot come, please move or cancel your appointment at least {{count}} hours in advance.",
  flowko_mail_move_here: "You can move or cancel the appointment here:",
  flowko_mail_move_call_other:
    "If the appointment is less than {{count}} hours away, call {{phone}} to move it.",
};

const EN: Record<string, string> = {
  flowko_online_move_open: "Move appointment",
  flowko_online_move_choose: "Choose a new time",
  flowko_online_move_present: "Current appointment: {{when}}.",
  flowko_online_move_holds: "It stays yours until you confirm a new one.",
  flowko_online_move_still: "It still stands.",
  flowko_online_move_late_other:
    "Your appointment is less than {{count}} hours away. To move it, call {{phone}}. You can cancel it here.",
  flowko_online_move_confirm_title: "Confirm the new time",
  flowko_online_move_from: "Current appointment",
  flowko_online_move_to: "New appointment",
  flowko_online_move_confirm: "Confirm new time",
  flowko_online_move_moving: "Moving …",
  flowko_online_move_done: "Your appointment has been moved",
  flowko_online_move_mail: "We will send the confirmation by e-mail.",
  flowko_online_move_email_note:
    "We will send the confirmation and a link for moving or cancelling to this address.",
  flowko_online_move_booked_link: "The link for this is in the confirmation.",
  flowko_online_move_failed: "Your appointment was not moved. Please try again.",
  flowko_online_move_unknown:
    "We could not check whether your appointment was moved. Check your internet connection and try again.",
  flowko_online_move_unsure: "The appointment below may no longer be valid. Check your internet connection.",
  flowko_online_move_changed: "Your appointment has changed in the meantime. The details below apply.",
};

const slovene: Record<string, string> = sl;
const english: Record<string, string> = en;
const textsOf = (texts: Record<string, string>, prefix: RegExp) =>
  Object.fromEntries(Object.entries(texts).filter(([key]) => prefix.test(key)));
const moveTexts = (texts: Record<string, string>) => textsOf(texts, /^flowko_online_move_/);
const mentions = (texts: Record<string, string>) => textsOf(texts, /^flowko_mail_(online_)?move_/);

describe("the texts for moving a visit by the link (U42)", () => {
  it("are the approved ones and no other, in both languages", () => {
    expect(moveTexts(slovene)).toEqual(SL);
    expect(moveTexts(english)).toEqual(EN);
  });

  it("while booking and in the mails: moving beside cancelling, and until when, in both languages", () => {
    expect(mentions(slovene)).toEqual(MENTIONS_SL);
    expect(mentions(english)).toEqual(MENTIONS_EN);
  });

  it("the note at the business e-mail names moves too, once the booking page is on", () => {
    expect(slovene.flowko_settings_email_hint_online).toBe(
      "Na ta naslov prispejo odgovori strank na e-poštna sporočila o terminih. Nanj prejmete tudi obvestilo, ko stranka prek spleta rezervira, prestavi ali odpove termin. Če naslov ni vpisan, ta obvestila prejmete na e-poštni naslov, s katerim se prijavljate."
    );
    expect(english.flowko_settings_email_hint_online).toMatch(
      / and so do notices when a customer books, moves or cancels an appointment online\. /
    );
    expect(slovene.flowko_settings_email_hint).toMatch(/ obvestilo, ko stranka odpove termin\. /);
  });

  it("the owner's deadline counts for both, and its note says what it does to each", () => {
    expect(slovene.flowko_online_settings_deadline).toBe("Rok za odpoved in prestavitev");
    expect(slovene.flowko_online_settings_deadline_note).toBe(
      "Po tem roku stranka termina ne more več sama prestaviti. Še vedno ga lahko odpove, vi pa vidite oznako „Pozna odpoved“."
    );
    expect(english.flowko_online_settings_deadline).toBe("Deadline for cancelling and moving");
    expect(english.flowko_online_settings_deadline_note).toBe(
      "After this deadline customers can no longer move their appointment themselves. They can still cancel it, and you will see the label “Late cancellation”."
    );
  });

  it("the visit's history says that the customer moved it, from when to when", () => {
    expect(slovene.flowko_desk_history_rescheduled_customer).toBe(
      "Prestavila stranka · {{from}} → {{to}} · {{time}}"
    );
    expect(english.flowko_desk_history_rescheduled_customer).toBe(
      "Moved by the customer · {{from}} → {{to}} · {{time}}"
    );
  });

  it("no word the app never uses", () => {
    for (const text of Object.values({ ...moveTexts(slovene), ...mentions(slovene) })) {
      expect(text).not.toMatch(/števk|naročanj|naročil|sestan|npr\./i);
    }
  });
});
