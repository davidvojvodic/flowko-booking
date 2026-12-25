import type { CalendarEvent } from "@calcom/types/Calendar";
import type { TFunction } from "i18next";

/**
 * Flowko U41: the sentences of the booking page (free, not binding, please cancel in time), once more in the customer's
 * confirmation. Only for a visit booked there; the event of every other mail lacks the hours. U42: it speaks of moving
 * when the link in the same mail does (moveHours).
 */
export function flowkoOnlineNote(calEvent: CalendarEvent, t: TFunction): string | null {
  const count = calEvent.flowkoOnlineCancelHours;
  if (count === undefined) return null;
  const canMove = calEvent.flowkoBusiness?.moveHours !== undefined;
  const inTime = t(canMove ? "flowko_mail_online_move" : "flowko_mail_online_cancel", { count });
  return `${t("flowko_mail_online_free")} ${inTime}`;
}
