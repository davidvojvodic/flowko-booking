// Flowko U42: the way from „Prestavi termin“ to the new time: the steps with the browser's history, and the two questions
// for free times. When the server says that the visit has changed, the page goes back to „Vaš termin“, forgets what was
// chosen and reads the visit again.
"use client";

import type { MoveDayAnswer, MoveOverviewAnswer } from "@calcom/lib/flowkoBusiness/moveRequests";
import type { VisitPage } from "@calcom/lib/flowkoBusiness/onlineCancel";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { type Asked, useOnlineAnswer } from "../flowko-online/useOnlineAnswer";
import { type Steps, useSteps } from "../flowko-online/useSteps";
import type { FreeDays } from "./MoveTimeStep";
import { firstDay, forget, MOVING, type MoveState, type MoveStep } from "./moveSteps";

const whereItStands = (visit: VisitPage) => `${visit.date} ${visit.time}`;

export type MoveSteps = Steps<MoveStep, MoveState> & {
  overview: Asked<MoveOverviewAnswer>;
  day: Asked<MoveDayAnswer>;
  offer: FreeDays | null;
  /** The shown day; null = nothing is free, or it is not known yet. */
  date: string | null;
  /** The visit is not as the customer sees it: back to „Vaš termin“, which is read again. */
  readAgain: () => void;
  /** It was, after the page was opened. */
  wasReadAgain: boolean;
  /** changed = it was read again and stands at another time than the customer saw; unknown = it waits for that. */
  news: "changed" | "unknown" | null;
};

export function useMoveSteps(visit: VisitPage, uid: string): MoveSteps {
  const router = useRouter();
  const steps = useSteps(MOVING);
  const { state, update, backTo } = steps;
  const { step, from } = state;

  const asking = step === "visit" || from === null ? null : { uid, from };
  const overview = useOnlineAnswer<MoveOverviewAnswer>("prestavitev/pregled", asking);
  const offer = overview.answer?.code === "ok" ? overview.answer : null;
  const date = offer?.dates.find((free) => free === state.date) ?? firstDay(offer?.dates ?? [], visit.date);
  const day = useOnlineAnswer<MoveDayAnswer>(
    "prestavitev/dan",
    step === "time" && asking !== null && date !== null ? { ...asking, date } : null
  );

  /** What the customer saw when the server said that it has changed. */
  const [seen, setSeen] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const refused = overview.answer?.code === "changed" || day.answer?.code === "changed";
  useEffect(() => {
    if (refused) setStale(true);
  }, [refused]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: once for each change, and again until the first screen is reached
  useEffect(() => {
    if (!stale) return;
    if (step !== "visit") return backTo("visit");
    const read = () => {
      setStale(false);
      setSeen(whereItStands(visit));
      update(forget);
      router.refresh();
    };
    if (navigator.onLine) return read();
    // Without a connection the browser would put its own error page in the place of this one.
    window.addEventListener("online", read, { once: true });
    return () => window.removeEventListener("online", read);
  }, [step, stale]);

  const changed = seen !== null && seen !== whereItStands(visit) ? "changed" : null;
  const news = stale && step === "visit" && !navigator.onLine ? "unknown" : changed;
  return {
    ...steps,
    overview,
    day,
    offer,
    date,
    readAgain: () => setStale(true),
    wasReadAgain: seen !== null,
    news,
  };
}
