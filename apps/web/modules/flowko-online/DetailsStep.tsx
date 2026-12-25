// Flowko U41: the last step: the whole choice once more, and what a customer should know before they book (free, not
// binding, please move or cancel in time, the salon's own privacy notice). The notice opens in a new tab, so nothing typed
// here is lost.
"use client";

import { durationText, type OnlineVisitChoice, priceText } from "@calcom/lib/flowkoBusiness/online";
import { useLocale } from "@calcom/lib/hooks/useLocale";
import { CalendarIcon, UserIcon } from "@coss/ui/icons";
import type { ReactNode } from "react";
import { dateText, localTime } from "./onlineDates";
import { PrivacyLink } from "./PrivacyLink";
import { HEADING } from "./theme";
import { useWhen } from "./useWhen";

const LINE = "flex justify-between gap-4";
const price = (cents: number | null) => (cents === null ? "" : priceText(cents));

export function Fact({ icon, name, children }: { icon: ReactNode; name: string; children: ReactNode }) {
  return (
    <div className="flex items-start gap-2.5">
      <dt className="mt-0.5 shrink-0">
        {icon}
        <span className="sr-only">{name}</span>
      </dt>
      <dd className="min-w-0 [overflow-wrap:anywhere]">{children}</dd>
    </div>
  );
}

export function DetailsSummary(props: {
  visit: OnlineVisitChoice;
  start: string;
  timeZone: string;
  /** null = „Kdorkoli“. */
  worker: string | null;
}) {
  const { t, i18n } = useLocale();
  const { visit } = props;
  const when = useWhen();
  const { date, time } = localTime(props.start, props.timeZone);
  return (
    <dl
      data-testid="flowko-online-summary"
      className="border-subtle flex flex-col gap-2 rounded-xl border p-4">
      {visit.services.map((service) => (
        <div key={service.id} className={LINE}>
          <dt className="text-emphasis min-w-0 font-semibold [overflow-wrap:anywhere]">{service.name}</dt>
          <dd className="tabular-nums">{price(service.priceCents)}</dd>
        </div>
      ))}
      <Fact icon={<CalendarIcon aria-hidden className="size-[18px]" />} name={t("flowko_online_step_time")}>
        <span className="text-emphasis font-semibold">{when(dateText(date, i18n?.language), time)}</span>
      </Fact>
      <Fact icon={<UserIcon aria-hidden className="size-[18px]" />} name={t("flowko_online_step_worker")}>
        {props.worker ?? t("flowko_online_anyone_note")}
      </Fact>
      <div className={`${LINE} border-subtle border-t pt-3`}>
        <dt>
          {t("flowko_online_total")}{" "}
          <span className="text-subtle tabular-nums">{durationText(visit.minutes)}</span>
        </dt>
        <dd className="text-emphasis font-semibold tabular-nums">{price(visit.priceCents)}</dd>
      </div>
    </dl>
  );
}

export function BeforeBooking({
  cancelHours,
  canMove,
  privacyHref,
}: {
  cancelHours: number;
  /** Flowko U42: the link in the confirmation will move this visit too. */
  canMove: boolean;
  privacyHref: string | null;
}) {
  const { t } = useLocale();
  const inTime = t(canMove ? "flowko_mail_online_move" : "flowko_mail_online_cancel", { count: cancelHours });
  return (
    <div className="text-subtle text-sm">
      <p>{`${t("flowko_mail_online_free")} ${inTime}`}</p>
      {privacyHref !== null && <PrivacyLink href={privacyHref} />}
    </div>
  );
}

/** `children` = the form. */
export function DetailsStep({ children }: { children: ReactNode }) {
  const { t } = useLocale();
  return (
    <div className="flex flex-col gap-5">
      <h2 tabIndex={-1} className={HEADING}>
        {t("flowko_online_your_details")}
      </h2>
      {children}
    </div>
  );
}
