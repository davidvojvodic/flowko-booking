// Flowko U41: days and times as the booking page shows them. A day is "YYYY-MM-DD" and a start an ISO time; both are
// read in the salon's time zone, never in the one of the visitor's device. Small on purpose: the page loads no date
// library for it.

/** Languages of the page; English in the order of day and month that is used here. */
const LOCALES: Record<string, string> = { sl: "sl", en: "en-GB" };
const locale = (language: string | undefined): string => LOCALES[language ?? "sl"] ?? "sl";

const DAY_MS = 86_400_000;
const NBSP = String.fromCharCode(0xa0);
const pad = (n: number): string => String(n).padStart(2, "0");
const utc = (date: string): Date => new Date(`${date}T12:00:00Z`);

/** No line breaks inside this text. */
export const inOnePiece = (text: string): string => text.replaceAll(" ", NBSP);

export const addDays = (date: string, days: number): string =>
  new Date(utc(date).getTime() + days * DAY_MS).toISOString().slice(0, 10);

/** Monday = 0. */
export const weekdayIndex = (date: string): number => (utc(date).getUTCDay() + 6) % 7;

export const monthOf = (date: string): string => date.slice(0, 7);

export function addMonths(month: string, months: number): string {
  const [year, number] = month.split("-").map(Number);
  const index = year * 12 + number - 1 + months;
  return `${Math.floor(index / 12)}-${pad((index % 12) + 1)}`;
}

export function monthDates(month: string): string[] {
  const dates: string[] = [];
  for (let date = `${month}-01`; monthOf(date) === month; date = addDays(date, 1)) dates.push(date);
  return dates;
}

/** The day and the clock time of a start in the salon's time zone. */
export function localTime(iso: string, timeZone: string): { date: string; time: string } {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(iso));
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? "";
  return {
    date: `${part("year")}-${part("month")}-${part("day")}`,
    time: `${part("hour")}:${part("minute")}`,
  };
}

/** English goes without the comma after the weekday; browsers do not agree on it. */
function format(date: string, language: string | undefined, options: Intl.DateTimeFormatOptions): string {
  const text = new Intl.DateTimeFormat(locale(language), { ...options, timeZone: "UTC" }).format(utc(date));
  return locale(language) === "sl" ? text : text.replace(",", "");
}

/** „petek, 15. januar“ */
export const dateText = (date: string, language: string | undefined): string =>
  format(date, language, { weekday: "long", day: "numeric", month: "long" });

/** „sob., 16. 1.“ */
export const nearDateText = (date: string, language: string | undefined): string =>
  format(date, language, {
    weekday: "short",
    day: "numeric",
    month: locale(language) === "sl" ? "numeric" : "short",
  });

/** „januar 2027“ */
export const monthText = (month: string, language: string | undefined): string =>
  format(`${month}-01`, language, { month: "long", year: "numeric" });

/** The heads of a week's columns, Monday first. */
export const weekdayTexts = (language: string | undefined): { short: string; long: string }[] =>
  [0, 1, 2, 3, 4, 5, 6].map((index) => {
    const date = addDays("2027-01-18", index); // a Monday
    return {
      short: format(date, language, { weekday: "short" }).replace(".", ""),
      long: format(date, language, { weekday: "long" }),
    };
  });
