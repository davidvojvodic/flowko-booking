// Flowko U42: whom to call when a visit cannot be moved by the link; nothing for a salon without a phone number.
"use client";

import { useLocale } from "@calcom/lib/hooks/useLocale";
import { RAW } from "@calcom/web/lib/flowko/i18nRaw";
import { PhoneText } from "../flowko-online/PhoneText";

export function CallToMove({ phone }: { phone: string | null }) {
  const { t } = useLocale();
  if (phone === null) return null;
  return (
    <p>
      <PhoneText
        phone={phone}
        sentence={(number) => t("flowko_online_cancel_move", { phone: number, ...RAW })}
      />
    </p>
  );
}
