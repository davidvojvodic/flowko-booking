// Flowko U32c: the lines of „Prepis iz zvezka“ and their saving. One line is one `bookings.create`, one at a time and
// in page order (the server then sees the earlier lines of the same page), while the desk types on. The last line is
// always the one to type in: a line that is sent gets a new empty one after it at once. A warning or an error stays on
// its own line and the others go on; any change makes it a draft again. Only `confirm` sends the override.
// A lost answer (code "unknown", or none for 45 s) may have been saved: the day is read at once and before every retry, and the same
// appointment there makes the line saved. Until that is clear the line cannot be changed, only retried or removed.
// Each line keeps the `create` of the moment it was sent, so it is recorded for the person chosen at that moment.
// The lines belong to one page (date and worker). A page with open lines stays, whatever the desk shows meanwhile
// (midnight, a worker locked on another device); the desk asks before the user leaves it and then calls `discard`.
import { useReducer, useRef } from "react";

import type { DeskBooking, DeskColumn } from "@calcom/features/flowkoBusiness/desk";
import { isAlreadySaved } from "@calcom/lib/flowkoBusiness/paperEntry";
import type { FitProblem } from "@calcom/lib/flowkoSalon";

import type { DeskCreateInput, DeskWriteCode, DeskWrites } from "./useDeskWrites";

/** What the desk typed: text as typed, services as chosen (`serviceText` = letters not chosen yet). */
export type PaperCells = { time: string; serviceIds: number[]; serviceText: string; customer: string };

/** One save, and when the appointment ends (to find it on the day after a lost answer). */
export type PaperPayload = DeskCreateInput & { end: string };

export type PaperPage = { date: string; column: DeskColumn };

export type PaperLineData = PaperCells & {
  id: number;
  /** "saving" from Enter on, also while it waits for the lines before it. */
  state: "draft" | "saving" | "saved" | "warning" | "error";
  /** What was sent last (not on a line that was never sent or was changed since). */
  payload?: PaperPayload;
  /** On a warning. */
  problems?: FitProblem[];
  googleUnavailable?: boolean;
  /** On an error: its code ("unknown" = no answer or an unexpected one) and the i18n key of its text. */
  code?: DeskWriteCode | "unknown" | "needs_actor";
  message?: string;
};

/** A save or a read of the day that has not answered by then counts as a lost answer. */
const ANSWER_MS = 45_000;
const orAfter = <T>(answer: Promise<T>, late: T): Promise<T> => {
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(late), ANSWER_MS);
  });
  return Promise.race([answer, timeout]).finally(() => clearTimeout(timer));
};

/** What becomes of a line; its typed cells stay. */
type LineChange = Partial<PaperLineData> & Pick<PaperLineData, "state">;
type Waiting = { id: number; payload: PaperPayload; create: DeskWrites["create"]; answerLost: boolean };
type Sheet = { page: PaperPage | null; lines: PaperLineData[]; waiting: Waiting[]; nextId: number };

const emptyLine = (id: number): PaperLineData => ({
  id,
  state: "draft",
  time: "",
  serviceIds: [],
  serviceText: "",
  customer: "",
});
const newSheet = (page: PaperPage | null): Sheet => ({ page, lines: [emptyLine(0)], waiting: [], nextId: 1 });

const samePage = (a: PaperPage | null, b: PaperPage | null) =>
  a?.date === b?.date && a?.column.memberId === b?.column.memberId;

/** Lost when the page goes: everything but saved lines and the empty one. */
const isOpen = (line: PaperLineData) =>
  line.state === "draft"
    ? line.serviceIds.length > 0 || `${line.time}${line.serviceText}${line.customer}`.trim() !== ""
    : line.state !== "saved";
const isLocked = (line: PaperLineData) =>
  line.state === "saving" || line.state === "saved" || line.code === "unknown";

export type PaperQueue = {
  /** The page the lines belong to; null while there is none. */
  page: PaperPage | null;
  lines: PaperLineData[];
  saved: number;
  open: number;
  /** Lines are open and all of them are on their way: nothing to ask yet. */
  settling: boolean;
  edit: (id: number, cells: Partial<PaperCells>) => void;
  /** False = not taken: the line is on its way, saved, or its answer was lost. */
  submit: (id: number, payload: PaperPayload) => boolean;
  /** „Vseeno shrani“ of a line with a warning. */
  confirm: (id: number) => boolean;
  /** „Poskusi znova“ of a line with an error: the same save again. */
  retry: (id: number) => boolean;
  remove: (id: number) => void;
  /** Drops every line; a save already on its way still ends. */
  discard: () => void;
};

