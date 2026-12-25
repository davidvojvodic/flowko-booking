// Flowko U41: the frame of „Vaš termin“ and of the page for cancelling without the e-mail: whose page it is and one card
// in one column, with the colours and measures of the booking page.
"use client";

import type { OnlineSalon } from "@calcom/lib/flowkoBusiness/online";
import type { ReactNode } from "react";
import { PhoneLink } from "../flowko-online/PhoneLink";
import { COLUMN, SalonHeader } from "../flowko-online/SalonHeader";
import { CARD, FOCUS, onlineTheme, PAGE } from "../flowko-online/theme";

export const BUTTON = `border-default bg-default hover:bg-subtle inline-flex min-h-12 items-center justify-center rounded-[10px] border px-5 text-base font-semibold transition-colors duration-150 motion-reduce:transition-none ${FOCUS}`;
/** The button that cancels. */
export const CANCEL_BUTTON = `${BUTTON} text-error aria-disabled:cursor-default aria-disabled:opacity-60`;

export function SalonPage(props: {
  salon: OnlineSalon;
  /** Above the card: the way back. */
  above?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div style={onlineTheme} className={PAGE} data-testid="flowko-cancel-page">
      <SalonHeader name={props.salon.name} address={props.salon.address}>
        {props.salon.phone !== null && <PhoneLink phone={props.salon.phone} />}
      </SalonHeader>
      <main className={`${COLUMN} py-5 sm:py-8`}>
        {props.above && <div className="mb-3 sm:mb-4">{props.above}</div>}
        <div className={`${CARD} flex flex-col items-start gap-5`}>{props.children}</div>
      </main>
    </div>
  );
}
