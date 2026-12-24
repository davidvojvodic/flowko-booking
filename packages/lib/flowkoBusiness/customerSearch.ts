// Flowko U35: what a typed text means in „Poišči stranko“. Shared, so the panel asks for more letters exactly when the
// server would not search. Pure and client-safe.
import { typedPhoneDigits, withoutPhonePrefix } from "./desk";

/** The longest search text; the route's input is capped with it too. */
export const CUSTOMER_SEARCH_MAX = 80;
const MIN_LETTERS = 2;
const MIN_DIGITS = 3;

/** How many past visits of a customer come at a time. */
export const PAST_VISITS_PAGE = 5;

/** `phonePart` = what the stored phone has to contain: the typed digits, or a whole stored phone. */
export type CustomerSearch = { phonePart: string } | { words: string[] };

const FOLDED: Record<string, string> = { č: "c", ć: "c", š: "s", ž: "z", đ: "d" };

/** Lower case, with č ć š ž đ as c c s z d: „Kovač“ and „kovac“ are the same name to somebody typing in a hurry. */
export function foldName(text: string): string {
  return text.toLowerCase().replace(/[čćšžđ]/g, (letter) => FOLDED[letter]);
}

/** A phone search from 3 typed digits on, a name search from 2 letters on, else null. */
export function parseCustomerSearch(text: string): CustomerSearch | null {
  const query = text.trim();
  if (query.length > CUSTOMER_SEARCH_MAX) return null;
  const typed = typedPhoneDigits(query);
  // Counted as typed: „040“ is three digits, although the 0 is not searched for.
  if (typed !== null) return typed.length < MIN_DIGITS ? null : { phonePart: withoutPhonePrefix(typed) };
  // Only a letter has a case (the ES5 build has no `u` flag for \p{L}).
  const letters = Array.from(query).filter((ch) => ch.toLowerCase() !== ch.toUpperCase()).length;
  if (letters < MIN_LETTERS) return null;
  return { words: foldName(query).split(/\s+/) };
}
