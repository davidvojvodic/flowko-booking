// Flowko U28: move mode (R12). „Prestavi“ in the details sheet starts it; a tap in the same worker's column moves
// the booking there (taps in other columns are ignored), and so does the sheet's date + time field (`moveTo`).
// The state lives in the desk view, so it survives a date change (DateBar) and the switch to that worker's week:
// „move me to Thursday“ works. Esc or „Prekliči“ leaves it; success, or an answer that the booking can no longer
// move, leaves it too. A `needs_confirm` answer keeps the mode and holds the override dialog's data.
import { useCallback, useEffect, useRef, useState } from "react";

import type { DeskBooking } from "@calcom/features/flowkoBusiness/desk";
import type { FitProblem, Ms } from "@calcom/lib/flowkoSalon";

import type { DeskBookTarget } from "./WorkerColumn";
import type { DeskWriteOptions, DeskWriteOutcome, DeskWrites } from "./useDeskWrites";
import type { WhileSaving } from "./useSavingBooking"; // Flowko U35

export type MoveConfirm = {
  booking: DeskBooking;
  start: Ms;
  problems: FitProblem[];
  googleUnavailable: boolean;
  opts?: DeskWriteOptions;
};

export type MoveModeState = {
  /** The booking being moved by tapping; null outside move mode. */
  moving: DeskBooking | null;
  start: (booking: DeskBooking) => void;
  stop: () => void;
  /** A tap on the grid while moving: only the booking's own column counts. */
  tap: (target: DeskBookTarget) => void;
  /** Moves `booking` to `start` (also outside move mode: the details sheet's date + time field). */
  moveTo: (booking: DeskBooking, start: Ms, opts?: DeskWriteOptions) => Promise<DeskWriteOutcome<unknown>>;
  /** The override dialog's data after a `needs_confirm` answer (R8). */
  confirm: MoveConfirm | null;
  confirmOverride: () => Promise<void>;
  dismissConfirm: () => void;
};

/** Answers after which this booking cannot be moved at all: leave move mode. */
const ENDS_MOVE = new Set(["booking_not_active", "bad_booking", "worker_locked"]);

const justSave: WhileSaving = (_bookingId, save) => save(); // Flowko U35

export function useMoveMode(
  writes: DeskWrites,
  options: { onMoved?: (bookingId: number) => void; whileSaving?: WhileSaving } = {}
): MoveModeState {
  const [moving, setMoving] = useState<DeskBooking | null>(null);
  const [confirm, setConfirm] = useState<MoveConfirm | null>(null);
  const { onMoved, whileSaving = justSave } = options;

  // Flowko U35: how often it was stopped: a question that arrives after that is about a move the user has left.
  const stops = useRef(0);
  const stop = useCallback(() => {
    stops.current += 1;
    setMoving(null);
  }, []);

  // Flowko U35: only its own move: another appointment may be on the move by the time this one is saved.
  const end = useCallback(
    (bookingId: number) => setMoving((current) => (current?.bookingId === bookingId ? null : current)),
    []
  );

  const send = useCallback(
    (booking: DeskBooking, start: Ms, confirmOverride: boolean, opts?: DeskWriteOptions) =>
      whileSaving(booking.bookingId, async () => {
        const stopsBefore = stops.current;
        const outcome = await writes.move(
          {
            bookingId: booking.bookingId,
            start: new Date(start).toISOString(),
            ...(confirmOverride && { confirmOverride: true }),
          },
          opts
        );
        if (outcome.kind === "confirm" && stops.current === stopsBefore) {
          setConfirm({
            booking,
            start,
            problems: outcome.problems,
            googleUnavailable: outcome.googleUnavailable,
            opts,
          });
        } else if (outcome.kind === "done") {
          end(booking.bookingId);
          onMoved?.(booking.bookingId);
        } else if (outcome.kind === "error" && ENDS_MOVE.has(outcome.code)) {
          end(booking.bookingId);
        }
        return outcome;
      }),
    [writes, onMoved, whileSaving, end]
  );

  const moveTo = useCallback(
    (booking: DeskBooking, start: Ms, opts?: DeskWriteOptions) => send(booking, start, false, opts),
    [send]
  );

  const tap = useCallback(
    (target: DeskBookTarget) => {
      if (!moving || target.memberId !== moving.memberId) return;
      void send(moving, target.start, false);
    },
    [moving, send]
  );

  const confirmOverride = useCallback(async () => {
    if (!confirm) return;
    setConfirm(null);
    await send(confirm.booking, confirm.start, true, confirm.opts);
  }, [confirm, send]);

  const dismissConfirm = useCallback(() => setConfirm(null), []);

  useEffect(() => {
    if (!moving || confirm) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") stop();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [moving, confirm, stop]);

  return {
    moving,
    start: (booking: DeskBooking) => {
      setConfirm(null);
      setMoving(booking);
    },
    stop,
    tap,
    moveTo,
    confirm,
    confirmOverride,
    dismissConfirm,
  };
}
