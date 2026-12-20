// Flowko U32c: the lines of „Prepis iz zvezka“ and their saving. One line is one `bookings.create`, one at a time (the
// server then sees the earlier lines of the same page). The last line is always the one to type in: a line that is
// sent gets a new empty one after it at once. A warning or an error stays on its own line, which can still be edited;
// any change makes it a draft again. Only `confirm` sends the override.
import { useRef, useState } from "react";

import type { FitProblem } from "@calcom/lib/flowkoSalon";

import type { DeskCreateInput, DeskWriteCode, DeskWrites } from "./useDeskWrites";

/** What the desk typed: text as typed, services as chosen (`serviceText` = letters not chosen yet). */
export type PaperCells = { time: string; serviceIds: number[]; serviceText: string; customer: string };

export type PaperLineData = PaperCells & {
  id: number;
  state: "draft" | "saving" | "saved" | "warning" | "error";
  /** What was sent last (not on a line that was never sent or was changed since). */
  payload?: DeskCreateInput;
  /** On a warning. */
  problems?: FitProblem[];
  googleUnavailable?: boolean;
  /** On an error: its code ("unknown" = no answer or an unexpected one) and the i18n key of its text. */
  code?: DeskWriteCode | "unknown" | "needs_actor";
  message?: string;
};

const emptyLine = (id: number): PaperLineData => ({
  id,
  state: "draft",
  time: "",
  serviceIds: [],
  serviceText: "",
  customer: "",
});

export type PaperQueue = {
  lines: PaperLineData[];
  edit: (id: number, cells: Partial<PaperCells>) => void;
  /** False = not taken: another line is being saved. */
  submit: (id: number, payload: DeskCreateInput) => boolean;
  /** „Vseeno shrani“ of a line with a warning. */
  confirm: (id: number) => boolean;
  remove: (id: number) => void;
};

export function usePaperQueue(create: DeskWrites["create"]): PaperQueue {
  const [lines, setLines] = useState<PaperLineData[]>(() => [emptyLine(0)]);
  const nextId = useRef(1);
  const sending = useRef(false);

  /** Back to the typed cells alone plus `next`, so nothing of an earlier answer is left. */
  const replace = (id: number, next: Partial<PaperLineData> & Pick<PaperLineData, "state">) =>
    setLines((all) =>
      all.map((line) => {
        if (line.id !== id) return line;
        const { time, serviceIds, serviceText, customer } = line;
        return { id, time, serviceIds, serviceText, customer, ...next };
      })
    );

  async function save(id: number, payload: DeskCreateInput) {
    const outcome = await create(payload, { toasts: "none" });
    if (outcome.kind === "done") replace(id, { state: "saved", payload });
    else if (outcome.kind === "confirm") {
      const { problems, googleUnavailable } = outcome;
      replace(id, { state: "warning", payload, problems, googleUnavailable });
    } else if (outcome.kind === "error") {
      replace(id, { state: "error", payload, code: outcome.code, message: outcome.message });
    } else {
      replace(id, { state: "error", payload, code: "needs_actor", message: "flowko_desk_load_error" });
    }
  }

  function send(id: number, payload: DeskCreateInput): boolean {
    if (sending.current) return false;
    sending.current = true;
    replace(id, { state: "saving", payload });
    const fresh = emptyLine(nextId.current++);
    setLines((all) => (all[all.length - 1].id === id ? [...all, fresh] : all));
    void save(id, payload).finally(() => {
      sending.current = false;
    });
    return true;
  }

  return {
    lines,
    edit: (id, cells) => {
      const state = lines.find((l) => l.id === id)?.state;
      if (state !== "saving" && state !== "saved") replace(id, { state: "draft", ...cells });
    },
    submit: send,
    confirm: (id) => {
      const line = lines.find((l) => l.id === id);
      if (line?.state !== "warning" || !line.payload) return false;
      return send(id, { ...line.payload, confirmOverride: true });
    },
    remove: (id) => setLines((all) => (all.length > 1 ? all.filter((l) => l.id !== id) : all)),
  };
}
