// Flowko U41: „Nazaj“ above a step; it does what the phone's own back does.
"use client";

import { useLocale } from "@calcom/lib/hooks/useLocale";
import { ArrowLeftIcon } from "@coss/ui/icons";
import { FOCUS } from "./theme";

export function BackButton({ onClick }: { onClick: () => void }) {
  const { t } = useLocale();
  return (
    <button
      type="button"
      onClick={onClick}
      className={`text-brand-default -ml-1 inline-flex min-h-11 items-center gap-1.5 px-1 font-medium underline-offset-2 hover:underline ${FOCUS}`}>
      <ArrowLeftIcon aria-hidden className="size-4" />
      {t("flowko_online_back")}
    </button>
  );
}
