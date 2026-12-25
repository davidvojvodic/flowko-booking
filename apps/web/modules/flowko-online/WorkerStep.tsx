// Flowko U41: choosing the person, each with their first free time. Only people who do all chosen services are in the
// answer; a tap leads on to the times.
"use client";

import { useLocale } from "@calcom/lib/hooks/useLocale";
import classNames from "@calcom/ui/classNames";
import { RAW } from "@calcom/web/lib/flowko/i18nRaw";
import { ChevronRightIcon, UsersIcon } from "@coss/ui/icons";
import { useId } from "react";
import { Loading, LoadFailed } from "./LoadFailed";
import { addDays, localTime, nearDateText } from "./onlineDates";
import { type OnlineOverviewOk, type OnlinePerson, peopleOf } from "./people";
import { FOCUS, HEADING, LIST } from "./theme";
import type { WorkerChoice } from "./visitSteps";

const NBSP = String.fromCharCode(0xa0);
/** What follows the colon stays on one line: on a narrow phone the hour does not stand alone below the day. */
function inOnePiece(text: string): string {
  const [label, ...rest] = text.split(": ");
  return [label, ...rest.map((part) => part.replaceAll(" ", NBSP))].join(": ");
}

function FirstFree({ start, offer }: { start: string | null; offer: OnlineOverviewOk }) {
  const { t, i18n } = useLocale();
  if (start === null) return <>{t("flowko_online_none_free")}</>;
  const { date, time } = localTime(start, offer.timeZone);
  // the first day of the answer is today at the salon
  if (date === offer.firstDate) return <>{t("flowko_online_first_free_today", { time, ...RAW })}</>;
  if (date === addDays(offer.firstDate, 1))
    return <>{t("flowko_online_first_free_tomorrow", { time, ...RAW })}</>;
  return (
    <>
      {inOnePiece(t("flowko_online_first_free", { date: nearDateText(date, i18n?.language), time, ...RAW }))}
    </>
  );
}

function PersonRow(props: {
  person: OnlinePerson;
  offer: OnlineOverviewOk;
  chosen: boolean;
  onTap: () => void;
}) {
  const { t } = useLocale();
  const { person, chosen } = props;
  return (
    <button
      type="button"
      aria-pressed={chosen}
      onClick={props.onTap}
      className={classNames(
        // scroll margins: a row that takes focus is never under the header or the bar
        "group grid min-h-[68px] w-full scroll-mb-28 scroll-mt-24 grid-cols-[44px_minmax(0,1fr)_20px] items-center gap-3 px-3.5 py-2 text-left transition-colors duration-150 motion-reduce:transition-none",
        chosen ? "bg-subtle" : "bg-default hover:bg-cal-muted",
        FOCUS,
        "focus-visible:-outline-offset-2"
      )}>
      <span
        aria-hidden
        data-initial={person.name?.trim().charAt(0).toLocaleUpperCase()}
        className={classNames(
          "bg-emphasis text-emphasis grid size-11 place-items-center rounded-full font-semibold",
          // only with a name: an empty one would still take a row and push the picture down
          person.name !== null && "before:content-[attr(data-initial)]"
        )}>
        {person.name === null && <UsersIcon className="size-5" />}
      </span>
      <span className="min-w-0 [overflow-wrap:anywhere]">
        <span className="text-emphasis block font-semibold">{person.name ?? t("flowko_online_anyone")}</span>{" "}
        <span className="text-subtle block text-sm tabular-nums">
          <FirstFree start={person.firstStart} offer={props.offer} />
        </span>
      </span>
      <ChevronRightIcon
        aria-hidden
        className="text-subtle group-hover:text-brand-default size-5 transition-colors duration-150 motion-reduce:transition-none"
      />
    </button>
  );
}

export function WorkerStep(props: {
  /** null = on its way. */
  offer: OnlineOverviewOk | null;
  failed: boolean;
  onAgain: () => void;
  chosen: WorkerChoice | null;
  onPick: (choice: WorkerChoice) => void;
}) {
  const { t } = useLocale();
  const { offer } = props;
  const id = useId();
  return (
    <div className="flex flex-col gap-4">
      <h2 id={id} tabIndex={-1} className={HEADING}>
        {t("flowko_online_choose_worker")}
      </h2>
      {props.failed && <LoadFailed onAgain={props.onAgain} />}
      {!props.failed && offer === null && <Loading rows={3} className="h-[68px]" />}
      {offer !== null && (
        <ul aria-labelledby={id} className={LIST}>
          {peopleOf(offer).map((person) => (
            <li key={person.choice}>
              <PersonRow
                person={person}
                offer={offer}
                chosen={person.choice === props.chosen}
                onTap={() => props.onPick(person.choice)}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
