// Flowko U41: „Vaš termin“, the page behind the link in a customer's mail. It says which visit it is and has one button;
// opening it changes nothing, one tap cancels, without a login, a reason or a second question. After the owner's
// deadline it says so and cancels all the same. The server gives it the whole answer (VisitPage); the tap uses the
// cancel request every cancel link uses, with the token of our own page.
"use client";

import { durationText, priceText } from "@calcom/lib/flowkoBusiness/online";
import type { VisitPage } from "@calcom/lib/flowkoBusiness/onlineCancel";
import { visitDate } from "@calcom/lib/flowkoBusiness/visitDate";
import { useLocale } from "@calcom/lib/hooks/useLocale";
import { RAW } from "@calcom/web/lib/flowko/i18nRaw";
import { CalendarIcon, CheckIcon, CircleXIcon, ClockIcon, UserIcon } from "@coss/ui/icons";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
import { PhoneText } from "../flowko-online/PhoneText";
import { HEADING } from "../flowko-online/theme";
import { useWhen } from "../flowko-online/useWhen";
import { BUTTON, CANCEL_BUTTON, SalonPage } from "./SalonPage";

type Outcome = "cancelled" | "changed" | "failed";

/** „changed“ = the visit was cancelled or has started since the page was opened. */
async function cancelVisit(uid: string): Promise<Outcome> {
  try {
    const { csrfToken } = await (await fetch("/api/csrf", { cache: "no-store" })).json();
    const response = await fetch("/api/cancel", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid, csrfToken }),
    });
    if (response.ok) return "cancelled";
    const { message } = await response.json();
    return message === "booking_not_active" ? "changed" : "failed";
  } catch {
    return "failed";
  }
}

function useVisitTexts(visit: VisitPage) {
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

function VisitCard({ visit }: { visit: VisitPage }) {
  const { t } = useLocale();
  const { when, services } = useVisitTexts(visit);
  const icon = { "aria-hidden": true, className: "size-[18px]" };
  return (
    <dl className="border-subtle bg-default flex w-full flex-col gap-3 rounded-xl border p-4">
      <Row icon={<CalendarIcon {...icon} />} name={t("flowko_online_step_time")}>
        <span className="text-emphasis font-semibold">{when}</span>
      </Row>
      <Row icon={<CheckIcon {...icon} />} name={t("flowko_online_step_services")}>
        {services}{" "}
        <span className="text-subtle block text-sm tabular-nums">
          {durationText(visit.minutes)}
          {visit.priceCents !== null && ` · ${priceText(visit.priceCents)}`}
        </span>
      </Row>
      <Row icon={<UserIcon {...icon} />} name={t("flowko_online_step_worker")}>
        {visit.worker}
      </Row>
    </dl>
  );
}

function Cancelled({ visit, justNow }: { visit: VisitPage; justNow: boolean }) {
  const { t } = useLocale();
  const { when, services } = useVisitTexts(visit);
  const heading = useRef<HTMLHeadingElement>(null);
  // The button that was tapped is gone: the result takes the focus, so it is read out.
  useEffect(() => {
    if (justNow) heading.current?.focus();
  }, [justNow]);
  return (
    <>
      <CircleXIcon aria-hidden className="text-subtle size-10" />
      <h2 ref={heading} tabIndex={-1} className={HEADING}>
        {t("flowko_online_cancelled")}
      </h2>
      <div className="[overflow-wrap:anywhere]">
        <p>{when}</p>
        <p>{services}</p>
      </div>
      {visit.bookAgain !== null && (
        <a href={`/${visit.bookAgain}`} className={`${BUTTON} text-emphasis`}>
          {t("flowko_online_book_again")}
        </a>
      )}
    </>
  );
}

export default function VisitView({ visit, uid }: { visit: VisitPage; uid: string }) {
  const { t } = useLocale();
  const router = useRouter();
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [sending, setSending] = useState(false);
  const { state, salon } = visit;

  if (outcome === "cancelled" || state.is === "cancelled") {
    return (
      <SalonPage salon={salon}>
        <Cancelled visit={visit} justNow={outcome !== null} />
      </SalonPage>
    );
  }

  async function cancel() {
    if (sending) return;
    setOutcome(null);
    setSending(true);
    const result = await cancelVisit(uid);
    setSending(false);
    setOutcome(result);
    if (result === "changed") router.refresh();
  }

  return (
    <SalonPage salon={salon}>
      <h2 className={HEADING}>{t("flowko_online_visit")}</h2>
      <VisitCard visit={visit} />
      {state.is === "started" ? (
        <p role="status">{t("flowko_online_visit_started")}</p>
      ) : (
        <>
          {state.is === "late" && (
            <p className="flex w-full items-start gap-2.5 rounded-[10px] border border-[#e3c17c] bg-[#fff8e8] px-3.5 py-3 text-[#5a3d00]">
              <ClockIcon aria-hidden className="mt-[3px] size-[18px] shrink-0" />
              {t("flowko_online_cancel_late", { count: state.hours })}
            </p>
          )}
          <button
            type="button"
            aria-disabled={sending || undefined}
            onClick={() => void cancel()}
            className={`${CANCEL_BUTTON} self-stretch sm:self-start`}>
            {t("flowko_online_cancel")}
          </button>
          {outcome === "failed" && (
            <p role="alert" className="text-error">
              {t("flowko_online_cancel_failed")}
            </p>
          )}
          {salon.phone !== null && (
            <p>
              <PhoneText
                phone={salon.phone}
                sentence={(phone) => t("flowko_online_cancel_move", { phone, ...RAW })}
              />
            </p>
          )}
        </>
      )}
    </SalonPage>
  );
}
