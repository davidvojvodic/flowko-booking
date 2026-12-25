// Flowko U41, U42: the steps of a page and the browser's history as one: each step forward is one entry that holds
// nothing but the name of the step, so the phone's own back goes one step back. The first step is the entry the page was
// opened with: back from there leaves the page, as everywhere. What is chosen lives in memory only; after a reload the
// page starts again and goes to that first entry. For the booking page (visitSteps.ts) and for „Vaš termin“.
"use client";

import { useEffect, useRef, useState } from "react";

/** What a page's steps are; the same object for as long as the page is open. */
export type Way<Step extends string, State extends { step: Step }> = {
  /** In their order; the first one is where the page opens. */
  steps: readonly Step[];
  start: State;
  /** The step, or the furthest one before it that can be shown with what is chosen. */
  moveTo: (state: State, step: Step) => State;
};

export type Steps<Step extends string, State extends { step: Step }> = {
  state: State;
  /** Applies a choice; a step forward becomes an entry of the history, a step back leads to the one it has. */
  update: (change: (state: State) => State) => void;
  /** To a step that was already shown, with everything chosen since. */
  backTo: (step: Step) => void;
};

function stepIn<Step extends string>(historyState: unknown, steps: readonly Step[]): Step {
  const name = (historyState as { flowkoStep?: unknown } | null)?.flowkoStep;
  return steps.find((step) => step === name) ?? steps[0];
}

export function useSteps<Step extends string, State extends { step: Step }>(
  way: Way<Step, State>
): Steps<Step, State> {
  const [state, setState] = useState(way.start);
  const latest = useRef(state);
  const opened = useRef(false);
  /** A step back is on its way: a second tap must not go one further, out of the page. */
  const leaving = useRef(false);

  useEffect(() => {
    const { steps } = way;
    if (!opened.current) {
      opened.current = true;
      const entry = steps.indexOf(stepIn(window.history.state, steps));
      if (entry > 0) window.history.go(-entry);
    }
    function onPopState(event: PopStateEvent) {
      leaving.current = false;
      const asked = stepIn(event.state, steps);
      const next = way.moveTo(latest.current, asked);
      latest.current = next;
      // Forward to a step that needs a choice first: back to the entry of the step that is shown.
      if (next.step !== asked) window.history.go(steps.indexOf(next.step) - steps.indexOf(asked));
      setState(next);
    }
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [way]);

  /** Back in the history, once: while a step back is on its way, onPopState goes the rest of it. */
  function goBack(steps: number) {
    if (steps <= 0 || leaving.current) return;
    leaving.current = true;
    window.history.go(-steps);
  }

  // Both start from the latest state, not from the one that was drawn: an answer can arrive much later.
  function update(change: (state: State) => State) {
    const from = way.steps.indexOf(latest.current.step);
    const next = change(latest.current);
    const to = way.steps.indexOf(next.step);
    latest.current = next;
    setState(next);
    goBack(from - to);
    for (const step of way.steps.slice(from + 1, to + 1)) {
      window.history.pushState({ flowkoStep: step }, "");
    }
  }

  const backTo = (step: Step) => goBack(way.steps.indexOf(latest.current.step) - way.steps.indexOf(step));

  return { state, update, backTo };
}
