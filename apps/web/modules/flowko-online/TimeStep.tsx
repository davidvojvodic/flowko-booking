// Flowko U41: choosing the day and the time of a booking. The first free day is already chosen. With nothing free in the
// whole time that can be booked there is no calendar, but a way out: another person, or a call.
"use client";

import { useLocale } from "@calcom/lib/hooks/useLocale";
import { RAW } from "@calcom/web/lib/flowko/i18nRaw";
import { DayAndTimes } from "./DayAndTimes";
import { PhoneText } from "./PhoneText";
import type { OnlineOverviewOk, OnlinePerson } from "./people";
import { HEADING, PLAIN_BUTTON } from "./theme";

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
  const { t } = useLocale();
  const { offer, person, date } = props;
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
        <DayAndTimes
          timeZone={offer.timeZone}
          firstDate={offer.firstDate}
          lastDate={offer.lastDate}
          freeDates={person.dates}
          date={date}
          onPickDay={props.onPickDay}
          starts={props.starts}
          failed={props.failed}
          onAgain={props.onAgain}
          chosen={props.chosen}
          onPickTime={props.onPickTime}
        />
      )}
    </div>
  );
}
