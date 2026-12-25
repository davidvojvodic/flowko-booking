// Flowko U41, U42: which visit it is, as every screen behind the link shows it: day and time, services with length and
// price, and the person.
"use client";

import { durationText, priceText } from "@calcom/lib/flowkoBusiness/online";
import type { VisitPage } from "@calcom/lib/flowkoBusiness/onlineCancel";
import { visitDate } from "@calcom/lib/flowkoBusiness/visitDate";
import { useLocale } from "@calcom/lib/hooks/useLocale";
import { CalendarIcon, CheckIcon, MapPinIcon, UserIcon } from "@coss/ui/icons";
import type { ReactNode } from "react";
import { useWhen } from "../flowko-online/useWhen";

export const VISIT_CARD = "border-subtle bg-default flex w-full flex-col gap-3 rounded-xl border p-4";
const ICON = { "aria-hidden": true, className: "size-[18px]" } as const;

export function useVisitTexts(visit: VisitPage): { when: string; services: string } {
  const { i18n } = useLocale();
  const when = useWhen();
  return {
    when: when(visitDate(visit.date, i18n.language === "en" ? "en" : "sl"), visit.time),
    services: visit.services.join(", "),
  };
}

function Row(props: { icon: ReactNode; name: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[18px_minmax(0,1fr)] items-start gap-3">
      <dt className="text-subtle pt-[3px]">
        {props.icon}
        <span className="sr-only">{props.name}</span>
      </dt>
      <dd className="[overflow-wrap:anywhere]">{props.children}</dd>
    </div>
  );
}

/** The services with length and price, and the person: what stays the same when a visit is moved. */
export function VisitFacts({ visit }: { visit: VisitPage }) {
  const { t } = useLocale();
  const { services } = useVisitTexts(visit);
  return (
    <>
      <Row icon={<CheckIcon {...ICON} />} name={t("flowko_online_step_services")}>
        {services}{" "}
        <span className="text-subtle block text-sm tabular-nums">
          {durationText(visit.minutes)}
          {visit.priceCents !== null && ` · ${priceText(visit.priceCents)}`}
        </span>
      </Row>
      <Row icon={<UserIcon {...ICON} />} name={t("flowko_online_step_worker")}>
        {visit.worker}
      </Row>
    </>
  );
}

/** `address` = where to come, on the last screen. */
export function VisitCard({ visit, address = null }: { visit: VisitPage; address?: string | null }) {
  const { t } = useLocale();
  const { when } = useVisitTexts(visit);
  return (
    <dl className={VISIT_CARD}>
      <Row icon={<CalendarIcon {...ICON} />} name={t("flowko_online_step_time")}>
        <span className="text-emphasis font-semibold">{when}</span>
      </Row>
      <VisitFacts visit={visit} />
      {address !== null && (
        <Row icon={<MapPinIcon {...ICON} />} name={t("flowko_online_address")}>
          {address}
        </Row>
      )}
    </dl>
  );
}
