// Flowko U41: where the visitor is on the way to a booked visit. A finished step leads back to it.
"use client";

import { useLocale } from "@calcom/lib/hooks/useLocale";
import classNames from "@calcom/ui/classNames";
import { FOCUS } from "./theme";
import { indexOf, ONLINE_STEPS, type OnlineStep } from "./visitSteps";

const STEP_KEYS: Record<OnlineStep, string> = {
  services: "flowko_online_step_services",
  worker: "flowko_online_step_worker",
  time: "flowko_online_step_time",
  details: "flowko_online_step_details",
};

export function OnlineSteps(props: { current: OnlineStep; onBackTo: (step: OnlineStep) => void }) {
  const { t } = useLocale();
  const at = indexOf(props.current);
  return (
    <ol className="grid grid-cols-4 gap-1.5">
      {ONLINE_STEPS.map((step, index) => {
        const content = (
          <>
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
          </>
        );
        return (
          <li
            key={step}
            aria-current={index === at ? "step" : undefined}
            className={classNames(
              "min-w-0 text-[13px] leading-[18px]",
              index === at ? "text-emphasis font-semibold" : "text-subtle",
              index >= at && "pt-2.5"
            )}>
            {index < at ? (
              <button
                type="button"
                onClick={() => props.onBackTo(step)}
                className={classNames(
                  // a column, because a button centres what is lower than itself
                  "hover:text-brand-default flex min-h-11 w-full flex-col pt-2.5 text-left transition-colors duration-150 motion-reduce:transition-none",
                  FOCUS
                )}>
                {content}
              </button>
            ) : (
              content
            )}
          </li>
        );
      })}
    </ol>
  );
}
