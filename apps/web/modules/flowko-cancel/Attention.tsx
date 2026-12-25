// Flowko U41, U42: something about the visit a customer should read before the buttons.
"use client";

import type { ReactNode } from "react";

/** `news` = it was not there when the page was opened, so it is read out; as an alert when something did not work. */
export function Attention(props: { icon: ReactNode; news?: "status" | "alert"; children: ReactNode }) {
  return (
    <div className="flex w-full items-start gap-2.5 rounded-[10px] border border-[#e3c17c] bg-[#fff8e8] px-3.5 py-3 text-[#5a3d00]">
      <span className="mt-[3px] shrink-0">{props.icon}</span>
      <p role={props.news} className="min-w-0">
        {props.children}
      </p>
    </div>
  );
}
