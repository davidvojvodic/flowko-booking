// Flowko U41: the times did not load. Never the same as „nothing is free“, which NothingFree in TimeStep.tsx says.
"use client";

import { useLocale } from "@calcom/lib/hooks/useLocale";
import { RotateCwIcon } from "@coss/ui/icons";
import { HEADING, PLAIN_BUTTON } from "./theme";

export function LoadFailed({ onAgain }: { onAgain: () => void }) {
  const { t } = useLocale();
  return (
    <div className="flex flex-col items-start gap-3">
      <p role="alert">{t("flowko_online_load_failed")}</p>
      <button type="button" onClick={onAgain} className={PLAIN_BUTTON}>
        <RotateCwIcon aria-hidden className="size-4" />
        {t("flowko_online_try_again")}
      </button>
    </div>
  );
}

/** Grey shapes in the place of what is on its way. */
export function Loading({ rows, className }: { rows: number; className: string }) {
  return (
    <div data-testid="flowko-online-loading" aria-busy="true" className="flex flex-col gap-2">
      {Array.from({ length: rows }, (_, row) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: equal shapes that never change places
        <div key={row} className={`bg-emphasis rounded-[10px] motion-safe:animate-pulse ${className}`} />
      ))}
    </div>
  );
}

/** A step whose answer is still missing: the browser's history can lead to it before the times are there. */
export function Waiting(props: { title: string; failed: boolean; onAgain: () => void }) {
  return (
    <div className="flex flex-col gap-4">
      <h2 tabIndex={-1} className={HEADING}>
        {props.title}
      </h2>
      {props.failed ? <LoadFailed onAgain={props.onAgain} /> : <Loading rows={3} className="h-11" />}
    </div>
  );
}
