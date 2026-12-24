// Flowko U35: from „Poišči stranko“ to the appointment on the calendar. The chosen visit opens on its day and stays
// marked (`found`) until another day, view, worker (on a phone) or appointment is opened, however that is done: a button,
// a link or the browser's Back; then nothing opens later either.
// The search is newer than the calendar (another device may have booked since), so the day is always read again, and only
// an answer to a question asked after the choice can say that the appointment is gone. Hence `reset` and not a look at the
// times of the answers, which would trust the device's clock.
import { createRef, useEffect, useRef, useState } from "react";

import type { DeskView } from "@calcom/features/flowkoBusiness/desk";
import { useLocale } from "@calcom/lib/hooks/useLocale";
import { trpc } from "@calcom/trpc/react";
import { showToast } from "@calcom/ui/components/toast";

import type { FoundBooking } from "./BookingBlock";
import type { OnChoose } from "./CustomerSearchResults";
import { focusUnlessTaken } from "./focusUnlessTaken";

type Found = FoundBooking & { memberId: number; date: string };

const isOn = (view: DeskView | undefined, bookingId: number) =>
  view?.days.some((day) => day.bookings.some((b) => b.bookingId === bookingId)) ?? false;

export function useFoundVisit(options: {
  /** The day on the screen; undefined until it is loaded. */
  view: DeskView | undefined;
  /** What the calendar shows, null outside „Dan“; `memberId` = the only worker on a phone, undefined for all. */
  shown: { date: string; memberId?: number | null } | null;
  /** The appointment whose details are open, or will be once its day is loaded. */
  openId: number | null;
  onOpen: (bookingId: number) => void;
  /** Closes this appointment, if it is the open one. */
  onClose: (bookingId: number) => void;
  /** The one this device is changing right now (useSavingBooking). */
  savingId: number | null;
  /** The search opens: what was going on in the calendar ends. */
  onSearch: () => void;
  /** Asks about unsaved work first; until the answer the panel stays under the question as it is. */
  guard: (action: () => void) => void;
  showDay: (date: string, memberId: number) => void;
}) {
  const { t } = useLocale();
  const utils = trpc.useUtils();
  const { view, shown, openId, onOpen, onClose, savingId, onSearch, guard, showDay } = options;
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  // Here, so it is still there when the panel opens again; never in the address or on the device, it is a customer's name.
  const [text, setText] = useState("");
  const [found, setFound] = useState<Found | null>(null);

  const isShown =
    found !== null &&
    shown?.date === found.date &&
    (shown.memberId === undefined || shown.memberId === found.memberId);
  const isLeft = found !== null && (!isShown || (openId !== null && openId !== found.bookingId));
  useEffect(() => {
    if (!found || !isLeft) return;
    setFound(null);
    onClose(found.bookingId);
  }, [found, isLeft, onClose]);

  // Moved to another day by another device, or to another worker, which makes a new appointment. Not while this device
  // saves its own change.
  const isGone =
    found !== null &&
    isShown &&
    view !== undefined &&
    openId === found.bookingId &&
    savingId !== found.bookingId &&
    !isOn(view, found.bookingId);
  useEffect(() => {
    if (!found || !isGone) return;
    setFound(null);
    onClose(found.bookingId);
    showToast(t("flowko_desk_search_gone"), "warning");
    focusUnlessTaken(buttonRef.current);
  }, [found, isGone, onClose, t]);

  const onOpenChange = (open: boolean) => {
    if (open) {
      if (found) onClose(found.bookingId); // One still waiting for its day must not open over the panel.
      onSearch();
    }
    setSearchOpen(open);
  };

  const onChoose: OnChoose = ({ bookingId, memberId }, date) =>
    guard(() => {
      // An older answer with the appointment opens it at once. One without it says nothing, so it is dropped, and a
      // question still on its way with it: whatever comes now was asked after the choice.
      const { day } = utils.viewer.flowko.bookings;
      if (isOn(day.getData({ date }), bookingId)) void day.invalidate({ date });
      else void day.reset({ date });
      setSearchOpen(false);
      showDay(date, memberId);
      setFound({ bookingId, memberId, date, ref: createRef<HTMLButtonElement>() });
      onOpen(bookingId);
    });

  return {
    found,
    search: { open: searchOpen, onOpenChange, text, onTextChange: setText, onChoose, buttonRef },
  };
}
