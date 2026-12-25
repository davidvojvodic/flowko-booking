// Flowko U41, U42: „Vaš termin“, the page behind the link in a customer's mail. It says which visit it is; opening it
// changes nothing. „Odpovej termin“ cancels with one tap, without a login, a reason or a second question. „Prestavi
// termin“ leads to the free times and from there to „from when to when“, one screen after the other. The server gives it
// the whole visit (VisitPage) and says whether it can be moved.
"use client";

import type { VisitPage } from "@calcom/lib/flowkoBusiness/onlineCancel";
import { useLocale } from "@calcom/lib/hooks/useLocale";
import { CircleXIcon } from "@coss/ui/icons";
import { useEffect, useRef, useState } from "react";
import { BackButton } from "../flowko-online/BackButton";
import { Waiting } from "../flowko-online/LoadFailed";
import { HEADING } from "../flowko-online/theme";
import { useScreen } from "../flowko-online/useScreen";
import { MoveConfirmStep } from "./MoveConfirmStep";
import { MoveTimeStep } from "./MoveTimeStep";
import { forget, openTimes, pickDay, pickTime } from "./moveSteps";
import { BUTTON, SalonPage } from "./SalonPage";
import { useMoveSteps } from "./useMoveSteps";
import { useVisitTexts } from "./VisitCard";
import { VisitStep } from "./VisitStep";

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
  const { salon } = visit;
  const move = useMoveSteps(visit, uid);
  const { state, update, backTo, overview, day, offer, date } = move;
  const { step, start } = state;
  const [justCancelled, setJustCancelled] = useState(false);
  const { content, toHeading } = useScreen(step, offer !== null);

  if (justCancelled || visit.state.is === "cancelled") {
    return (
      <SalonPage salon={salon}>
        <Cancelled visit={visit} justNow={justCancelled} />
      </SalonPage>
    );
  }

  /** The button that asks again goes away while the answer is on its way: the focus waits at the heading. */
  const askAgain = (again: () => void) => () => {
    again();
    toHeading();
  };
  const failed = overview.answer?.code === "failed";
  const starts = day.answer?.code === "ok" ? day.answer.starts : null;

  if (step === "visit") {
    return (
      <SalonPage salon={salon}>
        <div ref={content} className="flex w-full flex-col items-start gap-5">
          <VisitStep
            visit={visit}
            uid={uid}
            changed={move.changed}
            onMove={(from) => update((current) => openTimes(current, from))}
            onCancelled={() => {
              setJustCancelled(true);
              update(forget);
            }}
            onChanged={move.readAgain}
          />
        </div>
      </SalonPage>
    );
  }
  return (
    <SalonPage
      salon={salon}
      above={<BackButton onClick={() => backTo(step === "confirm" ? "time" : "visit")} />}>
      <div
        key={step}
        ref={content}
        className="motion-safe:animate-fade-in-up w-full [animation-duration:200ms]!">
        {step === "time" && (
          <MoveTimeStep
            visit={visit}
            offer={offer}
            failed={failed}
            onAgain={askAgain(overview.again)}
            date={date}
            onPickDay={(picked) => update((current) => pickDay(current, picked))}
            starts={starts}
            dayFailed={day.answer?.code === "failed"}
            onDayAgain={askAgain(day.again)}
            chosen={start}
            onPickTime={(iso) => date !== null && update((current) => pickTime(current, date, iso))}
          />
        )}
        {step === "confirm" && offer === null && (
          <Waiting
            title={t("flowko_online_move_confirm_title")}
            failed={failed}
            onAgain={askAgain(overview.again)}
          />
        )}
        {step === "confirm" && offer !== null && start !== null && (
          // Flowko U42: the save is passed in here.
          <MoveConfirmStep visit={visit} timeZone={offer.timeZone} start={start} onConfirm={null} />
        )}
      </div>
    </SalonPage>
  );
}
