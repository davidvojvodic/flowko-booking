// Flowko U41, U42: „Vaš termin“, the first screen behind the link: which visit it is, „Prestavi termin“ if it can be moved,
// and „Odpovej termin“, which cancels with one tap, also after the deadline.
"use client";

import type { VisitPage } from "@calcom/lib/flowkoBusiness/onlineCancel";
import { useLocale } from "@calcom/lib/hooks/useLocale";
import { RAW } from "@calcom/web/lib/flowko/i18nRaw";
import { ClockIcon, TriangleAlertIcon } from "@coss/ui/icons";
import { useState } from "react";
import { PhoneText } from "../flowko-online/PhoneText";
import { HEADING, MAIN_BUTTON } from "../flowko-online/theme";
import { Attention } from "./Attention";
import { CallToMove } from "./CallToMove";
import { CANCEL_BUTTON } from "./SalonPage";
import { VisitCard } from "./VisitCard";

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

/** Past the deadline: the call that moves the visit stands before the button that cancels it. */
function Late({ hours, phone }: { hours: number; phone: string | null }) {
  const { t } = useLocale();
  return (
    <Attention icon={<ClockIcon aria-hidden className="size-[18px]" />}>
      {phone === null ? (
        t("flowko_online_cancel_late", { count: hours })
      ) : (
        <PhoneText
          phone={phone}
          sentence={(number) => t("flowko_online_move_late", { count: hours, phone: number, ...RAW })}
          linkClassName="-my-2.5 text-inherit underline"
        />
      )}
    </Attention>
  );
}

export function VisitStep(props: {
  visit: VisitPage;
  uid: string;
  /** changed = it stands at another time than the customer saw; unknown = nobody knows whether it was moved, so the time shown may be over. */
  news: "changed" | "unknown" | null;
  onMove: (from: string) => void;
  onCancelled: () => void;
  /** It cannot be cancelled any more. */
  onChanged: () => void;
}) {
  const { t } = useLocale();
  const { visit } = props;
  const { state, salon, moveFrom } = visit;
  const [failed, setFailed] = useState(false);
  const [sending, setSending] = useState(false);

  async function cancel() {
    if (sending) return;
    setFailed(false);
    setSending(true);
    const outcome = await cancelVisit(props.uid);
    setSending(false);
    if (outcome === "cancelled") props.onCancelled();
    else if (outcome === "changed") props.onChanged();
    else setFailed(true);
  }

  return (
    <>
      <h2 tabIndex={-1} className={HEADING}>
        {t("flowko_online_visit")}
      </h2>
      {props.news !== null && (
        <Attention news="status" icon={<TriangleAlertIcon aria-hidden className="size-[18px]" />}>
          {t(props.news === "changed" ? "flowko_online_move_changed" : "flowko_online_move_unsure")}
        </Attention>
      )}
      <VisitCard visit={visit} />
      {state.is === "started" ? (
        <p role="status">{t("flowko_online_visit_started")}</p>
      ) : (
        <>
          {state.is === "late" && <Late hours={state.hours} phone={salon.phone} />}
          <div className="flex w-full flex-col gap-5 sm:flex-row sm:gap-3">
            {moveFrom !== null && (
              <button
                type="button"
                // While it is being cancelled there is nothing to move.
                onClick={() => !sending && props.onMove(moveFrom)}
                className={MAIN_BUTTON}>
                {t("flowko_online_move_open")}
              </button>
            )}
            <button
              type="button"
              aria-disabled={sending || undefined}
              onClick={() => void cancel()}
              className={CANCEL_BUTTON}>
              {t("flowko_online_cancel")}
            </button>
          </div>
          {failed && (
            <p role="alert" className="text-error">
              {t("flowko_online_cancel_failed")}
            </p>
          )}
          {moveFrom === null && state.is !== "late" && <CallToMove phone={salon.phone} />}
        </>
      )}
    </>
  );
}
