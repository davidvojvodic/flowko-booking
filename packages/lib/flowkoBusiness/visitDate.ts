// Flowko U41: the date of a visit in words, for the page „Vaš termin“ and the mails about cancelling. Written out here
// because Intl knows a Slovene month only in its basic form and a receipt needs the other one („14. januarja 2027“), and so
// that a server and a browser never write the same date differently. Pure and client-safe, without a date library.
import type { LocalDate } from "../flowkoSalon";

export type VisitLanguage = "sl" | "en";

const WEEKDAYS: Record<VisitLanguage, string[]> = {
  sl: ["nedelja", "ponedeljek", "torek", "sreda", "četrtek", "petek", "sobota"],
  en: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
};
const MONTHS: Record<VisitLanguage, string[]> = {
  sl: "januar februar marec april maj junij julij avgust september oktober november december".split(" "),
  en: "January February March April May June July August September October November December".split(" "),
};
const MONTHS_OF =
  "januarja februarja marca aprila maja junija julija avgusta septembra oktobra novembra decembra".split(" ");

function parts(date: LocalDate): { weekday: number; day: number; month: number; year: number } {
  const at = new Date(`${date}T12:00:00Z`);
  return {
    weekday: at.getUTCDay(),
    day: at.getUTCDate(),
    month: at.getUTCMonth(),
    year: at.getUTCFullYear(),
  };
}

/** „petek, 15. januar“ */
export function visitDate(date: LocalDate, language: VisitLanguage): string {
  const { weekday, day, month } = parts(date);
  const [name, monthName] = [WEEKDAYS[language][weekday], MONTHS[language][month]];
  return language === "sl" ? `${name}, ${day}. ${monthName}` : `${name} ${day} ${monthName}`;
}

/** „petek, 15. januar 2027“ */
export function fullVisitDate(date: LocalDate, language: VisitLanguage): string {
  return `${visitDate(date, language)} ${parts(date).year}`;
}

/** „22. 1.“, where only little room is left, as in a subject. */
export function shortVisitDate(date: LocalDate): string {
  const { day, month } = parts(date);
  return `${day}. ${month + 1}.`;
}

/** „14. januarja 2027“, as it stands after „Oddano“. */
export function dateOfReceipt(date: LocalDate, language: VisitLanguage): string {
  const { day, month, year } = parts(date);
  return language === "sl" ? `${day}. ${MONTHS_OF[month]} ${year}` : `${day} ${MONTHS.en[month]} ${year}`;
}
