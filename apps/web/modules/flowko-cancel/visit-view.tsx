// Flowko U41, U42: „Vaš termin“, the page behind the link in a customer's mail. It says which visit it is; opening it
// changes nothing. „Odpovej termin“ cancels with one tap, without a login, a reason or a second question. „Prestavi
// termin“ leads to the free times, from there to „from when to when“ and, once it is confirmed, to „Termin je
// prestavljen“, one screen after the other. The server gives it the whole visit (VisitPage) and says whether it can be moved.
"use client";

import type { VisitPage } from "@calcom/lib/flowkoBusiness/onlineCancel";
import { useLocale } from "@calcom/lib/hooks/useLocale";
import { CircleCheckIcon, CircleXIcon } from "@coss/ui/icons";
import { useEffect, useRef, useState } from "react";
import { BackButton } from "../flowko-online/BackButton";
import { Waiting } from "../flowko-online/LoadFailed";
import { localTime } from "../flowko-online/onlineDates";
import { HEADING } from "../flowko-online/theme";
import { useScreen } from "../flowko-online/useScreen";
import { MoveConfirmStep } from "./MoveConfirmStep";
import { MoveTimeStep } from "./MoveTimeStep";
import { forget, openTimes, pickDay, pickTime, withoutTime } from "./moveSteps";
import { BUTTON, SalonPage } from "./SalonPage";
import { useMoveSteps } from "./useMoveSteps";
import { useSaveMove } from "./useSaveMove";
import { servicesOf, VisitCard, VisitWhen } from "./VisitCard";
import { VisitStep } from "./VisitStep";

function Cancelled({ visit, justNow }: { visit: VisitPage; justNow: boolean }) {
  const { t } = useLocale();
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
        <p>
          <VisitWhen visit={visit} />
        </p>
        <p>{servicesOf(visit)}</p>
      </div>
      {visit.bookAgain !== null && (
        <a href={`/${visit.bookAgain}`} className={`${BUTTON} text-emphasis`}>
          {t("flowko_online_book_again")}
        </a>
      )}
    </>
  );
}

function Moved({ visit }: { visit: VisitPage }) {
  const { t } = useLocale();
  return (
    <>
      <div className="flex flex-col gap-3">
        <CircleCheckIcon aria-hidden className="text-success size-10" />
        <h2 tabIndex={-1} className={HEADING}>
          {t("flowko_online_move_done")}
        </h2>
        <p>{t("flowko_online_move_mail")}</p>
      </div>
      <VisitCard visit={visit} address={visit.salon.address} />
    </>
  );
}

export default function VisitView({ visit: opened, uid }: { visit: VisitPage; uid: string }) {
  const { t } = useLocale();
  const { salon } = opened;
  /** The day and time the visit was moved to here. */
  const [moved, setMoved] = useState<Pick<VisitPage, "date" | "time"> | null>(null);
  const visit = moved === null ? opened : { ...opened, ...moved };
  const move = useMoveSteps(opened, uid);
  const { state, update, backTo, overview, day, offer, date } = move;
  const { step, start } = state;
  const [justCancelled, setJustCancelled] = useState(false);
  const { content, toHeading } = useScreen(moved === null ? step : "moved", offer !== null);

  const { busy, save } = useSaveMove();
  /** Of this time (ISO); another one has none. */
  const [problem, setProblem] = useState<{ start: string; is: "failed" | "unknown" } | null>(null);
  /** The clock time that somebody else got first. */
  const [taken, setTaken] = useState<string | null>(null);
  useEffect(() => {
    if (step !== "time") setTaken(null);
  }, [step]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: readAgain only marks the visit to be read again
  useEffect(() => {
    if (step === "confirm" || problem === null) return;
    setProblem(null);
    // The other screens show the time the visit had, which may be over.
    if (problem.is === "unknown") move.readAgain();
  }, [step, problem]);

  async function confirm(to: string, timeZone: string) {
    if (state.from === null) return;
    setProblem(null);
    const outcome = await save({ uid, from: state.from, to });
    if (outcome === null) return;
    if (outcome.code === "saved") {
      setMoved({ date: outcome.date, time: outcome.time });
      update(forget);
    } else if (outcome.code === "taken") {
      setTaken(localTime(to, timeZone).time);
      overview.again();
      update((current) => withoutTime(current, to));
    } else if (outcome.code === "changed") {
      move.readAgain();
    } else {
      setProblem({ start: to, is: outcome.code });
    }
  }

  if (justCancelled || visit.state.is === "cancelled") {
    return (
      <SalonPage salon={salon}>
        <Cancelled visit={visit} justNow={justCancelled || move.wasReadAgain} />
      </SalonPage>
    );
  }

  if (moved !== null) {
    return (
      <SalonPage salon={salon}>
        <div ref={content} className="flex w-full flex-col gap-6">
          <Moved visit={visit} />
        </div>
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
            onPickDay={(picked) => {
              setTaken(null);
              update((current) => pickDay(current, picked));
            }}
            starts={starts}
            dayFailed={day.answer?.code === "failed"}
            onDayAgain={askAgain(day.again)}
            chosen={start}
            taken={taken}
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
          <MoveConfirmStep
            visit={visit}
            timeZone={offer.timeZone}
            start={start}
            busy={busy}
            problem={problem?.start === start ? problem.is : null}
            onConfirm={() => void confirm(start, offer.timeZone)}
          />
        )}
      </div>
    </SalonPage>
  );
}
