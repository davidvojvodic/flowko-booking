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
  // since U42 the deadline counts for moving too
  flowko_online_settings_deadline: "Rok za odpoved in prestavitev",
  flowko_online_settings_deadline_note:
    "Po tem roku stranka termina ne more več sama prestaviti. Še vedno ga lahko odpove, vi pa vidite oznako „Pozna odpoved“.",
  flowko_online_visit: "Vaš termin",
  flowko_online_visit_started: "Tega termina ni več mogoče odpovedati.",
  flowko_online_cancel: "Odpovej termin",
  flowko_online_cancel_late_two: "Do termina je manj kot {{count}} uri. Še vedno ga lahko odpoveste.",
  flowko_online_cancel_late_other: "Do termina je manj kot {{count}} ur. Še vedno ga lahko odpoveste.",
  flowko_online_cancel_move: "Če želite termin prestaviti, pokličite {{phone}}.",
  flowko_online_cancel_failed: "Termina ni bilo mogoče odpovedati. Poskusite znova.",
  flowko_online_cancelled: "Termin je odpovedan",
  flowko_online_book_again: "Rezerviraj nov termin",
  flowko_online_call_us: "Pokličite {{phone}}.",
  flowko_online_receipt_none_subject: "Termin ni odpovedan: {{name}}",
  flowko_online_receipt_none:
    "Prejeli smo odpoved termina oziroma odstop od pogodbe: {{date}}, ob {{time}}. Oddano {{sentDate}} ob {{sentTime}}. Termina s temi podatki nismo našli, zato ni odpovedan.",
  flowko_online_check_subject: "Odpoved, preverite termin: {{date}}, {{time}}",
  flowko_online_check_body: "Termina ni bilo mogoče zanesljivo določiti, zato ni odpovedan.",
  flowko_online_cancel_title: "Odpoved termina",
  flowko_online_cancel_when: "Datum in ura termina",
  flowko_online_cancel_when_missing: "Vpišite datum in uro termina.",
  flowko_online_cancel_confirm: "Potrdi odpoved",
  flowko_online_cancel_note: "Odpoved velja tudi kot odstop od pogodbe.",
  flowko_online_cancel_received:
    "Odpoved smo prejeli. Na vpisani e-poštni naslov prejmete sporočilo, ali je termin odpovedan.",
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
  flowko_online_choose_worker: "Izberite izvajalca",
  flowko_online_choose_time: "Izberite čas",
  flowko_online_your_details: "Vaši podatki",
  flowko_online_anyone: "Kdorkoli",
  flowko_online_anyone_note: "Kdorkoli, ime izvajalca bo v potrdilu",
  flowko_online_first_free: "Prvi prosti termin: {{date}}, ob {{time}}",
  flowko_online_first_free_today: "Prvi prosti termin: danes ob {{time}}",
  flowko_online_first_free_tomorrow: "Prvi prosti termin: jutri ob {{time}}",
  flowko_online_none_free: "Ni prostih terminov",
  flowko_online_day_none_free: "{{date}}, ni prostih terminov",
  flowko_online_nothing_free:
    "V naslednjih {{days}} dneh ni prostih terminov. Izberite drugega izvajalca ali pokličite {{phone}}.",
  flowko_online_nothing_free_call: "V naslednjih {{days}} dneh ni prostih terminov. Pokličite {{phone}}.",
  flowko_online_other_worker: "Izberi drugega izvajalca",
  flowko_online_load_failed: "Prostih terminov ni bilo mogoče naložiti.",
  flowko_online_try_again: "Poskusi znova",
  flowko_online_changed: "Ponudba se je medtem spremenila. Preverite izbiro.",
  flowko_online_morning: "Dopoldne",
  flowko_online_afternoon: "Popoldne",
  flowko_online_prev_month: "Prejšnji mesec",
  flowko_online_next_month: "Naslednji mesec",
  flowko_online_next: "Naprej",
  flowko_online_back: "Nazaj",
  flowko_online_when: "{{date}}, ob {{time}}",
  flowko_online_total: "Skupaj",
  flowko_online_name: "Ime in priimek",
  flowko_online_name_missing: "Vpišite ime in priimek.",
  flowko_online_phone: "Telefon",
  flowko_online_phone_missing: "Vpišite telefonsko številko.",
  flowko_online_phone_wrong: "Preverite telefonsko številko.",
  flowko_online_email: "E-pošta",
  flowko_online_email_note: "Na ta naslov prejmete potrdilo in povezavo za odpoved.",
  flowko_online_email_missing: "Vpišite e-poštni naslov.",
  flowko_online_email_wrong: "Preverite e-poštni naslov.",
  flowko_online_book: "Rezerviraj termin",
  flowko_online_booking: "Rezerviram …",
  flowko_online_taken: "Termin ob {{time}} je bil pravkar zaseden. Izberite drug čas.",
  flowko_online_limit:
    "Prek spleta lahko rezervirate največ 3 prihodnje termine. Za dodaten termin pokličite {{phone}}.",
  flowko_online_not_now: "Rezervacija trenutno ni mogoča. Pokličite {{phone}}.",
  flowko_online_save_failed: "Termina ni bilo mogoče rezervirati. Poskusite znova.",
  flowko_online_booked: "Termin je rezerviran",
  flowko_online_booked_mail: "Potrdilo prejmete na {{email}}.",
  flowko_online_booked_link: "Povezava za odpoved je v potrdilu.",
  flowko_online_address: "Naslov",
  flowko_online_another: "Rezerviraj še en termin",
  flowko_online_privacy: "Obvestilo o zasebnosti",
  flowko_online_settings_title: "Spletne rezervacije",
  flowko_online_settings_description: "Stran, na kateri stranke same rezervirajo termin.",
  flowko_online_settings_on: "Stranke lahko rezervirajo termin prek spleta",
  flowko_online_settings_link: "Vaša povezava",
  flowko_online_settings_copied: "Kopirano",
  flowko_online_settings_off_note:
    "Ko so spletne rezervacije izklopljene, je na strani samo vaša telefonska številka. Že rezervirani termini ostanejo v koledarju.",
  flowko_online_settings_email: "E-pošta ob novi spletni rezervaciji",
  flowko_online_settings_email_to: "Prejmete jo na {{email}}.",
  flowko_online_settings_services: "Storitve na spletu",
  flowko_online_settings_services_note: "Pri izklopljenih storitvah piše, naj stranka pokliče.",
  flowko_online_settings_workers: "Delavci na spletu",
  flowko_online_settings_workers_note: "Delavcem, ki niso na spletu, termine še vedno vpisujete sami.",
  flowko_online_settings_missing_phone: "Za vklop vpišite telefonsko številko podjetja.",
  flowko_online_settings_missing_service: "Za vklop izberite vsaj eno storitev in delavca, ki jo opravlja.",
  flowko_online_settings_missing_privacy: "Za vklop dodajte obvestilo o zasebnosti.",
  flowko_online_settings_privacy_link: "Povezava",
  flowko_online_settings_privacy_text: "Besedilo",
  flowko_online_settings_privacy_note: "Stranke ga vidijo, ko vpisujejo podatke.",
  flowko_online_settings_privacy_https: "Vpišite povezavo, ki se začne s https://",
  flowko_online_settings_notice: "Rezervacija najkasneje",
  flowko_online_settings_notice_option_one: "{{count}} uro pred terminom",
  flowko_online_settings_notice_option_two: "{{count}} uri pred terminom",
  flowko_online_settings_notice_option_few: "{{count}} ure pred terminom",
  flowko_online_settings_notice_option_other: "{{count}} ur pred terminom",
  flowko_online_settings_horizon: "Rezervacija vnaprej",
  flowko_online_settings_horizon_option: "največ {{days}} dni",
};

