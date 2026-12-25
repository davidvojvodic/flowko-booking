// Flowko U41: the steps of a booking and the browser's history as one: each step forward is one entry that holds nothing
// but the name of the step, so the phone's own back goes one step back. The first step is the entry the page was opened
// with: back from there leaves the page, as everywhere. What is chosen lives in memory only; after a reload the page
// starts again and goes to that first entry.
"use client";

import { useEffect, useRef, useState } from "react";
import { indexOf, moveTo, ONLINE_STEPS, type OnlineStep, START, type VisitState } from "./visitSteps";

function stepIn(historyState: unknown): OnlineStep {
  const name = (historyState as { flowkoStep?: unknown } | null)?.flowkoStep;
  return ONLINE_STEPS.find((step) => step === name) ?? "services";
}

export function useVisitSteps(): {
  state: VisitState;
  /** Applies a choice; a step forward becomes an entry of the history, a step back leads to the one it has. */
  update: (change: (state: VisitState) => VisitState) => void;
  /** To a step that was already shown, with everything chosen since. */
  backTo: (step: OnlineStep) => void;
} {
  const [state, setState] = useState(START);
  const latest = useRef(state);
  const opened = useRef(false);
  /** A step back is on its way: a second tap must not go one further, out of the page. */
  const leaving = useRef(false);

  useEffect(() => {
    if (!opened.current) {
      opened.current = true;
      const entry = indexOf(stepIn(window.history.state));
      if (entry > 0) window.history.go(-entry);
    }
    function onPopState(event: PopStateEvent) {
      leaving.current = false;
      const asked = stepIn(event.state);
      const next = moveTo(latest.current, asked);
      latest.current = next;
      // Forward to a step that needs a choice first: back to the entry of the step that is shown.
      if (next.step !== asked) window.history.go(indexOf(next.step) - indexOf(asked));
      setState(next);
    }
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  /** Back in the history, once: while a step back is on its way, onPopState goes the rest of it. */
  function goBack(steps: number) {
    if (steps <= 0 || leaving.current) return;
    leaving.current = true;
    window.history.go(-steps);
  }

  // Both start from the latest state, not from the one that was drawn: an answer can arrive much later.
  function update(change: (state: VisitState) => VisitState) {
    const from = indexOf(latest.current.step);
    const next = change(latest.current);
    const to = indexOf(next.step);
    latest.current = next;
    setState(next);
    goBack(from - to);
    for (const step of ONLINE_STEPS.slice(from + 1, to + 1)) {
      window.history.pushState({ flowkoStep: step }, "");
    }
  }

  const backTo = (step: OnlineStep) => goBack(indexOf(latest.current.step) - indexOf(step));

  return { state, update, backTo };
}
