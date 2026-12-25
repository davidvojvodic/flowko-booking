import { describe, expect, it } from "vitest";

import en from "./en/common.json";
import sl from "./sl/common.json";

// Flowko U41 (David, 2026-12-25): the texts of online booking, word for word as approved. „termin“ is the visit,
// „rezervacija“ the act of booking; no typing hints; a name stands in its basic form because the app cannot decline it.
const SL: Record<string, string> = {
  flowko_online_late: "Pozna odpoved",
  flowko_online_late_subject: "Pozna odpoved: {{services}}, {{date}}, {{time}}",
  flowko_online_late_at: "Čas odpovedi",
  flowko_online_late_free: "Termin je v koledarju že prost.",
  flowko_online_receipt:
    "Prejeli smo odpoved termina oziroma odstop od pogodbe: {{services}}, {{date}}, ob {{time}}. Oddano {{sentDate}} ob {{sentTime}}.",
  flowko_online_settings_deadline: "Rok za odpoved",
  flowko_online_settings_deadline_hours_two: "{{count}} uri pred terminom",
  flowko_online_settings_deadline_hours_other: "{{count}} ur pred terminom",
  flowko_online_settings_deadline_note:
    "Po tem roku lahko stranka termin še vedno odpove, vi pa vidite oznako „Pozna odpoved“.",
  flowko_online_visit: "Vaš termin",
  flowko_online_visit_when: "{{date}}, ob {{time}}",
  flowko_online_visit_started: "Tega termina ni več mogoče odpovedati.",
  flowko_online_cancel: "Odpovej termin",
  flowko_online_cancel_late_two: "Do termina je manj kot {{count}} uri. Še vedno ga lahko odpoveste.",
  flowko_online_cancel_late_other: "Do termina je manj kot {{count}} ur. Še vedno ga lahko odpoveste.",
  flowko_online_cancel_move: "Če želite termin prestaviti, pokličite {{phone}}.",
  flowko_online_cancel_failed: "Termina ni bilo mogoče odpovedati. Poskusite znova.",
  flowko_online_cancelled: "Termin je odpovedan",
  flowko_online_book_again: "Rezerviraj nov termin",
  flowko_online_call_us: "Pokličite {{phone}}.",
  flowko_online_receipt_none_subject: "Odpoved termina: {{name}}",
  flowko_online_receipt_none:
    "Prejeli smo odpoved termina oziroma odstop od pogodbe za {{date}}, ob {{time}}. Oddano {{sentDate}} ob {{sentTime}}. Termina s temi podatki nismo našli, zato ni odpovedan.",
  flowko_online_check_subject: "Odpoved, preverite termin: {{date}}, {{time}}",
  flowko_online_check_body: "Termina ni bilo mogoče zanesljivo določiti, zato ni odpovedan.",
  flowko_online_cancel_title: "Odpoved termina",
  flowko_online_cancel_name: "Ime in priimek",
  flowko_online_cancel_name_missing: "Vpišite ime in priimek.",
  flowko_online_cancel_email: "E-pošta",
  flowko_online_cancel_email_missing: "Vpišite veljaven e-poštni naslov.",
  flowko_online_cancel_when: "Datum in ura termina",
  flowko_online_cancel_when_missing: "Vpišite datum in uro termina.",
  flowko_online_cancel_confirm: "Potrdi odpoved",
  flowko_online_cancel_note: "Odpoved velja tudi kot odstop od pogodbe.",
  flowko_online_cancel_received: "Odpoved smo prejeli. Potrdilo prejmete na vpisani e-poštni naslov.",
  flowko_online_cancel_no_receipt: "Če ga ne prejmete, pokličite {{phone}}.",
  flowko_online_cancel_unavailable: "Odpoved prek spleta trenutno ni mogoča.",
  flowko_online_step_services: "Storitve",
  flowko_online_step_worker: "Izvajalec",
  flowko_online_step_time: "Čas",
  flowko_online_step_details: "Podatki",
  flowko_online_choose_services: "Izberite storitve",
  flowko_online_own_visit: "{{duration}}, potreben je ločen termin",
  flowko_online_by_phone: "{{service}}: rezervirajte po telefonu {{phone}}",
  flowko_online_call: "Pokliči {{phone}}",
  flowko_online_off_title: "Rezervacija termina",
  flowko_online_off_body: "Termin rezervirajte po telefonu.",
  flowko_online_settings_title: "Spletne rezervacije",
  flowko_online_settings_description: "Stran, na kateri stranke same rezervirajo termin.",
  flowko_online_settings_on: "Stranke lahko rezervirajo termin prek spleta",
  flowko_online_settings_link: "Vaša povezava",
  flowko_online_settings_copied: "Kopirano",
  flowko_online_settings_off_note:
    "Na strani je zdaj samo vaša telefonska številka. Že rezervirani termini ostanejo v koledarju.",
  flowko_online_settings_services: "Storitve na spletu",
  flowko_online_settings_services_note: "Pri izklopljenih storitvah piše, naj stranka pokliče.",
  flowko_online_settings_workers: "Delavci na spletu",
  flowko_online_settings_workers_note: "Delavcem, ki niso na spletu, termine še vedno vpisujete sami.",
  flowko_online_settings_missing_phone: "Za vklop vpišite telefonsko številko podjetja.",
  flowko_online_settings_missing_service: "Za vklop izberite vsaj eno storitev in delavca, ki jo opravlja.",
};

const slovene: Record<string, string> = sl;
const english: Record<string, string> = en;
const onlineKeys = (texts: Record<string, string>) =>
  Object.keys(texts)
    .filter((key) => key.startsWith("flowko_online_"))
    .sort();

describe("the texts of online booking", () => {
  it.each(Object.entries(SL))("%s", (key, text) => {
    expect(slovene[key]).toBe(text);
  });

  it("no text beside the approved ones, and each one in English too", () => {
    expect(onlineKeys(slovene)).toEqual(Object.keys(SL).sort());
    expect(onlineKeys(english)).toEqual(Object.keys(SL).sort());
  });

  it("the English text takes the same values", () => {
    const values = (text: string) => [...text.matchAll(/{{(\w+)}}/g)].map((m) => m[1]).sort();
    for (const [key, text] of Object.entries(SL)) expect(values(english[key])).toEqual(values(text));
  });

  it("no word the app never uses", () => {
    for (const key of onlineKeys(slovene))
      expect(slovene[key]).not.toMatch(/števk|naročanj|naročil|sestan|npr\./i);
  });

  it("the note at a service's price says that customers see it too", () => {
    expect(slovene.flowko_settings_service_price_hint).toMatch(
      /Ceno vidijo vsi, ki vnašajo termine na koledarju, in stranke pri spletni rezervaciji\.$/
    );
    expect(english.flowko_settings_service_price_hint).toMatch(/customers who book online see the price\.$/);
  });
});
