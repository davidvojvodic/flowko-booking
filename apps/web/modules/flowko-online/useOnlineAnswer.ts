// Flowko U41: the two questions of the booking page while a person and a time are chosen. A question is asked when it
// changes and again on request; the answer to an older one is never shown. Whatever goes wrong on the way (no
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

const FAILED = { code: "failed" } as const;
const PATIENCE_MS = 15_000;

async function ask<Answer>(url: string, body: string, signal: AbortSignal): Promise<Answer | typeof FAILED> {
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
      signal,
    });
    const answer = await response.json();
    return response.ok && typeof answer?.code === "string" ? answer : FAILED;
  } catch {
    return FAILED;
  }
}

/** `answer` null = not asked, or on its way. */
export type Asked<Answer> = { answer: Answer | typeof FAILED | null; again: () => void };

function useOnlineAnswer<Answer>(path: string, input: object | null): Asked<Answer> {
  const question = input === null ? null : JSON.stringify(input);
  const [attempt, setAttempt] = useState(0);
  const [known, setKnown] = useState<{ question: string; answer: Answer | typeof FAILED } | null>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `attempt` asks the same question again
  useEffect(() => {
    setKnown(null);
    if (question === null) return;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), PATIENCE_MS);
    let current = true;
    void ask<Answer>(`/api/flowko/rezervacija/${path}`, question, controller.signal).then((answer) => {
      clearTimeout(timer);
      if (current) setKnown({ question, answer });
    });
    return () => {
      current = false;
      clearTimeout(timer);
      controller.abort();
    };
  }, [path, question, attempt]);

  return {
    answer: known !== null && known.question === question ? known.answer : null,
    again: () => setAttempt((count) => count + 1),
  };
}

/** Who can do the chosen services, with their first free time and their free days. */
export const useOverview = (input: OnlineOverviewInput | null): Asked<OnlineOverviewAnswer> =>
  useOnlineAnswer<OnlineOverviewAnswer>("pregled", input);

/** The free times of one day. */
export const useDay = (input: OnlineDayInput | null): Asked<OnlineDayAnswer> =>
  useOnlineAnswer<OnlineDayAnswer>("dan", input);
