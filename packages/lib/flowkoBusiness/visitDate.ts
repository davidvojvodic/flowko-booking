// Flowko U41: the date of a visit in words, for the page „Vaš termin“ and the mails about cancelling. Written out here
// because Intl knows a Slovene month only in its basic form and a receipt needs the other one („14. januarja 2027“), and so
// that a server and a browser never write the same date differently. Pure and client-safe.
import type { LocalDate } from "../flowkoSalon";
import { formatHm } from "./desk";
import { todayIn } from "./roster";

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
  return language === "sl" ? `${name}, ${day}. ${monthName}` : `${name}, ${monthName} ${day}`;
}

/** „petek, 15. januar 2027“ */
export function fullVisitDate(date: LocalDate, language: VisitLanguage): string {
  const { year } = parts(date);
  return `${visitDate(date, language)}${language === "sl" ? " " : ", "}${year}`;
}

/** „14. januarja 2027“, as it stands after „Oddano“. */
export function dateOfReceipt(date: LocalDate, language: VisitLanguage): string {
  const { day, month, year } = parts(date);
  return language === "sl" ? `${day}. ${MONTHS_OF[month]} ${year}` : `${MONTHS.en[month]} ${day}, ${year}`;
}

export type ReceiptTimes = { date: string; time: string; sentDate: string; sentTime: string };

/** The values of a receipt's sentence: when the visit is and when its cancellation came in, on the business's clock. */
export function receiptTimes(
  receipt: { start: Date; sent: Date; timeZone: string },
  language: VisitLanguage
): ReceiptTimes {
  const { start, sent, timeZone } = receipt;
  return {
    date: fullVisitDate(todayIn(timeZone, start), language),
    time: formatHm(start.getTime(), timeZone),
    sentDate: dateOfReceipt(todayIn(timeZone, sent), language),
    sentTime: formatHm(sent.getTime(), timeZone),
  };
}
