// Flowko U41: a sentence with the salon's phone number in it, which can be tapped to call.
"use client";

import { useLocale } from "@calcom/lib/hooks/useLocale";
import classNames from "@calcom/ui/classNames";
import { RAW } from "@calcom/web/lib/flowko/i18nRaw";
import { telHref } from "../flowko-online/PhoneLink";
import { FOCUS } from "../flowko-online/theme";

/** A control character no translation or number contains: marks where the link goes. */
const PHONE_MARK = "\u0001";

export function PhoneSentence({ textKey, phone }: { textKey: string; phone: string }) {
  const { t } = useLocale();
  const [before, after] = t(textKey, { phone: PHONE_MARK, ...RAW }).split(PHONE_MARK);
  return (
    <p>
      {before}
      <a
        href={telHref(phone)}
        className={classNames(
          "text-brand-default inline-flex min-h-11 items-center whitespace-nowrap font-medium tabular-nums underline-offset-2 hover:underline",
          FOCUS
        )}>
        {phone}
      </a>
      {after}
    </p>
  );
}
