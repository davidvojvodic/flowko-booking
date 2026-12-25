// Flowko U42: a day with its time as a customer reads it, „petek, 15. januar, ob 13:00“. On a narrow phone the line breaks
// after the weekday only, so the date and the time always stand together.
"use client";

import { useLocale } from "@calcom/lib/hooks/useLocale";
import { RAW } from "@calcom/web/lib/flowko/i18nRaw";
import { inOnePiece } from "./onlineDates";

/** `date` as the page writes it, with the weekday first. */
export function useWhen(): (date: string, time: string) => string {
  const { t } = useLocale();
  return (date, time) => {
    const [weekday, ...rest] = t("flowko_online_when", { date, time, ...RAW }).split(" ");
    return `${weekday} ${inOnePiece(rest.join(" "))}`;
  };
}
