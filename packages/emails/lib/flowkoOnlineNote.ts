import type { CalendarEvent } from "@calcom/types/Calendar";
import type { TFunction } from "i18next";

/**
 * Flowko U41: the sentences of the booking page (free, not binding, please cancel in time), once more in the customer's
 * confirmation. Only for a visit booked there; the event of every other mail lacks the hours.
 */
export function flowkoOnlineNote(calEvent: CalendarEvent, t: TFunction): string | null {
  const count = calEvent.flowkoOnlineCancelHours;
  return count === undefined
    ? null
    : `${t("flowko_mail_online_free")} ${t("flowko_mail_online_cancel", { count })}`;
}
