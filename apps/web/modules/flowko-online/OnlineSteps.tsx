// Flowko U41: where the visitor is on the way to a booked visit.
"use client";

import { useLocale } from "@calcom/lib/hooks/useLocale";
import classNames from "@calcom/ui/classNames";

export const ONLINE_STEPS = ["services", "worker", "time", "details"] as const;
export type OnlineStep = (typeof ONLINE_STEPS)[number];

const STEP_KEYS: Record<OnlineStep, string> = {
  services: "flowko_online_step_services",
  worker: "flowko_online_step_worker",
  time: "flowko_online_step_time",
  details: "flowko_online_step_details",
};

export function OnlineSteps({ current }: { current: OnlineStep }) {
  const { t } = useLocale();
  const at = ONLINE_STEPS.indexOf(current);
  return (
    <ol className="mb-5 grid grid-cols-4 gap-1.5">
      {ONLINE_STEPS.map((step, index) => (
        <li
          key={step}
          aria-current={index === at ? "step" : undefined}
          className={classNames(
            "min-w-0 text-[13px] leading-[18px]",
            index === at ? "text-emphasis font-semibold" : "text-subtle"
          )}>
          <span
            aria-hidden
            className={classNames(
              "mb-1.5 block h-1 rounded-sm transition-colors duration-200 motion-reduce:transition-none",
              index < at && "bg-brand-default/50",
              index === at && "bg-brand-default",
              index > at && "bg-emphasis"
            )}
          />
          {t(STEP_KEYS[step])}
        </li>
      ))}
    </ol>
  );
}
