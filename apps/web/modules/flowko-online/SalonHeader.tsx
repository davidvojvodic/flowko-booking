// Flowko U41: whose page this is, above everything; on a phone it stays in view with the number that can be called.
"use client";

import type { ReactNode } from "react";

/** The one centred column of every page here. */
export const COLUMN = "mx-auto w-full max-w-[736px] px-4 sm:px-6";

export function SalonHeader(props: { name: string; address: string | null; children?: ReactNode }) {
  return (
    <header className="bg-default border-subtle sticky top-0 z-10 border-b sm:static">
      <div className={`${COLUMN} flex flex-wrap items-center justify-between gap-3 py-3 sm:py-4`}>
        {/* With very large letters the number stands below the name instead of breaking it apart. */}
        <div className="min-w-[min(100%,8rem)] flex-1 [overflow-wrap:anywhere]">
          <h1 className="text-emphasis text-lg font-semibold leading-6">{props.name}</h1>
          {props.address !== null && (
            <p className="text-subtle text-[13px] leading-[18px]">{props.address}</p>
          )}
        </div>
        {props.children}
      </div>
    </header>
  );
}
