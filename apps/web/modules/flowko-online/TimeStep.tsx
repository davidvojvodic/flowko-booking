// Flowko U41: choosing the day in the month calendar and the time under „Dopoldne“ or „Popoldne“, in the salon's time
// zone. The first free day is already chosen. With nothing free in the whole time that can be booked there is no
// calendar, but a way out: another person, or a call.
"use client";

import { useLocale } from "@calcom/lib/hooks/useLocale";
import classNames from "@calcom/ui/classNames";
import { RAW } from "@calcom/web/lib/flowko/i18nRaw";
import { useId } from "react";
import { Loading, LoadFailed } from "./LoadFailed";
import { MonthGrid } from "./MonthGrid";
import { dateText, localTime } from "./onlineDates";
import { PhoneText } from "./PhoneText";
import type { OnlineOverviewOk, OnlinePerson } from "./people";
import { FOCUS, HEADING, PLAIN_BUTTON } from "./theme";

function NothingFree(props: {
  days: number;
  phone: string | null;
  /** Somebody else has a free time. */
  another: boolean;
  onAnother: () => void;
}) {
  const { t } = useLocale();
  const { days, phone, another } = props;
  const key = another ? "flowko_online_nothing_free" : "flowko_online_nothing_free_call";
  return (
    <div className="flex flex-col items-start gap-3">
      <p>
        {phone === null ? (
          t("flowko_online_none_free")
        ) : (
          <PhoneText phone={phone} sentence={(number) => t(key, { days, phone: number, ...RAW })} />
        )}
      </p>
      {another && (
        <button type="button" onClick={props.onAnother} className={PLAIN_BUTTON}>
          {t("flowko_online_other_worker")}
        </button>
      )}
    </div>
  );
}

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

export function TimeStep(props: {
  /** The names of the chosen services. */
  services: string;
  person: OnlinePerson;
  offer: OnlineOverviewOk;
  /** Somebody else has a free time. */
  another: boolean;
  onAnother: () => void;
  phone: string | null;
  /** null = nothing is free. */
  date: string | null;
  onPickDay: (date: string) => void;
  /** null = on its way. */
  starts: string[] | null;
  failed: boolean;
  onAgain: () => void;
  chosen: string | null;
  onPickTime: (iso: string) => void;
}) {
  const { t, i18n } = useLocale();
  const { offer, person, date } = props;
  const starts = (props.starts ?? []).map((iso) => ({ iso, time: localTime(iso, offer.timeZone).time }));
  return (
    <div className="flex flex-col gap-4">
      <div>
        <h2 tabIndex={-1} className={HEADING}>
          {t("flowko_online_choose_time")}
        </h2>
        <p className="text-subtle mt-1 [overflow-wrap:anywhere]">
          {`${props.services} · ${person.name ?? t("flowko_online_anyone")}`}
        </p>
      </div>
      {date === null ? (
        <NothingFree
          days={offer.horizonDays}
          phone={props.phone}
          another={props.another}
          onAnother={props.onAnother}
        />
      ) : (
        <>
          <MonthGrid
            firstDate={offer.firstDate}
            lastDate={offer.lastDate}
            freeDates={person.dates}
            value={date}
            onPick={props.onPickDay}
          />
          <h3 className="text-emphasis font-semibold">{dateText(date, i18n?.language)}</h3>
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
      )}
    </div>
  );
}
