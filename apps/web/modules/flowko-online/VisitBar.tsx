// Flowko U41: the bar at the bottom with what is chosen so far: the services, their length and price together. It is
// always on the page for screen readers, which then read each change; it is seen once something is chosen. A step
// puts its button into `children`.
"use client";

import { durationText, type OnlineVisitChoice, priceText } from "@calcom/lib/flowkoBusiness/online";
import type { ReactNode } from "react";

const BAR =
  "border-subtle bg-default sticky bottom-0 -mx-4 flex items-center gap-4 border-t px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:-mx-7 sm:-mb-7 sm:mt-6 sm:rounded-b-xl sm:px-7 sm:py-5";

/** „1 h 45 min · 60 €“; without the price when a service has none. */
export const visitMeta = ({ minutes, priceCents }: OnlineVisitChoice): string =>
  priceCents === null ? durationText(minutes) : `${durationText(minutes)} · ${priceText(priceCents)}`;

export function VisitBar({ visit, children }: { visit: OnlineVisitChoice; children?: ReactNode }) {
  const chosen = visit.services.length > 0;
  return (
    <div className={chosen ? BAR : "sr-only"}>
      <div role="status" className="min-w-0 flex-1">
        {chosen && (
          <>
            <p className="text-emphasis truncate font-semibold">
              {visit.services.map((service) => service.name).join(", ")}
            </p>{" "}
            <p className="text-subtle text-sm tabular-nums">{visitMeta(visit)}</p>
          </>
        )}
      </div>
      {chosen && children}
    </div>
  );
}
