// Flowko U41: the receipt a customer gets for her own cancellation: which services, when the visit was, and when the
// cancellation came in. Only an event that carries `flowkoCancelReceipt` has it, and the service sets that only for a
// customer's own cancellation; every other cancellation mail is written as before.
import { receiptTimes } from "@calcom/lib/flowkoBusiness/receiptTimes";
import type { CalendarEvent, Person } from "@calcom/types/Calendar";

export function flowkoCancelReceipt(calEvent: CalendarEvent, attendee: Person): string | null {
  const receipt = calEvent.flowkoCancelReceipt;
  if (!receipt) return null;
  const { translate: t, locale } = attendee.language;
  return t("flowko_online_receipt", {
    services: receipt.serviceNames.join(", "),
    ...receiptTimes(
      {
        start: new Date(calEvent.startTime),
        sent: new Date(receipt.cancelledAt),
        timeZone: receipt.timeZone,
      },
      locale === "en" ? "en" : "sl"
    ),
    interpolation: { escapeValue: false },
  });
}
