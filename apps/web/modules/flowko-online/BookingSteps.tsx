// Flowko U41: from the services to the details, one question per screen. What is chosen lives in useVisitSteps, what is
// free in the two answers of useOnlineAnswer.ts; what stands on the screen is always both together, so a choice that
// no longer fits is not shown as chosen and does not lead on.
"use client";

import { type OnlinePage, visitOf } from "@calcom/lib/flowkoBusiness/online";
import { useLocale } from "@calcom/lib/hooks/useLocale";
import { ArrowLeftIcon, TriangleAlertIcon } from "@coss/ui/icons";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { DetailsStep } from "./DetailsStep";
import { LoadFailed, Loading } from "./LoadFailed";
import { OnlineSteps } from "./OnlineSteps";
import { isUnsure, peopleOf } from "./people";
import { ServicesStep } from "./ServicesStep";
import { TimeStep } from "./TimeStep";
import { CARD, FOCUS, HEADING, MAIN_BUTTON } from "./theme";
import { useDay, useOverview } from "./useOnlineAnswer";
import { useVisitSteps } from "./useVisitSteps";
import { VisitBar } from "./VisitBar";
import {
  fitTo,
  indexOf,
  moveTo,
  ONLINE_STEPS,
  pickDay,
  pickTime,
  pickWorker,
  toggleService,
  type VisitState,
  withoutWorker,
  workersOfAll,
} from "./visitSteps";
import { WorkerStep } from "./WorkerStep";

/** The history can lead past the people, before it is known again who has time. */
function Waiting(props: { title: string; failed: boolean; onAgain: () => void }) {
  return (
    <div className="flex flex-col gap-4">
      <h2 tabIndex={-1} className={HEADING}>
        {props.title}
      </h2>
      {props.failed ? <LoadFailed onAgain={props.onAgain} /> : <Loading rows={3} className="h-11" />}
    </div>
  );
}

