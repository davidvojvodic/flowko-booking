// Flowko U41: the one rule for a customer's phone number and e-mail address, for the server (customer.ts) and for the
// form of the booking page, so both accept the same. Client-safe, but it brings the numbers of every country with it:
// a public page loads it only once there is something to check.
import { parsePhoneNumberFromString } from "libphonenumber-js/max";
import { z } from "zod";

const EMAIL_MAX = 254;
/** The desk-only placeholder domain (U25) and Cal's phone-only attendee domain are never a customer's e-mail. */
const REFUSED_EMAIL_DOMAINS = ["@flowko.invalid", "@sms.cal.com"];
const DEFAULT_COUNTRY = "SI";

const emailSchema = z.string().email();

/** In lower case, or null when it is no address of a customer. */
export function customerEmail(raw: string): string | null {
  const email = raw.trim().toLowerCase();
  if (email.length > EMAIL_MAX || !emailSchema.safeParse(email).success) return null;
  return REFUSED_EMAIL_DOMAINS.some((domain) => email.endsWith(domain)) ? null : email;
}

/** In E.164, without a country code read as a Slovenian number; null when it is no valid number. */
export function customerPhone(raw: string): string | null {
  const parsed = parsePhoneNumberFromString(raw.trim(), DEFAULT_COUNTRY);
  return parsed?.isValid() ? parsed.number : null;
}
