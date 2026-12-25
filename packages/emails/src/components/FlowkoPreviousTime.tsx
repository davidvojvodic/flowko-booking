import dayjs from "@calcom/dayjs";
import "@calcom/dayjs/locales";
import type { TimeFormat } from "@calcom/lib/timeFormat";
import type { CalendarEvent } from "@calcom/types/Calendar";
import type { TFunction } from "i18next";
import { Info } from "./Info";

/** Flowko U42: the time a visit had before the customer moved it, written like the row „Kdaj“ above it. */
export function FlowkoPreviousTime(props: {
  previous: CalendarEvent["flowkoPreviousTime"];
  timeZone: string;
  t: TFunction;
  locale: string;
  timeFormat: TimeFormat;
}) {
  const { previous, timeZone, t, locale, timeFormat } = props;
  if (!previous) return null;
  const at = (time: string, format: string) => dayjs(time).tz(timeZone).locale(locale).format(format);
  return (
    <Info
      label={t("flowko_mail_move_from")}
      description={`${at(previous.start, `dddd, LL | ${timeFormat}`)} - ${at(previous.end, timeFormat)}`}
      withSpacer
    />
  );
}