export function BookingSteps(props: {
  page: Extract<OnlinePage, { on: true }>;
  slug: string;
  /** The page was switched off meanwhile. */
  onOff: () => void;
}) {
  const { page, slug, onOff } = props;
  const { t } = useLocale();
  const router = useRouter();
  const { state, update, backTo } = useVisitSteps();
  const { step } = state;
  const visit = visitOf(page.services, state.serviceIds);
  const choice = { slug, serviceIds: visit.services.map((service) => service.id) };

  const overview = useOverview(step === "services" ? null : choice);
  const unsure =
    overview.answer?.code === "ok" &&
    isUnsure(overview.answer, workersOfAll(page.services, choice.serviceIds));
  const offer = overview.answer?.code === "ok" && !unsure ? overview.answer : null;
  const failed = overview.answer?.code === "failed" || unsure;
  const people = offer === null ? [] : peopleOf(offer);
  const person = people.find((p) => p.choice === state.worker) ?? null;
  const date = person?.dates.find((free) => free === state.date) ?? person?.dates[0] ?? null;

  const day = useDay(
    step === "time" && person !== null && date !== null
      ? { ...choice, workerId: person.choice === "anyone" ? null : person.choice, date }
      : null
  );
  const starts = day.answer?.code === "ok" ? day.answer.starts : null;
  const start = starts?.find((iso) => iso === state.start) ?? null;

  // The salon changed its offer or switched the page off since it was opened: back to the first step, then the list
  // is loaded again, or the page shows the phone.
  const [refused, setRefused] = useState<"off" | "changed" | null>(null);
  const [offerChanged, setOfferChanged] = useState(false);
  const refusal = [overview.answer?.code, day.answer?.code].find(
    (code) => code === "off" || code === "changed"
  );
  useEffect(() => {
    if (refusal === "off" || refusal === "changed") setRefused(refusal);
  }, [refusal]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: once for each refusal, and again until the first step is reached
  useEffect(() => {
    if (step !== "services") setOfferChanged(false);
    if (refused === null) return;
    if (step !== "services") return backTo("services");
    setRefused(null);
    if (refused === "off") return onOff();
    setOfferChanged(true);
    router.refresh();
  }, [step, refused]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when the list was loaded again
  useEffect(() => update((current) => fitTo(current, page.services)), [page.services]);

  const personGone = offer !== null && state.worker !== null && person === null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: once for each person who is not offered any more
  useEffect(() => {
    if (personGone) update(withoutWorker);
  }, [personGone]);

  // A new step starts at its top, with the focus on its heading, which a screen reader then reads.
  const content = useRef<HTMLDivElement>(null);
  const shownStep = useRef(step);
  const toHeading = () => content.current?.querySelector("h2")?.focus({ preventScroll: true });
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when the step changes
  useEffect(() => {
    if (shownStep.current === step) return;
    shownStep.current = step;
    window.scrollTo(0, 0);
    toHeading();
  }, [step]);

  /** The button that asks again goes away while the answer is on its way: the focus waits at the heading. */
  const askAgain = (again: () => void) => () => {
    again();
    toHeading();
  };

  /** What „Naprej“ does; null while this step has no choice that still fits. */
  const next: ((current: VisitState) => VisitState) | null = {
    services: visit.services.length > 0 ? (current: VisitState) => moveTo(current, "worker") : null,
    worker: person === null ? null : (current: VisitState) => pickWorker(current, person.choice),
    time: date === null || start === null ? null : (current: VisitState) => pickTime(current, date, start),
    details: null,
  }[step];

  return (
    <>
      <div className="mb-3 sm:mb-4">
        <OnlineSteps current={step} onBackTo={backTo} />
        {step !== "services" && (
          <button
            type="button"
            onClick={() => backTo(ONLINE_STEPS[indexOf(step) - 1])}
            className={`text-brand-default -ml-1 inline-flex min-h-11 items-center gap-1.5 px-1 font-medium underline-offset-2 hover:underline ${FOCUS}`}>
            <ArrowLeftIcon aria-hidden className="size-4" />
            {t("flowko_online_back")}
          </button>
        )}
      </div>
      <div className={`${CARD} flex flex-1 flex-col justify-between sm:flex-none`}>
        <div
          key={step}
          ref={content}
          className="motion-safe:animate-fade-in-up [animation-duration:200ms]! pb-6 sm:pb-0">
          {step === "services" && offerChanged && (
            <p
              role="alert"
              className="border-subtle bg-subtle text-emphasis mb-4 flex items-start gap-2.5 rounded-[10px] border px-3.5 py-3">
              <TriangleAlertIcon aria-hidden className="mt-0.5 size-[18px] shrink-0" />
              {t("flowko_online_changed")}
            </p>
          )}
          {step === "services" && (
            <ServicesStep
              services={page.services}
              closedServices={page.closedServices}
              phone={page.salon.phone}
              slug={slug}
              chosenIds={choice.serviceIds}
              onToggle={(id) => update((current) => toggleService(current, page.services, id))}
            />
          )}
          {step === "worker" && (
            <WorkerStep
              offer={offer}
              failed={failed}
              onAgain={askAgain(overview.again)}
              chosen={state.worker}
              onPick={(worker) => update((current) => pickWorker(current, worker))}
            />
          )}
          {(step === "time" || step === "details") && offer === null && (
            <Waiting
              title={t(step === "time" ? "flowko_online_choose_time" : "flowko_online_your_details")}
              failed={failed}
              onAgain={askAgain(overview.again)}
            />
          )}
          {step === "time" && person !== null && offer !== null && (
            <TimeStep
              key={person.choice}
              services={visit.services.map((service) => service.name).join(", ")}
              person={person}
              offer={offer}
              another={people.some((p) => p.choice !== "anyone" && p !== person && p.dates.length > 0)}
              onAnother={() => backTo("worker")}
              phone={page.salon.phone}
              date={date}
              onPickDay={(picked) => update((current) => pickDay(current, picked))}
              starts={starts}
              failed={day.answer?.code === "failed"}
              onAgain={askAgain(day.again)}
              chosen={start}
              onPickTime={(iso) => date !== null && update((current) => pickTime(current, date, iso))}
            />
          )}
          {step === "details" && person !== null && offer !== null && state.start !== null && (
            <DetailsStep
              visit={visit}
              start={state.start}
              timeZone={offer.timeZone}
              worker={person.name}
              privacyHref={page.privacyHref}
            />
          )}
        </div>
        {step !== "details" && (
          <VisitBar visit={visit}>
            {next !== null && (
              <button type="button" onClick={() => update(next)} className={MAIN_BUTTON}>
                {t("flowko_online_next")}
              </button>
            )}
          </VisitBar>
        )}
      </div>
    </>
  );
}
