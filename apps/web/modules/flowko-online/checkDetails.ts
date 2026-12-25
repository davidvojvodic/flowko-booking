// Flowko U41: what a customer's details still need, by the rules of the save itself (onlineSaveSchema and customer.ts on
// the server). Loaded by the form with import(), never at the top of a file: the rules bring the schema library and
// the phone numbers of every country, which nobody needs before the last step.
import { customerEmail, customerPhone } from "@calcom/lib/flowkoBusiness/customerContact";
import { onlineSaveSchema } from "@calcom/lib/flowkoBusiness/onlineRequests";

export type Details = { name: string; phone: string; email: string };
export type DetailsProblems = Partial<Record<keyof Details, "missing" | "wrong">>;

const { name: nameRule, phone: phoneRule, email: emailRule } = onlineSaveSchema.shape;

export function checkDetails({ name, phone, email }: Details): DetailsProblems {
  const problems: DetailsProblems = {};
  if (!nameRule.safeParse(name).success) problems.name = "missing";
  if (!phoneRule.safeParse(phone).success || customerPhone(phone) === null) {
    problems.phone = phone.trim() === "" ? "missing" : "wrong";
  }
  if (!emailRule.safeParse(email).success || customerEmail(email) === null) {
    problems.email = email.trim() === "" ? "missing" : "wrong";
  }
  return problems;
}
