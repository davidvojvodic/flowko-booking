// Flowko U41: the salon's phone number as a button that calls it.
"use client";

import { RAW } from "@calcom/web/lib/flowko/i18nRaw";
import { useLocale } from "@calcom/lib/hooks/useLocale";
import classNames from "@calcom/ui/classNames";
import { PhoneIcon } from "@coss/ui/icons";
import { FOCUS } from "./theme";

export const telHref = (phone: string): string => `tel:${phone.replace(/[^\d+]/g, "")}`;

export function PhoneLink({ phone, main = false }: { phone: string; main?: boolean }) {
  const { t } = useLocale();
  return (
    <a
      href={telHref(phone)}
      aria-label={t("flowko_online_call", { phone, ...RAW })}
      className={classNames(
        "inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-[10px] border px-3 font-medium tabular-nums transition-colors duration-150 motion-reduce:transition-none",
        main
          ? "bg-brand-default text-brand border-brand-default hover:bg-brand-emphasis min-h-12 px-5 text-base font-semibold"
          : "bg-default text-emphasis border-default hover:bg-subtle min-h-11 text-sm",
        FOCUS
      )}>
      <PhoneIcon aria-hidden className="size-4 shrink-0" />
      {phone}
    </a>
  );
}
