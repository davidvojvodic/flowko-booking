// Flowko U41: the salon's phone number as a button that calls it.
"use client";

import { printPhone } from "@calcom/lib/flowkoBusiness/printPhone";
import { RAW } from "@calcom/web/lib/flowko/i18nRaw";
import { useLocale } from "@calcom/lib/hooks/useLocale";
import classNames from "@calcom/ui/classNames";
import { PhoneIcon } from "@coss/ui/icons";
import { MAIN_BUTTON, PLAIN_BUTTON } from "./theme";

export const telHref = (phone: string): string => `tel:${phone.replace(/[^\d+]/g, "")}`;

export function PhoneLink({ phone, main = false }: { phone: string; main?: boolean }) {
  const { t } = useLocale();
  return (
    <a
      href={telHref(phone)}
      aria-label={t("flowko_online_call", { phone: printPhone(phone), ...RAW })}
      className={classNames(
        main ? MAIN_BUTTON : PLAIN_BUTTON,
        "shrink-0 tabular-nums",
        !main && "px-3 text-sm"
      )}>
      <PhoneIcon aria-hidden className="size-4 shrink-0" />
      {printPhone(phone)}
    </a>
  );
}