export function usePaperQueue(props: {
  /** The date and worker the desk shows now; null = the copying screen is closed or the day still loads. */
  page: PaperPage | null;
  create: DeskWrites["create"];
  /** The bookings of the shown day, read now; null or a rejection = they could not be read. */
  readDay: () => Promise<DeskBooking[] | null>;
  /** After the last waiting line: the desk's views are out of date. */
  refresh: () => Promise<unknown>;
}): PaperQueue {
  const latest = useRef(props);
  latest.current = props;
  // A ref, not state: the saving goes on between renders, and a callback of an earlier render must see today's lines.
  const [, draw] = useReducer((n: number) => n + 1, 0);
  const sheetRef = useRef<Sheet | null>(null);
  const running = useRef(false);

  let sheet = sheetRef.current;
  if (!sheet || (!samePage(sheet.page, props.page) && !sheet.lines.some(isOpen)))
    sheet = newSheet(props.page);
  else if (samePage(sheet.page, props.page)) sheet.page = props.page;
  sheetRef.current = sheet;
  const current = () => sheetRef.current as Sheet;

  /** Back to the typed cells plus `next`, so nothing of an earlier answer is left. */
  const replace = (on: Sheet, id: number, next: LineChange) => {
    on.lines = on.lines.map((line) => {
      if (line.id !== id) return line;
      const { time, serviceIds, serviceText, customer } = line;
      return { id, time, serviceIds, serviceText, customer, ...next };
    });
    draw();
  };

  const readDay = () =>
    orAfter(
      Promise.resolve()
        .then(() => latest.current.readDay())
        .catch(() => null),
      null
    );

  /** One save with its look at the day; what the line becomes. */
  async function save({ payload, create, answerLost }: Waiting): Promise<LineChange> {
    const unknown = (message: string): LineChange => ({ state: "error", payload, code: "unknown", message });
    const unclear = unknown("flowko_desk_paper_unclear");
    if (answerLost) {
      const bookings = await readDay();
      // Not known whether it is there: sending it again could double it.
      if (!bookings) return unclear;
      if (isAlreadySaved(bookings, payload)) return { state: "saved" };
    }
    const { end: _end, ...input } = payload;
    const outcome = await orAfter(create(input, { toasts: "none", refresh: false }), {
      kind: "error",
      code: "unknown",
      message: "something_went_wrong",
    });
    if (outcome.kind === "done") return { state: "saved" };
    const lost = outcome.kind === "error" && outcome.code === "unknown";
    // The day is fresh before „Vseeno shrani“ shows. After a lost answer any refusal can be the first try itself.
    if (lost || answerLost || outcome.kind === "confirm") {
      const bookings = await readDay();
      if ((lost || answerLost) && bookings && isAlreadySaved(bookings, payload)) return { state: "saved" };
      if ((lost || answerLost) && !bookings) return unclear;
      if (lost) return unknown(outcome.message);
    }
    if (outcome.kind === "confirm") {
      const { problems, googleUnavailable } = outcome;
      return { state: "warning", payload, problems, googleUnavailable };
    }
    if (outcome.kind === "error") {
      return { state: "error", payload, code: outcome.code, message: outcome.message };
    }
    return { state: "error", payload, code: "needs_actor", message: "flowko_desk_load_error" };
  }

  async function sendWaiting() {
    if (running.current) return;
    running.current = true;
    let outOfDate = false;
    for (;;) {
      const on = current();
      // Page order: a line confirmed or retried goes before the lines below it, which then see it.
      const next = on.waiting.reduce<Waiting | null>((top, w) => (top && top.id < w.id ? top : w), null);
      if (!next) break;
      on.waiting = on.waiting.filter((w) => w !== next);
      const result = await save(next);
      if (result.state !== "warning") outOfDate = true;
      replace(on, next.id, result);
    }
    running.current = false;
    if (outOfDate) {
      void Promise.resolve()
        .then(() => latest.current.refresh())
        .catch(() => undefined);
    }
  }

  function send(id: number, payload: PaperPayload, answerLost = false): boolean {
    const on = current();
    on.waiting = [...on.waiting, { id, payload, create: props.create, answerLost }];
    if (on.lines[on.lines.length - 1].id === id) on.lines = [...on.lines, emptyLine(on.nextId++)];
    replace(on, id, { state: "saving", payload });
    void sendWaiting();
    return true;
  }

  const open = sheet.lines.filter(isOpen);
  const lineOf = (id: number) => current().lines.find((l) => l.id === id);

  return {
    page: sheet.page,
    lines: sheet.lines,
    saved: sheet.lines.filter((l) => l.state === "saved").length,
    open: open.length,
    settling: open.length > 0 && open.every((l) => l.state === "saving"),
    edit: (id, cells) => {
      const line = lineOf(id);
      if (line && !isLocked(line)) replace(current(), id, { state: "draft", ...cells });
    },
    submit: (id, payload) => {
      const line = lineOf(id);
      return line !== undefined && !isLocked(line) && send(id, payload);
    },
    confirm: (id) => {
      const line = lineOf(id);
      if (line?.state !== "warning" || !line.payload) return false;
      return send(id, { ...line.payload, confirmOverride: true });
    },
    retry: (id) => {
      const line = lineOf(id);
      if (line?.state !== "error" || !line.payload) return false;
      return send(id, line.payload, line.code === "unknown");
    },
    remove: (id) => {
      const on = current();
      const line = lineOf(id);
      // The last line is the one to type in.
      if (
        !line ||
        line.state === "saving" ||
        line.state === "saved" ||
        line === on.lines[on.lines.length - 1]
      )
        return;
      on.lines = on.lines.filter((l) => l !== line);
      draw();
    },
    discard: () => {
      sheetRef.current = newSheet(latest.current.page);
      draw();
    },
  };
}
