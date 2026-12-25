// Flowko U41: the month calendar of the step „Čas“, from the first to the last day that can be booked. A day without a
// free time cannot be chosen; it takes the focus of the arrow keys all the same, so a screen reader can read why. Keys:
// arrows, Home and End (week), Page Up and Page Down (month), Enter or Space. Its own small component, because the
// app's month picker brings its date libraries with it.
"use client";

import { useLocale } from "@calcom/lib/hooks/useLocale";
import classNames from "@calcom/ui/classNames";
import { RAW } from "@calcom/web/lib/flowko/i18nRaw";
import { ChevronLeftIcon, ChevronRightIcon } from "@coss/ui/icons";
import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import {
  addDays,
  addMonths,
  dateText,
  monthDates,
  monthOf,
  monthText,
  weekdayIndex,
  weekdayTexts,
} from "./onlineDates";
import { FOCUS } from "./theme";

/** The same day another month, or that month's last day. */
function sameDayIn(date: string, months: number): string {
  const dates = monthDates(addMonths(monthOf(date), months));
  return dates[Math.min(Number(date.slice(8)), dates.length) - 1];
}

const MOVES: Record<string, (date: string) => string> = {
  ArrowLeft: (date) => addDays(date, -1),
  ArrowRight: (date) => addDays(date, 1),
  ArrowUp: (date) => addDays(date, -7),
  ArrowDown: (date) => addDays(date, 7),
  Home: (date) => addDays(date, -weekdayIndex(date)),
  End: (date) => addDays(date, 6 - weekdayIndex(date)),
  PageUp: (date) => sameDayIn(date, -1),
  PageDown: (date) => sameDayIn(date, 1),
};

/** The days of a month in rows from Monday to Sunday; null = a cell before the first or after the last day. */
function weeksOf(month: string): (string | null)[][] {
  const dates = monthDates(month);
  const cells: (string | null)[] = [...Array<null>(weekdayIndex(dates[0])).fill(null), ...dates];
  while (cells.length % 7 > 0) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, week) => cells.slice(week * 7, week * 7 + 7));
}

function MonthButton(props: { to: "prev" | "next"; off: boolean; onClick: () => void }) {
  const { t } = useLocale();
  const Icon = props.to === "prev" ? ChevronLeftIcon : ChevronRightIcon;
  return (
    <button
      type="button"
      aria-label={t(props.to === "prev" ? "flowko_online_prev_month" : "flowko_online_next_month")}
      // not `disabled`: the button keeps the focus when it reaches the last month
      aria-disabled={props.off || undefined}
      onClick={props.off ? undefined : props.onClick}
      className={classNames(
        "text-emphasis grid min-h-11 min-w-11 place-items-center rounded-[10px] transition-colors duration-150 motion-reduce:transition-none",
        props.off ? "cursor-default opacity-40" : "hover:bg-subtle",
        FOCUS
      )}>
      <Icon aria-hidden className="size-5" />
    </button>
  );
}

export function MonthGrid(props: {
  /** The first and last day that can be booked. */
  firstDate: string;
  lastDate: string;
  freeDates: string[];
  value: string;
  onPick: (date: string) => void;
}) {
  const { t, i18n } = useLocale();
  const { firstDate, lastDate, value } = props;
  const language = i18n?.language;
  const id = useId();
  const [month, setMonth] = useState(monthOf(value));
  /** Where the keys have led; null = the grid is entered at the chosen or the first free day. */
  const [cursor, setCursor] = useState<string | null>(null);
  const grid = useRef<HTMLTableElement>(null);
  const moved = useRef(false);

  useEffect(() => {
    if (!moved.current || cursor === null) return;
    moved.current = false;
    grid.current?.querySelector<HTMLElement>(`[data-date="${cursor}"]`)?.focus();
  }, [cursor]);

  const heads = weekdayTexts(language);
  const free = new Set(props.freeDates);
  const shown = monthDates(month).filter((date) => date >= firstDate && date <= lastDate);
  const entry =
    [cursor, value].find((date) => date !== null && monthOf(date) === month) ??
    shown.find((date) => free.has(date)) ??
    shown[0];

  function showMonth(next: string) {
    setCursor(null);
    setMonth(next);
  }

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>, date: string) {
    const move = MOVES[event.key];
    if (!move || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    const target = move(date);
    const next = target < firstDate ? firstDate : target > lastDate ? lastDate : target;
    moved.current = next !== cursor;
    setMonth(monthOf(next));
    setCursor(next);
  }

  return (
    <div>
      <div className="flex items-center justify-between">
        <MonthButton
          to="prev"
          off={month <= monthOf(firstDate)}
          onClick={() => showMonth(addMonths(month, -1))}
        />
        <h3 id={id} aria-live="polite" className="text-emphasis text-base font-semibold">
          {monthText(month, language)}
        </h3>
        <MonthButton
          to="next"
          off={month >= monthOf(lastDate)}
          onClick={() => showMonth(addMonths(month, 1))}
        />
      </div>
      <table
        ref={grid}
        role="grid"
        aria-labelledby={id}
        className="-mx-1 w-[calc(100%+0.5rem)] table-fixed border-separate border-spacing-1">
        <thead>
          <tr>
            {heads.map((day) => (
              <th
                key={day.long}
                scope="col"
                abbr={day.long}
                className="text-subtle h-7 text-center text-[13px] font-normal">
                {day.short}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weeksOf(month).map((week) => (
            <tr key={week.find((date) => date !== null)}>
              {week.map((date, column) => {
                if (date === null) return <td key={heads[column].long} role="gridcell" />;
                const isFree = free.has(date);
                const chosen = date === value;
                const text = dateText(date, language);
                return (
                  <td key={date} role="gridcell" aria-selected={chosen} className="p-0">
                    <button
                      type="button"
                      data-date={date}
                      tabIndex={date === entry ? 0 : -1}
                      aria-label={isFree ? text : t("flowko_online_day_none_free", { date: text, ...RAW })}
                      aria-disabled={!isFree || undefined}
                      onClick={isFree ? () => props.onPick(date) : undefined}
                      onKeyDown={(event) => onKeyDown(event, date)}
                      className={classNames(
                        "grid min-h-11 w-full place-items-center rounded-[10px] tabular-nums transition-colors duration-150 motion-reduce:transition-none",
                        chosen && "bg-brand-default text-brand font-semibold",
                        !chosen && isFree && "bg-emphasis hover:bg-brand-subtle text-emphasis font-semibold",
                        !chosen && !isFree && "text-subtle cursor-default",
                        FOCUS
                      )}>
                      {Number(date.slice(8))}
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
