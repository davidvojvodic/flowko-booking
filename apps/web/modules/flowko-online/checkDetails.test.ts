// Flowko U41: what the form of the booking page lets through is what the server accepts, and nothing else: the server
// refuses without naming the field, so a difference would leave a customer without a word about what to correct.
import { parseCustomer } from "@calcom/features/flowkoBusiness/customer";
import { onlineSaveSchema } from "@calcom/lib/flowkoBusiness/onlineRequests";
import { describe, expect, it } from "vitest";
import { checkDetails } from "./checkDetails";

const GOOD = { name: "Katja Novak", phone: "041 123 456", email: "katja@example.com" };
type Details = typeof GOOD;

/** The server's own way with a form: the fields of the request, then the rule for a customer. */
function serverAccepts(details: Details): boolean {
  const { name, phone, email } = onlineSaveSchema.shape;
  const fields = [
    name.safeParse(details.name),
    phone.safeParse(details.phone),
    email.safeParse(details.email),
  ];
  if (fields.some((field) => !field.success)) return false;
  try {
    parseCustomer(details);
    return true;
  } catch {
    return false;
  }
}

const cases: [keyof Details, string, "missing" | "wrong" | undefined][] = [
  ["name", "Katja Novak", undefined],
  ["name", "  Katja  ", undefined],
  ["name", "J.Novak", undefined],
  ["name", "dr.Ana Žagar-Kos", undefined],
  ["name", "Ž".repeat(80), undefined],
  ["name", "", "missing"],
  ["name", "   ", "missing"],
  ["name", "Ž".repeat(81), "missing"],
  ["name", "Katja\u202eNovak", "missing"],
  ["name", "\u200d", "missing"],
  ["name", "salon-lina.si", "missing"],
  ["name", "Katja https://a", "missing"],
  ["phone", "041 123 456", undefined],
  ["phone", " 041/123-456 ", undefined],
  ["phone", "+386 41 123 456", undefined],
  ["phone", "00386 41 123 456", undefined],
  ["phone", "+43 660 1234567", undefined],
  ["phone", "03 492 12 34", undefined],
  ["phone", "", "missing"],
  ["phone", "  ", "missing"],
  ["phone", "041 123", "wrong"],
  ["phone", "041 123 456 789", "wrong"],
  ["phone", "katja", "wrong"],
  ["phone", `041${" ".repeat(40)}123456`, "wrong"],
  ["email", "katja@example.com", undefined],
  ["email", " Katja.Novak+salon@Example.COM ", undefined],
  ["email", "", "missing"],
  ["email", " ", "missing"],
  ["email", "katja", "wrong"],
  ["email", "katja@example", "wrong"],
  ["email", "katja@@example.com", "wrong"],
  ["email", "katja novak@example.com", "wrong"],
  ["email", "katja@žagar.si", "wrong"],
  ["email", "katja@sms.cal.com", "wrong"],
  ["email", "katja@flowko.invalid", "wrong"],
  ["email", `${"k".repeat(250)}@example.com`, "wrong"],
];

describe("the details of a customer (U41)", () => {
  it.each(cases)("%s %j: %s, and the server says the same", (field, value, problem) => {
    const details = { ...GOOD, [field]: value };
    expect(checkDetails(details)).toEqual(problem === undefined ? {} : { [field]: problem });
    expect(serverAccepts(details)).toBe(problem === undefined);
  });

  it("names every field that needs a correction", () => {
    expect(checkDetails({ name: "", phone: "041", email: "" })).toEqual({
      name: "missing",
      phone: "wrong",
      email: "missing",
    });
  });
});
