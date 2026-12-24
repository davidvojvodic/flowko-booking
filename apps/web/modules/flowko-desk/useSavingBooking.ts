// Flowko U35: the appointment this device is changing right now. The server saves a change and answers only after the mail
// and Google, so a refresh in between already shows the day without a moved appointment: that is the user's own change,
// nobody else's.
import { useCallback, useState } from "react";

/** Runs `save` for this appointment; `save` ends with closing what the change ended. */
export type WhileSaving = <R>(bookingId: number, save: () => Promise<R>) => Promise<R>;

export function useSavingBooking(): { savingId: number | null; whileSaving: WhileSaving } {
  const [savingId, setSavingId] = useState<number | null>(null);
  const whileSaving = useCallback(async <R>(bookingId: number, save: () => Promise<R>): Promise<R> => {
    setSavingId(bookingId);
    try {
      return await save();
    } finally {
      // Another one may be on its way already.
      setSavingId((id) => (id === bookingId ? null : id));
    }
  }, []);
  return { savingId, whileSaving };
}
