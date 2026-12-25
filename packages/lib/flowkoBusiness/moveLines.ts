// Flowko U42: the two lines in a customer's mail about a visit that can be moved by the link: what the link is for, and
// until when it moves the visit. The mail's event carries the hours of the deadline (`moveHours`) only for such a visit
// (packages/features/flowkoBusiness/moveOffer.ts); null = the lines for a visit that is moved by calling. Pure.
import type { TFunction } from "i18next";
import { printPhone } from "./printPhone";

export type MoveLines = {
  /** What the link is for; it stands before the link. */
  here: string;
  /** The words of the link. */
  link: string;
  /** From when on to call instead. */
  call: string;
};

export function moveLines(
  { phone, moveHours }: { phone: string | null; moveHours?: number },
  t: TFunction
): MoveLines | null {
  if (moveHours === undefined || !phone) return null;
  return {
    here: t("flowko_mail_move_here"),
    link: t("flowko_online_visit"),
    call: t("flowko_mail_move_call", {
      count: moveHours,
      phone: printPhone(phone),
      interpolation: { escapeValue: false },
    }),
  };
}
