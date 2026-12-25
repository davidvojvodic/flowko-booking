// Flowko U41: the two questions of the booking page while a person and a time are chosen; „Vaš termin“ asks its own the
// same way. A question is asked when it changes and again on request; the answer to an older one is never shown. Whatever goes wrong on the way (no
// connection, too many requests, no answer in time) is "failed", like the server's own word for times that did not
// load, and never an empty list.
"use client";

import type {
  OnlineDayAnswer,
  OnlineDayInput,
  OnlineOverviewAnswer,
  OnlineOverviewInput,
} from "@calcom/lib/flowkoBusiness/onlineRequests";
import { useEffect, useState } from "react";
import { type OnlinePath, postOnline } from "./postOnline";

const FAILED = { code: "failed" } as const;
const PATIENCE_MS = 15_000;

/** `answer` null = not asked, or on its way. */
export type Asked<Answer> = { answer: Answer | typeof FAILED | null; again: () => void };

/** `input` null = nothing to ask now. */
export function useOnlineAnswer<Answer>(path: OnlinePath, input: object | null): Asked<Answer> {
  const question = input === null ? null : JSON.stringify(input);
  const [attempt, setAttempt] = useState(0);
  const [known, setKnown] = useState<{ asked: string; answer: Answer | typeof FAILED } | null>(null);
  /** This question, this time: asked again, the answer of before does not count any more. */
  const asked = `${attempt} ${question}`;

  useEffect(() => {
    if (question === null) return;
    const controller = new AbortController();
    let current = true;
    void postOnline(path, question, PATIENCE_MS, controller).then((reply) => {
      if (current) setKnown({ asked, answer: reply?.status === 200 ? (reply.answer as Answer) : FAILED });
    });
    return () => {
      current = false;
      controller.abort();
      setKnown(null);
    };
  }, [path, question, asked]);

  return {
    answer: question !== null && known?.asked === asked ? known.answer : null,
    again: () => setAttempt((count) => count + 1),
  };
}

/** Who can do the chosen services, with their first free time and their free days. */
export const useOverview = (input: OnlineOverviewInput | null): Asked<OnlineOverviewAnswer> =>
  useOnlineAnswer<OnlineOverviewAnswer>("rezervacija/pregled", input);

/** The free times of one day. */
export const useDay = (input: OnlineDayInput | null): Asked<OnlineDayAnswer> =>
  useOnlineAnswer<OnlineDayAnswer>("rezervacija/dan", input);
