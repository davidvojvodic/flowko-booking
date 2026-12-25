// Flowko U41: „Odpoved termina“, to cancelling without the e-mail, for a customer who came to the booking page for it.
"use client";

import { useLocale } from "@calcom/lib/hooks/useLocale";
import { FOCUS } from "./theme";

export function CancelLink({ slug }: { slug: string }) {
  const { t } = useLocale();
  return (
    <p>
      <a
        href={`/${slug}/odpoved`}
        className={`text-brand-default inline-flex min-h-11 items-center font-medium underline-offset-2 hover:underline ${FOCUS}`}>
        {t("flowko_online_cancel_title")}
      </a>
    </p>
  );
}
