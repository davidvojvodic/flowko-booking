// Flowko U42: a day with its time as a customer reads it, „petek, 15. januar, ob 13:00“. On a narrow phone the line breaks
// after the weekday only, so the date and the time stand together. With very large letters they may not fit into one line:
// then the line breaks between them too, and nothing runs off the screen.
"use client";

import { useLocale } from "@calcom/lib/hooks/useLocale";
import { RAW } from "@calcom/web/lib/flowko/i18nRaw";

export function When(props: {
  /** As the page writes it, with the weekday first. */
  date: string;
  time: string;
  /** What stands right behind it in its sentence, such as the full stop. */
  behind?: string;
  className?: string;
}) {
  const { t } = useLocale();
  const { date, time, behind = "" } = props;
  const [weekday, ...rest] = t("flowko_online_when", { date, time, ...RAW }).split(" ");
  return (
    <span data-testid="flowko-when" className={props.className}>
      {weekday} <span className="inline-block">{`${rest.join(" ")}${behind}`}</span>
    </span>
  );
}
