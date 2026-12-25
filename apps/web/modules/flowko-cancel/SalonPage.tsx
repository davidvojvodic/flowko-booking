// Flowko U41: the frame of the two pages about cancelling: whose page it is and one card in one column, with the colours
// and measures of the booking page.
"use client";

import type { OnlineSalon } from "@calcom/lib/flowkoBusiness/online";
import type { ReactNode } from "react";
import { COLUMN, SalonHeader } from "../flowko-online/SalonHeader";
import { FOCUS, onlineTheme } from "../flowko-online/theme";

export const HEADING = "text-emphasis text-[22px] font-semibold leading-7 tracking-[-0.01em] outline-none";
export const BUTTON = `border-default bg-default hover:bg-subtle inline-flex min-h-12 items-center justify-center rounded-[10px] border px-5 text-base font-semibold transition-colors duration-150 motion-reduce:transition-none ${FOCUS}`;
/** The button that cancels. */
export const CANCEL_BUTTON = `${BUTTON} text-[#811d1d] aria-disabled:cursor-default aria-disabled:opacity-60`;

export function SalonPage(props: { salon: OnlineSalon; children: ReactNode }) {
  return (
    <div
      style={onlineTheme}
      className="bg-default text-default sm:bg-muted flex min-h-dvh flex-col text-base"
      data-testid="flowko-cancel-page">
      <SalonHeader name={props.salon.name} address={props.salon.address} />
      <main className={`${COLUMN} py-5 sm:py-8`}>
        <div className="sm:bg-default sm:border-subtle flex flex-col items-start gap-5 sm:rounded-xl sm:border sm:p-7">
          {props.children}
        </div>
      </main>
    </div>
  );
}
