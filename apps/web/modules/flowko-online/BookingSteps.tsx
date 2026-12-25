// Flowko U41: from the services to the details, one question per screen. What is chosen lives in useSteps, what is
// free in the two answers of useOnlineAnswer.ts; what stands on the screen is always both together, so a choice that
// no longer fits is not shown as chosen and does not lead on. A booked visit takes the place of the steps: the choice is
// empty again and the history is back at the page's first entry, so nothing leads into the sent form.
"use client";

import { isLateCancel, type OnlinePage, visitOf } from "@calcom/lib/flowkoBusiness/online";
import type { OnlineSaved } from "@calcom/lib/flowkoBusiness/onlineRequests";
import { useLocale } from "@calcom/lib/hooks/useLocale";
import { RAW } from "@calcom/web/lib/flowko/i18nRaw";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { BackButton } from "./BackButton";
import type { Details } from "./checkDetails";
import { DetailsForm, type FormRefusal } from "./DetailsForm";
import { BeforeBooking, DetailsStep, DetailsSummary } from "./DetailsStep";
import { DoneStep } from "./DoneStep";
import { Waiting } from "./LoadFailed";
import { Notice } from "./Notice";
import { OnlineSteps } from "./OnlineSteps";
import { localTime } from "./onlineDates";
import { peopleOf } from "./people";
import { ServicesStep } from "./ServicesStep";
import { TimeStep } from "./TimeStep";
import { CARD, MAIN_BUTTON } from "./theme";
import { useDay, useOverview } from "./useOnlineAnswer";
import { useSaveVisit } from "./useSaveVisit";
import { useScreen } from "./useScreen";
import { useSteps } from "./useSteps";
import { VisitBar, visitMeta } from "./VisitBar";
import {
  BOOKING,
  fitTo,
  indexOf,
  moveTo,
  ONLINE_STEPS,
  pickDay,
  pickTime,
  pickWorker,
  START,
  toggleService,
  type VisitState,
  withoutTime,
  withoutWorker,
} from "./visitSteps";
import { WorkerStep } from "./WorkerStep";

export function BookingSteps(props: {
  page: Extract<OnlinePage, { on: true }>;
  slug: string;
  /** The page was switched off meanwhile. */
  onOff: () => void;
}) {
  const { page, slug, onOff } = props;
  const { t } = useLocale();
  const router = useRouter();
  const { state, update, backTo } = useSteps(BOOKING);
  const { step } = state;
  const visit = visitOf(page.services, state.serviceIds);
  const choice = { slug, serviceIds: visit.services.map((service) => service.id) };

  const overview = useOverview(step === "services" ? null : choice);
  const offer = overview.answer?.code === "ok" ? overview.answer : null;
  const failed = overview.answer?.code === "failed";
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

  // The last step: the details stay in memory while the visitor goes back and forth, and for another visit.
  const [details, setDetails] = useState<Details>({ name: "", phone: "", email: "" });
  const { busy, save } = useSaveVisit();
  const [formRefusal, setFormRefusal] = useState<FormRefusal | null>(null);
  /** The clock time that somebody else got first. */
  const [taken, setTaken] = useState<string | null>(null);
  const [booked, setBooked] = useState<{ visit: OnlineSaved; meta: string; email: string } | null>(null);
  useEffect(() => {
    if (step !== "time") setTaken(null);
    if (step !== "details") setFormRefusal(null);
  }, [step]);

  async function book(typed: Details, website: string) {
    const { start: chosen } = state;
    if (person === null || offer === null || chosen === null) return;
    setFormRefusal(null);
    const answer = await save({
      ...choice,
      workerId: person.choice === "anyone" ? null : person.choice,
      start: chosen,
      minutes: visit.minutes,
      priceCents: visit.priceCents,
      ...typed,
      website,
    });
    if (answer === null) return;
    if (answer.code === "saved") {
      setBooked({ visit: answer, meta: visitMeta(visit), email: typed.email });
      update(() => START);
    } else if (answer.code === "taken") {
      setTaken(localTime(chosen, offer.timeZone).time);
      overview.again();
      update((current) => withoutTime(current, chosen));
    } else if (answer.code === "changed" || answer.code === "off") {
      setRefused(answer.code);
    } else {
      setFormRefusal(answer.code);
    }
  }

  /** Flowko U42: the page speaks of moving only while the confirmation would, so it asks the mails' question about now. */
  const canMove = (visitStart: string) => !isLateCancel(Date.parse(visitStart), Date.now(), page.cancelHours);

  const { content, toHeading } = useScreen(booked === null ? step : "booked", offer !== null);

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

  if (booked !== null) {
    return (
      <div ref={content} className={CARD}>
        <DoneStep
          {...booked}
          address={page.salon.address}
          cancelHours={page.cancelHours}
          canMove={canMove(booked.visit.start)}
          onAnother={() => setBooked(null)}
        />
      </div>
    );
  }

  return (
    <>
      <div className="mb-3 sm:mb-4">
        <OnlineSteps current={step} onBackTo={backTo} />
        {step !== "services" && <BackButton onClick={() => backTo(ONLINE_STEPS[indexOf(step) - 1])} />}
      </div>
      <div className={`${CARD} flex flex-1 flex-col justify-between sm:flex-none`}>
        <div
          key={step}
          ref={content}
          className="motion-safe:animate-fade-in-up [animation-duration:200ms]! pb-6 sm:pb-0">
          {step === "services" && offerChanged && <Notice>{t("flowko_online_changed")}</Notice>}
          {step === "time" && taken !== null && (
            <Notice>{t("flowko_online_taken", { time: taken, ...RAW })}</Notice>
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
              onPickDay={(picked) => {
                setTaken(null);
                update((current) => pickDay(current, picked));
              }}
              starts={starts}
              failed={day.answer?.code === "failed"}
              onAgain={askAgain(day.again)}
              chosen={start}
              onPickTime={(iso) => date !== null && update((current) => pickTime(current, date, iso))}
            />
          )}
          {step === "details" && person !== null && offer !== null && state.start !== null && (
            <DetailsStep>
              <DetailsSummary
                visit={visit}
                start={state.start}
                timeZone={offer.timeZone}
                worker={person.name}
              />
              <DetailsForm
                details={details}
                onChange={(change) => setDetails((current) => ({ ...current, ...change }))}
                busy={busy}
                onBook={(typed, website) => void book(typed, website)}
                refusal={formRefusal}
                phone={page.salon.phone}
                canMove={canMove(state.start)}>
                <BeforeBooking
                  cancelHours={page.cancelHours}
                  canMove={canMove(state.start)}
                  privacyHref={page.privacyHref}
                />
              </DetailsForm>
            </DetailsStep>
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
