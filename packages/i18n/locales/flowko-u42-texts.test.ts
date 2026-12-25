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
  flowko_online_move_failed: "Termin ni prestavljen. Poskusite znova.",
  flowko_online_move_unknown:
    "Ni znano, ali je termin prestavljen. Preverite internetno povezavo in poskusite znova.",
  flowko_online_move_changed: "Termin se je medtem spremenil. Veljajo spodnji podatki.",
  flowko_mail_move_subject: "Stranka je prestavila termin: {{name}}, {{from}} → {{to}}",
  flowko_mail_move_from: "Prejšnji termin",
  flowko_mail_move_to: "Novi termin",
  flowko_mail_move_in_calendar: "Termin je v koledarju že prestavljen.",
};

const EN: Record<string, string> = {
  flowko_online_move_open: "Move appointment",
  flowko_online_move_choose: "Choose a new time",
  flowko_online_move_present: "Current appointment: {{when}}.",
  flowko_online_move_holds: "It stays yours until you confirm a new one.",
  flowko_online_move_still: "It still stands.",
  flowko_online_move_late_other:
    "Your appointment is less than {{count}} hours away. To move it, call {{phone}}. You can cancel it here.",
  flowko_online_move_confirm_title: "Confirm the new appointment",
  flowko_online_move_from: "Current appointment",
  flowko_online_move_to: "New appointment",
  flowko_online_move_confirm: "Confirm the move",
  flowko_online_move_moving: "Moving …",
  flowko_online_move_done: "Your appointment has been moved",
  flowko_online_move_mail: "We will send the confirmation by e-mail.",
  flowko_online_move_failed: "Your appointment was not moved. Please try again.",
  flowko_online_move_unknown:
    "We could not check whether your appointment was moved. Check your internet connection and try again.",
  flowko_online_move_changed: "Your appointment has changed in the meantime. The details below apply.",
  flowko_mail_move_subject: "A customer has moved an appointment: {{name}}, {{from}} → {{to}}",
  flowko_mail_move_from: "Previous appointment",
  flowko_mail_move_to: "New appointment",
  flowko_mail_move_in_calendar: "The appointment has already been moved in the calendar.",
};

const slovene: Record<string, string> = sl;
const english: Record<string, string> = en;
const moveTexts = (texts: Record<string, string>) =>
  Object.fromEntries(Object.entries(texts).filter(([key]) => /^flowko_(online|mail)_move_/.test(key)));

describe("the texts for moving a visit by the link (U42)", () => {
  it("are the approved ones and no other, in both languages", () => {
    expect(moveTexts(slovene)).toEqual(SL);
    expect(moveTexts(english)).toEqual(EN);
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
    for (const text of Object.values(moveTexts(slovene))) {
      expect(text).not.toMatch(/števk|naročanj|naročil|sestan|npr\./i);
    }
  });
});
