// Flowko U41, U42: which visit it is, as every screen behind the link shows it: day and time, services with length and
// price, and the person.
"use client";

import { durationText, priceText } from "@calcom/lib/flowkoBusiness/online";
import type { VisitPage } from "@calcom/lib/flowkoBusiness/onlineCancel";
import { visitDate } from "@calcom/lib/flowkoBusiness/visitDate";
import { useLocale } from "@calcom/lib/hooks/useLocale";
import { CalendarIcon, CheckIcon, MapPinIcon, UserIcon } from "@coss/ui/icons";
import type { ReactNode } from "react";
import { When } from "../flowko-online/When";

export const VISIT_CARD = "border-subtle bg-default flex w-full flex-col gap-3 rounded-xl border p-4";
const ICON = { "aria-hidden": true, className: "size-[18px]" } as const;

/** When the visit is; what else stands there is of `When`. */
export function VisitWhen({ visit, ...rest }: { visit: VisitPage; behind?: string; className?: string }) {
  const { i18n } = useLocale();
  const date = visitDate(visit.date, i18n.language === "en" ? "en" : "sl");
  return <When date={date} time={visit.time} {...rest} />;
}
export const servicesOf = (visit: VisitPage) => visit.services.join(", ");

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
  return (
    <>
      <Row icon={<CheckIcon {...ICON} />} name={t("flowko_online_step_services")}>
        {servicesOf(visit)}{" "}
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
  return (
    <dl className={VISIT_CARD}>
      <Row icon={<CalendarIcon {...ICON} />} name={t("flowko_online_step_time")}>
        <VisitWhen visit={visit} className="text-emphasis font-semibold" />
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
