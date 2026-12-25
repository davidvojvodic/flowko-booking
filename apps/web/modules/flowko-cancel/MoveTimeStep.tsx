// Flowko U42: „Izberite nov čas“: the free times for the visit's own services and person, with the calendar of the booking
// page. The time the visit has now stands above them until the new one is confirmed. Nothing free and times that did
// not load are two different answers.
"use client";

import type { VisitPage } from "@calcom/lib/flowkoBusiness/onlineCancel";
import type { MoveOverviewAnswer } from "@calcom/lib/flowkoBusiness/moveRequests";
import { useLocale } from "@calcom/lib/hooks/useLocale";
import { RAW } from "@calcom/web/lib/flowko/i18nRaw";
import { TriangleAlertIcon } from "@coss/ui/icons";
import { DayAndTimes } from "../flowko-online/DayAndTimes";
import { LoadFailed, Loading } from "../flowko-online/LoadFailed";
import { HEADING } from "../flowko-online/theme";
import { Attention } from "./Attention";
import { CallToMove } from "./CallToMove";
import { servicesOf, VisitWhen } from "./VisitCard";

export type FreeDays = Extract<MoveOverviewAnswer, { code: "ok" }>;

/** Stands in the sentence where the day and time go, so they can be written in bold. */
const WHEN_MARK = "\u0001";

function Present({ visit, note }: { visit: VisitPage; note: string }) {
  const { t } = useLocale();
  const [before, behind] = t("flowko_online_move_present", { when: WHEN_MARK, ...RAW }).split(WHEN_MARK);
  return (
    <p>
      {before}
      <VisitWhen visit={visit} behind={behind} className="text-emphasis font-semibold" />{" "}
      <span className="inline-block">{note}</span>
    </p>
  );
}

export function MoveTimeStep(props: {
  visit: VisitPage;
  /** null = on its way, or it did not load. */
  offer: FreeDays | null;
  failed: boolean;
  onAgain: () => void;
  /** The shown day; null = nothing is free, or it is not known yet. */
  date: string | null;
  onPickDay: (date: string) => void;
  /** null = on its way. */
  starts: string[] | null;
  dayFailed: boolean;
  onDayAgain: () => void;
  chosen: string | null;
  /** The clock time that somebody else got first. */
  taken: string | null;
  onPickTime: (iso: string) => void;
}) {
  const { t } = useLocale();
  const { visit, offer, date } = props;
  const nothingFree = offer !== null && date === null;
  const title = t(nothingFree ? "flowko_online_none_free" : "flowko_online_move_choose");
  return (
    <div className="flex w-full flex-col gap-4">
      <div>
        {/* Another heading is another element: it takes the focus anew and is read out. */}
        <h2 key={title} tabIndex={-1} className={HEADING}>
          {title}
        </h2>
        <p className="text-subtle mt-1 [overflow-wrap:anywhere]">{`${servicesOf(visit)} · ${visit.worker}`}</p>
      </div>
      <Present
        visit={visit}
        note={t(nothingFree ? "flowko_online_move_still" : "flowko_online_move_holds")}
      />
      {props.taken !== null && (
        <Attention news="alert" icon={<TriangleAlertIcon aria-hidden className="size-[18px]" />}>
          {t("flowko_online_taken", { time: props.taken, ...RAW })}
        </Attention>
      )}
      {nothingFree && <CallToMove phone={visit.salon.phone} />}
      {offer === null &&
        (props.failed ? <LoadFailed onAgain={props.onAgain} /> : <Loading rows={3} className="h-11" />)}
      {offer !== null && date !== null && (
        <DayAndTimes
          timeZone={offer.timeZone}
          firstDate={offer.firstDate}
          lastDate={offer.lastDate}
          freeDates={offer.dates}
          date={date}
          onPickDay={props.onPickDay}
          starts={props.starts}
          failed={props.dayFailed}
          onAgain={props.onDayAgain}
          chosen={props.chosen}
          onPickTime={props.onPickTime}
        />
      )}
    </div>
  );
}
