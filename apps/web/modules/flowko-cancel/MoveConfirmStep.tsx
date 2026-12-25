// Flowko U42: „Potrdite novi termin“: from when to when, and what stays the same. Nothing is saved before the button here.
"use client";

import type { VisitPage } from "@calcom/lib/flowkoBusiness/onlineCancel";
import { useLocale } from "@calcom/lib/hooks/useLocale";
import { type MouseEvent, useEffect, useRef } from "react";
import { dateText, localTime } from "../flowko-online/onlineDates";
import { HEADING, MAIN_BUTTON } from "../flowko-online/theme";
import { When } from "../flowko-online/When";
import { VISIT_CARD, VisitFacts, VisitWhen } from "./VisitCard";

/**
 * The button appears where a time was a moment ago, so the second tap of a double tap would move the visit before anything
 * here was read. A key press (`detail` 0) starts from the heading and cannot land here by itself.
 */
const TOO_SOON_MS = 400;

export function MoveConfirmStep(props: {
  visit: VisitPage;
  timeZone: string;
  /** The new start (ISO). */
  start: string;
  /** A move is on its way. */
  busy: boolean;
  /** This time was tried: the visit was not moved, or nobody knows. */
  problem: "failed" | "unknown" | null;
  onConfirm: () => void;
}) {
  const { t, i18n } = useLocale();
  const { visit, busy, problem } = props;
  const { date, time } = localTime(props.start, props.timeZone);
  const shownAt = useRef(0);
  useEffect(() => {
    shownAt.current = performance.now();
  }, []);
  const confirm = ({ detail }: MouseEvent) => {
    if (detail === 0 || performance.now() - shownAt.current >= TOO_SOON_MS) props.onConfirm();
  };
  return (
    <div className="flex w-full flex-col gap-5">
      <h2 tabIndex={-1} className={HEADING}>
        {t("flowko_online_move_confirm_title")}
      </h2>
      <dl className={VISIT_CARD}>
        <div>
          <dt className="text-subtle text-sm">{t("flowko_online_move_from")}</dt>
          <dd>
            <VisitWhen visit={visit} />
          </dd>
        </div>
        <div className="border-subtle border-b pb-3">
          <dt className="text-subtle text-sm">{t("flowko_online_move_to")}</dt>
          <dd className="text-emphasis text-lg font-semibold">
            <When date={dateText(date, i18n?.language)} time={time} />
          </dd>
        </div>
        <VisitFacts visit={visit} />
      </dl>
      {problem !== null && (
        <p role="alert" className="text-error">
          {t(problem === "failed" ? "flowko_online_move_failed" : "flowko_online_move_unknown")}
        </p>
      )}
      <button
        type="button"
        aria-disabled={busy || undefined}
        onClick={confirm}
        className={`${MAIN_BUTTON} w-full aria-disabled:cursor-default aria-disabled:opacity-70 sm:w-auto sm:self-start`}>
        {t(busy ? "flowko_online_move_moving" : "flowko_online_move_confirm")}
      </button>
    </div>
  );
}
