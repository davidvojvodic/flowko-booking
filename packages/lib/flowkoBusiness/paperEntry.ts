// Flowko U32c: reads one line of „Prepis iz zvezka“ (time, customer, service) as typed. Pure and client-safe. What is
// not certain is refused, never guessed: the desk shows what was understood before it saves.
import { parsePhoneNumberFromString } from "libphonenumber-js/max";
import { z } from "zod";

const TIME_WITH_SEPARATOR = /^(\d{1,2})[.:,](\d{2})$/;
const TIME_DIGITS = /^(\d{1,2})(\d{2})?$/;

/** "930", "0930", "9.30", "9:30" → "09:30"; "9" → "09:00"; anything else (also "13.5", "24", "9:75") → null. */
export function parseTimeText(text: string): string | null {
  const value = text.trim();
  const match = TIME_WITH_SEPARATOR.exec(value) ?? TIME_DIGITS.exec(value);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2] ?? "0");
  if (hours > 23 || minutes > 59) return null;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

export type CustomerText =
  /** Phone in E.164, e-mail in lower case, as the server stores them; both null = a name only. */
  | { ok: true; name: string; phone: string | null; email: string | null }
  | { ok: false; problem: "no_name" | "bad_phone" | "bad_customer"; name: string };

const NAME_MAX = 80;
// The constructor form: the es5 tsconfig target refuses a `u` literal.
const LETTER = new RegExp("\\p{L}", "u");
/** Digits with the usual phone separators between them; starts with +, ( or a digit and ends with a digit and its
 * punctuation. */
const DIGIT_RUN = /[+(]{0,2}\d(?:[\d\s\-()/.]*\d)?[.,;:]*/g;
/** A phone number has begun: 0, + or ( at the start of a word. */
const PHONE_START = /(?:^|\s)[0+(]/;
const emailSchema = z.string().email().max(254);

const digitsIn = (text: string) => text.replace(/\D/g, "").length;

function phoneIn(run: string): string | null {
  const parsed = parsePhoneNumberFromString(run, "SI");
  return parsed?.isValid() ? parsed.number : null;
}

/** „(041 123 456“ opens a bracket that closes outside the number; it stays, to be removed as a pair. */
const openBracket = (run: string) => (run.split("(").length > run.split(")").length ? "(" : "");

/** What is left of the text without its phone and e-mail: no empty or single brackets, no separators at the ends. */
function tidyName(text: string): string {
  const name = text
    .replace(/\s+/g, " ")
    .replace(/[\s,;:]+(?=[)\]])/g, "")
    .replace(/([([])\s+/g, "$1")
    .replace(/\(\)|\[\]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s,;:\-–/]+|[\s,;:\-–/([]+$/g, "");
  return /[([]/.test(name) ? name : name.replace(/[)\]]/g, "").trim();
}

/**
 * „Ana Novak 041 123 456“ → name and phone; „Ana ana@example.com“ → name and e-mail. One or two digits belong to the
 * name („Ana 2“), unless they begin as a phone number does („Ana 04“); from three on they are a phone number. It must
 * be a whole valid one, so a half-typed number never ends as „no contact“. The phone rules are the server's (customer.ts).
 */
export function parseCustomerText(text: string): CustomerText {
  const words = text.split(/\s+/).filter(Boolean);
  const emails = words
    .filter((w) => w.includes("@"))
    .map((w) => w.replace(/^[<(,;]+|[>),;.]+$/g, "").toLowerCase());
  let rest = words.filter((w) => !w.includes("@")).join(" ");

  const phones: Array<string | null> = [];
  rest = rest.replace(DIGIT_RUN, (text) => {
    const run = text.replace(/[.,;:]+$/, "");
    const bracket = openBracket(run);
    if (digitsIn(run) < 3) {
      if (!PHONE_START.test(run)) return text;
      phones.push(null);
      return ` ${bracket}`;
    }
    const phone = phoneIn(run);
    if (phone) {
      phones.push(phone);
      return ` ${bracket}`;
    }
    // „Ana 2 041 123 456“: a short number in front belongs to the name when the rest is a whole phone number.
    const short = /^(\d{1,2})\s+(.+)$/.exec(run);
    const after = short ? phoneIn(short[2]) : null;
    phones.push(after);
    return short && after ? `${short[1]} ${bracket}` : ` ${bracket}`;
  });

  const name = tidyName(rest);
  if (phones.length > 1 || phones[0] === null) return { ok: false, problem: "bad_phone", name };
  const email = emails[0] ?? null;
  if (
    emails.length > 1 ||
    (email !== null && !emailSchema.safeParse(email).success) ||
    name.length > NAME_MAX
  ) {
    return { ok: false, problem: "bad_customer", name };
  }
  if (!LETTER.test(name)) return { ok: false, problem: "no_name", name };
  return { ok: true, name, phone: phones[0] ?? null, email };
}

/** Lower case without marks: „Striženje“ → "strizenje". */
const plain = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/đ/g, "d")
    .trim();

/** The services this worker does whose name has every typed word (č š ž optional); the name that is the text
 * first, then those that begin with it. */
export function matchServices<S extends { name: string; workerMemberIds: number[] }>(
  text: string,
  services: S[],
  memberId: number
): S[] {
  const query = plain(text);
  const words = query.split(/\s+/).filter(Boolean);
  const found = services.filter(
    (s) => s.workerMemberIds.includes(memberId) && words.every((w) => plain(s.name).includes(w))
  );
  const rank = (s: S) => (plain(s.name) === query ? 0 : plain(s.name).startsWith(query) ? 1 : 2);
  return found.sort((a, b) => rank(a) - rank(b));
}

/** The one service the text can only mean: the only match, or the one with exactly this name. */
export function onlyService<S extends { name: string }>(text: string, matches: S[]): S | undefined {
  const query = plain(text);
  if (query === "") return undefined;
  const same = matches.filter((s) => plain(s.name) === query);
  const named = same.length > 0 ? same : matches;
  return named.length === 1 ? named[0] : undefined;
}

type Contact = { name: string; phone?: string | null; email?: string | null };

/**
 * True when the day already holds this line: an accepted appointment of the same worker, start, end and customer.
 * Asked after a lost answer. The name counts too, because a customer may have nothing else.
 */
export function isAlreadySaved(
  bookings: Array<{ memberId: number; status: string; start: string; end: string; customer: Contact }>,
  line: { workerMemberId: number; start: string; end: string; customer: Contact }
): boolean {
  const same = (a: Contact, b: Contact) =>
    a.name === b.name && (a.phone ?? null) === (b.phone ?? null) && (a.email ?? null) === (b.email ?? null);
  return bookings.some(
    (b) =>
      b.status === "ACCEPTED" &&
      b.memberId === line.workerMemberId &&
      b.start === line.start &&
      b.end === line.end &&
      same(b.customer, line.customer)
  );
}
