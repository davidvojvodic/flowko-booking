// Flowko U42: „Potrdite novi termin“: from when to when, and what stays the same. Nothing is saved before the button here.
"use client";

import type { VisitPage } from "@calcom/lib/flowkoBusiness/onlineCancel";
import { useLocale } from "@calcom/lib/hooks/useLocale";
import { dateText, localTime } from "../flowko-online/onlineDates";
import { HEADING, MAIN_BUTTON } from "../flowko-online/theme";
import { useWhen } from "../flowko-online/useWhen";
import { useVisitTexts, VISIT_CARD, VisitFacts } from "./VisitCard";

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
  const { when: present } = useVisitTexts(visit);
  const when = useWhen();
  const { date, time } = localTime(props.start, props.timeZone);
  return (
    <div className="flex w-full flex-col gap-5">
      <h2 tabIndex={-1} className={HEADING}>
        {t("flowko_online_move_confirm_title")}
      </h2>
      <dl className={VISIT_CARD}>
        <div>
          <dt className="text-subtle text-sm">{t("flowko_online_move_from")}</dt>
          <dd>{present}</dd>
        </div>
        <div className="border-subtle border-b pb-3">
          <dt className="text-subtle text-sm">{t("flowko_online_move_to")}</dt>
          <dd className="text-emphasis text-lg font-semibold">
            {when(dateText(date, i18n?.language), time)}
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
        onClick={props.onConfirm}
        className={`${MAIN_BUTTON} w-full aria-disabled:cursor-default aria-disabled:opacity-70 sm:w-auto sm:self-start`}>
        {t(busy ? "flowko_online_move_moving" : "flowko_online_move_confirm")}
      </button>
    </div>
  );
}
