// Flowko U41: the values in the sentence of a receipt for a cancellation, on the business's clock.
import { formatHm } from "./desk";
import { todayIn } from "./roster";
import { dateOfReceipt, fullVisitDate, type VisitLanguage } from "./visitDate";

export type ReceiptTimes = { date: string; time: string; sentDate: string; sentTime: string };

/** When the visit is and when its cancellation came in. */
export function receiptTimes(
  receipt: { start: Date; sent: Date; timeZone: string },
  language: VisitLanguage
): ReceiptTimes {
  const { start, sent, timeZone } = receipt;
  return {
    date: fullVisitDate(todayIn(timeZone, start), language),
    time: formatHm(start.getTime(), timeZone),
    sentDate: dateOfReceipt(todayIn(timeZone, sent), language),
    sentTime: formatHm(sent.getTime(), timeZone),
  };
}
