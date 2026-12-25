// Flowko U41: a sentence with the salon's phone number in it, which can be called. What stands right behind the number
// (the full stop) never falls onto a line of its own.
"use client";

import { printPhone } from "@calcom/lib/flowkoBusiness/printPhone";
import classNames from "@calcom/ui/classNames";
import { telHref } from "./PhoneLink";
import { FOCUS } from "./theme";

/** A control character that no translation or name contains; `sentence` puts it where the number goes. */
const PHONE_MARK = "\u0001";

export function PhoneText({ phone, sentence }: { phone: string; sentence: (phone: string) => string }) {
  const [before, after] = sentence(PHONE_MARK).split(PHONE_MARK);
  const [behind] = after.match(/^\S*/) ?? [""];
  return (
    <>
      {before}
      <span className="whitespace-nowrap">
        <a
          href={telHref(phone)}
          className={classNames(
            "text-brand-default inline-flex min-h-11 items-center font-medium tabular-nums underline-offset-2 hover:underline",
            FOCUS
          )}>
          {printPhone(phone)}
        </a>
        {behind}
      </span>
      {after.slice(behind.length)}
    </>
  );
}
