// Flowko U41, U42: the month calendar and under it the times of the chosen day, „Dopoldne“ and „Popoldne“, in the salon's
// time zone, with what stands there while they are on their way and when they did not load. It knows nothing of what the
// time is for: the booking page and „Vaš termin“ both use it.
"use client";

import { useLocale } from "@calcom/lib/hooks/useLocale";
import classNames from "@calcom/ui/classNames";
import { useId } from "react";
import { LoadFailed, Loading } from "./LoadFailed";
import { MonthGrid } from "./MonthGrid";
import { dateText, localTime } from "./onlineDates";
import { FOCUS } from "./theme";

function Times(props: {
  title: string;
  starts: { iso: string; time: string }[];
  chosen: string | null;
  onPick: (iso: string) => void;
}) {
  const id = useId();
  if (props.starts.length === 0) return null;
  return (
    <div>
      <h4 id={id} className="text-subtle mb-2 font-medium">
        {props.title}
      </h4>
      <ul aria-labelledby={id} className="grid grid-cols-[repeat(auto-fill,minmax(76px,1fr))] gap-2">
        {props.starts.map(({ iso, time }) => (
          <li key={iso}>
            <button
              type="button"
              aria-pressed={iso === props.chosen}
              onClick={() => props.onPick(iso)}
              className={classNames(
                "min-h-11 w-full scroll-mb-28 rounded-[10px] border font-medium tabular-nums transition-colors duration-150 motion-reduce:transition-none",
                iso === props.chosen
                  ? "bg-brand-default text-brand border-brand-default"
                  : "bg-default text-emphasis border-emphasis hover:bg-subtle hover:border-brand-default",
                FOCUS
              )}>
              {time}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function DayAndTimes(props: {
  timeZone: string;
  /** The first and last day that can be booked. */
  firstDate: string;
  lastDate: string;
  freeDates: string[];
  date: string;
  onPickDay: (date: string) => void;
  /** null = on its way. */
  starts: string[] | null;
  failed: boolean;
  onAgain: () => void;
  chosen: string | null;
  onPickTime: (iso: string) => void;
}) {
  const { t, i18n } = useLocale();
  const starts = (props.starts ?? []).map((iso) => ({ iso, time: localTime(iso, props.timeZone).time }));
  return (
    <>
      <MonthGrid
        firstDate={props.firstDate}
        lastDate={props.lastDate}
        freeDates={props.freeDates}
        value={props.date}
        onPick={props.onPickDay}
      />
      <h3 className="text-emphasis font-semibold">{dateText(props.date, i18n?.language)}</h3>
      {props.failed && <LoadFailed onAgain={props.onAgain} />}
      {!props.failed && props.starts === null && <Loading rows={2} className="h-11" />}
      {props.starts?.length === 0 && <p>{t("flowko_online_none_free")}</p>}
      <Times
        title={t("flowko_online_morning")}
        starts={starts.filter(({ time }) => time < "12:00")}
        chosen={props.chosen}
        onPick={props.onPickTime}
      />
      <Times
        title={t("flowko_online_afternoon")}
        starts={starts.filter(({ time }) => time >= "12:00")}
        chosen={props.chosen}
        onPick={props.onPickTime}
      />
    </>
  );
}
