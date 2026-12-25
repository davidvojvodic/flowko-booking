// Flowko U27: the customer of a business booking (W4). The desk types a name and an e-mail address and/or a
// phone number; the booking writer needs a name, a normalised e-mail or phone, and the attendee address Cal's
// booking needs (a phone-only customer gets Cal's own sms.cal.com address, which Cal never mails). Pure; every
// refusal is FlowkoBusinessError("bad_customer"), whose message carries no data. Server only.
// Flowko U32b: with an explicit `noContact` a name alone is enough (a copied notebook entry); never by omission.
import { contructEmailFromPhoneNumber } from "@calcom/lib/contructEmailFromPhoneNumber";
import { customerEmail, customerPhone } from "@calcom/lib/flowkoBusiness/customerContact";
import { makeNoContactEmail } from "./deskEmail"; // Flowko U32b
import { FlowkoBusinessError } from "./errors";

export type CustomerInput = {
  name: string;
  email?: string | null;
  phone?: string | null;
  /** Flowko U32b: the desk says this customer has a name only. */
  noContact?: boolean;
};
/** `attendeeEmail` with neither e-mail nor phone = a placeholder of this booking only (U32b). */
export type Customer = { name: string; email: string | null; phone: string | null; attendeeEmail: string };

const NAME_MAX = 80;

function valid(value: string | null): string {
  if (value === null) throw new FlowkoBusinessError("bad_customer");
  return value;
}

/**
 * W4: name trimmed, 1–80 characters; e-mail optional (lowercased, valid, not a placeholder domain); phone
 * optional (parsed with default country SI to E.164, must be valid); at least one of e-mail and phone. The
 * attendee address is the e-mail, else the address Cal builds from the phone.
 * Flowko U32b: `noContact` accepts a name alone, with a fresh placeholder as the attendee address; together with
 * any phone or e-mail it is refused, so a mistyped contact never becomes „no contact“.
 */
export function parseCustomer(input: CustomerInput): Customer {
  const name = typeof input.name === "string" ? input.name.trim() : "";
  if (name.length < 1 || name.length > NAME_MAX) throw new FlowkoBusinessError("bad_customer");

  const rawEmail = typeof input.email === "string" ? input.email.trim() : "";
  const rawPhone = typeof input.phone === "string" ? input.phone.trim() : "";
  // Flowko U32b: exactly one of „no contact“ and a contact.
  if ((rawEmail === "" && rawPhone === "") !== (input.noContact === true)) {
    throw new FlowkoBusinessError("bad_customer");
  }
  if (input.noContact === true) {
    return { name, email: null, phone: null, attendeeEmail: makeNoContactEmail() };
  }

  const email = rawEmail === "" ? null : valid(customerEmail(rawEmail));
  const phone = rawPhone === "" ? null : valid(customerPhone(rawPhone));
  const attendeeEmail = email ?? contructEmailFromPhoneNumber(phone as string);
  return { name, email, phone, attendeeEmail };
}
