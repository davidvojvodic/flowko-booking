// Flowko U41: „Termin je rezerviran“: the visit as the server booked it, and where its confirmation goes. The address is
// the one that was typed in, so a mistake in it can be seen; the server does not repeat it.
"use client";

import type { OnlineSaved } from "@calcom/lib/flowkoBusiness/onlineRequests";
import { useLocale } from "@calcom/lib/hooks/useLocale";
import { RAW } from "@calcom/web/lib/flowko/i18nRaw";
import { CalendarIcon, CheckIcon, CircleCheckIcon, MapPinIcon, UserIcon } from "@coss/ui/icons";
import { Fact } from "./DetailsStep";
import { dateText, localTime } from "./onlineDates";
import { HEADING, PLAIN_BUTTON } from "./theme";
import { useWhen } from "./useWhen";

const ICON = "size-[18px]";

export function DoneStep(props: {
  visit: OnlineSaved;
  /** Length and price as they were shown before. */
  meta: string;
  email: string;
  address: string | null;
  cancelHours: number;
  /** Flowko U42: the link in the confirmation moves this visit too. */
  canMove: boolean;
  onAnother: () => void;
}) {
  const { t, i18n } = useLocale();
  const { visit, canMove } = props;
  const when = useWhen();
  const { date, time } = localTime(visit.start, visit.timeZone);
  const inTime = t(canMove ? "flowko_mail_online_move" : "flowko_mail_online_cancel", {
    count: props.cancelHours,
  });
  const link = t(canMove ? "flowko_online_move_booked_link" : "flowko_online_booked_link");
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <CircleCheckIcon aria-hidden className="text-success size-10" />
        <h2 tabIndex={-1} className={HEADING}>
          {t("flowko_online_booked")}
        </h2>
        <p className="[overflow-wrap:anywhere]">
          {t("flowko_online_booked_mail", { email: props.email, ...RAW })}
        </p>
      </div>
      <dl
        data-testid="flowko-online-booked"
        className="border-subtle flex flex-col gap-3 rounded-xl border p-4">
        <Fact icon={<CalendarIcon aria-hidden className={ICON} />} name={t("flowko_online_step_time")}>
          <span className="text-emphasis font-semibold">{when(dateText(date, i18n?.language), time)}</span>
        </Fact>
        <Fact icon={<CheckIcon aria-hidden className={ICON} />} name={t("flowko_online_step_services")}>
          {visit.services.join(", ")} <span className="text-subtle block tabular-nums">{props.meta}</span>
        </Fact>
        <Fact icon={<UserIcon aria-hidden className={ICON} />} name={t("flowko_online_step_worker")}>
          {visit.worker}
        </Fact>
        {props.address !== null && (
          <Fact icon={<MapPinIcon aria-hidden className={ICON} />} name={t("flowko_online_address")}>
            {props.address}
          </Fact>
        )}
      </dl>
      <p>{`${inTime} ${link}`}</p>
      <button type="button" onClick={props.onAnother} className={`${PLAIN_BUTTON} self-start`}>
        {t("flowko_online_another")}
      </button>
    </div>
  );
}
