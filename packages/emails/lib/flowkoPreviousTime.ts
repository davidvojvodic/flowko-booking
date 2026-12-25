import type { CalendarEvent, Person } from "@calcom/types/Calendar";
import { getFormattedDate } from "./utils/date-formatting";

/** Flowko U42: the line with the time before a move by the customer, for the text of the mail; "" in every other mail. */
export function flowkoPreviousTimeLine(calEvent: CalendarEvent, attendee: Person): string {
  const previous = calEvent.flowkoPreviousTime;
  if (!previous) return "";
  const before = { ...calEvent, startTime: previous.start, endTime: previous.end };
  return `\n${attendee.language.translate("flowko_mail_move_from")}: ${getFormattedDate(before, attendee)}`;
}