const slovene: Record<string, string> = sl;
const english: Record<string, string> = en;
/** Without the texts for moving a visit, which flowko-u42-texts.test.ts holds just as firmly. */
const onlineKeys = (texts: Record<string, string>) =>
  Object.keys(texts)
    .filter((key) => key.startsWith("flowko_online_") && !key.startsWith("flowko_online_move_"))
    .sort();

describe("the texts of online booking", () => {
  it.each(Object.entries(SL))("%s", (key, text) => {
    expect(slovene[key]).toBe(text);
  });

  it("no text beside the approved ones, and each one in English too", () => {
    expect(onlineKeys(slovene)).toEqual(Object.keys(SL).sort());
    // English has one and other where Slovene has four forms
    expect(onlineKeys(english)).toEqual(
      Object.keys(SL)
        .filter((key) => !/_(two|few)$/.test(key))
        .sort()
    );
  });

  it("the English text takes the same values", () => {
    const values = (text: string) => [...text.matchAll(/{{(\w+)}}/g)].map((m) => m[1]).sort();
    for (const key of onlineKeys(english)) expect(values(english[key])).toEqual(values(SL[key]));
  });

  it("no word the app never uses", () => {
    for (const key of onlineKeys(slovene))
      expect(slovene[key]).not.toMatch(/števk|naročanj|naročil|sestan|npr\./i);
  });

  it("the note at a service's price says that customers see it too", () => {
    expect(slovene.flowko_settings_service_price_hint).toMatch(
      /Ceno vidijo vsi, ki vnašajo termine v koledar, in stranke pri spletni rezervaciji\.$/
    );
    expect(english.flowko_settings_service_price_hint).toMatch(/customers who book online see the price\.$/);
  });
});
