// Flowko U41: the salon's own privacy notice, wherever a customer types her details. In a new tab, so nothing typed is lost.
"use client";

import { useLocale } from "@calcom/lib/hooks/useLocale";
import { FOCUS } from "./theme";

export function PrivacyLink({ href }: { href: string }) {
  const { t } = useLocale();
  return (
    <p>
      <a
        href={href}
        target="_blank"
        rel="noreferrer"
        className={`text-brand-default inline-flex min-h-11 items-center font-medium underline underline-offset-2 ${FOCUS}`}>
        {t("flowko_online_privacy")}
      </a>
    </p>
  );
}
