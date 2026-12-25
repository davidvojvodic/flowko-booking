// Flowko U28: the booking details sheet. What the booking is (title, time, steps, customer), its history („who did
// what“, design §3, oldest first, overrides listed), and the actions its server flags allow (R5): „Prestavi“
// (tap mode, or the date + time field here, R12), „Prestavi k drugemu delavcu“ (re-enter, only `mayReenter`),
// no-show and its undo (D4), cancel with an optional reason. Every write goes through useDeskWrites (actor, R13).
// Flowko U28c (David, 2026-11-08): „Prestavi“ opens a move panel inside this sheet (date, the booking's worker's
// free starts, time, „Potrdi prestavitev“ through moveMode.moveTo); a link under it starts the calendar tap mode.
// Flowko U29e (E6, R12): a cancelled booking (day view) opens this sheet: a badge with the label („Odpovedala
// stranka“ / „Odpovedano“), „Razlog: …“ when a reason is stored (every desk role sees it, David 13 Nov Q3), and a
// customer cancel's history line „Odpovedala stranka · …“ (`byCustomer`, read for CANCELLED and, since U42, for
// RESCHEDULED: „Prestavila stranka · …“); its flags are all false, so of the actions only „Naslednji termin“ shows. Flowko U32b: a copied booking's first history line is „Prepisano iz zvezka: …“; a customer
// with a name only reads „Brez kontakta“. Flowko U32d: „Popravi podatke“ under the customer (CorrectCustomerPanel), only one
// of the two panels open at a time; its history line names the corrected fields. Flowko U33: „Naslednji termin“ starts a new booking from this one, whatever
// its state (also cancelled, ended or a no-show); a worker's own login gets it on her own bookings only. Flowko U36: „Potek termina“ (the steps in words) only when it has more than one line; a single one,
// or an untrusted copy, would repeat the title and the time above it. Flowko U37: the heading is the services as on the
// calendar and the worker's name ends the line with the time; the stored title has both names in it, and an older one
// reads „med Ana in Marija“, which is wrong Slovene. E10.1: every name, time and reason interpolation passes RAW (React escapes once).
import { type RefObject, useEffect, useId, useRef, useState } from "react";

import dayjs from "@calcom/dayjs";
import type { DeskBooking } from "@calcom/features/flowkoBusiness/desk";
import { formatHm, visitLines } from "@calcom/lib/flowkoBusiness/desk";
import { printPhone } from "@calcom/lib/flowkoBusiness/printPhone"; // Flowko U32c
import { localDateSchema, todayIn } from "@calcom/lib/flowkoBusiness/roster";
import type { Ms } from "@calcom/lib/flowkoSalon";
import { wallClockToMs } from "@calcom/lib/flowkoSalon";
import { useLocale } from "@calcom/lib/hooks/useLocale";
import { Badge } from "@calcom/ui/components/badge";
import { Button } from "@calcom/ui/components/button";
import { ConfirmationDialogContent, Dialog } from "@calcom/ui/components/dialog";
import { Label, TextArea, TextField } from "@calcom/ui/components/form";
import { Sheet, SheetBody, SheetContent, SheetHeader, SheetTitle } from "@calcom/ui/components/sheet";
import { RAW } from "@calcom/web/lib/flowko/i18nRaw";

import { cancelledLabelKey, ms } from "./BookingBlock";
import { CorrectCustomerPanel } from "./CorrectCustomerPanel"; // Flowko U32d
import { useDeskContext } from "./DeskContext";
import { FreeStartChips } from "./FreeStartChips";
import { focusUnlessTaken } from "./focusUnlessTaken"; // Flowko U35
import { useDeskWrites } from "./useDeskWrites";

type T = (key: string, opts?: Record<string, unknown>) => string;
type Action = DeskBooking["actions"][number];

const when = (iso: string, timeZone: string) => dayjs(iso).tz(timeZone).format("D. M. YYYY HH:mm");
const dayOf = (iso: string, timeZone: string) => dayjs(iso).tz(timeZone).format("YYYY-MM-DD");

/** „iz 13:00 na 13:30“ on the same day, else with the day: „iz 17. 11. 08:30 na 16. 11. 09:00“. */
function fromTo(from: string, to: string, timeZone: string) {
  if (dayOf(from, timeZone) === dayOf(to, timeZone)) {
    return { from: formatHm(ms(from), timeZone), to: formatHm(ms(to), timeZone) };
  }
  const f = (iso: string) => dayjs(iso).tz(timeZone).format("D. M. HH:mm");
  return { from: f(from), to: f(to) };
}

function record(details: unknown): Record<string, unknown> {
  return typeof details === "object" && details !== null ? (details as Record<string, unknown>) : {};
}

/**
 * The history as lines, oldest first; actions the desk has no line for are left out. Flowko U41: `online` = the customer
 * booked it on the page, so its first line says that instead of a name.
 */
export function historyLines(actions: Action[], timeZone: string, t: T, online = false): string[] {
  const lines: string[] = [];
  for (const a of actions) {
    const d = record(a.details);
    const base = {
      name: a.actorName ?? t("flowko_desk_history_unknown_actor"),
      time: when(a.at, timeZone),
      ...RAW,
    };
    if (a.kind === "CREATED" && online)
      lines.push(t("flowko_desk_history_online", { time: base.time, ...RAW }));
    else if (a.kind === "CREATED")
      // Flowko U32b: copied from the notebook.
      lines.push(t(d.copied === true ? "flowko_desk_history_copied" : "flowko_desk_history_created", base));
    else if (a.kind === "RESCHEDULED" && typeof d.fromStart === "string" && typeof d.toStart === "string")
      lines.push(
        // Flowko U42: the customer, by the link; the text has no name.
        t(a.byCustomer ? "flowko_desk_history_rescheduled_customer" : "flowko_desk_history_rescheduled", {
          ...base,
          ...fromTo(d.fromStart, d.toStart, timeZone),
        })
      );
    else if (a.kind === "NO_SHOW")
      lines.push(
        t(d.noShow === false ? "flowko_desk_history_no_show_undone" : "flowko_desk_history_no_show", base)
      );
    // Flowko U29e (E6): a customer cancel (mail link): no member acted, so no „Odpovedano: <name>“.
    else if (a.kind === "CANCELLED")
      lines.push(
        a.byCustomer
          ? t("flowko_desk_history_cancelled_customer", { time: base.time, ...RAW })
          : t("flowko_desk_history_cancelled", base)
      );
    // Flowko U32d: the kind is an older, otherwise unused one; only a correction has `corrected`.
    else if (a.kind === "GUESTS_ADDED" && Array.isArray(d.corrected))
      lines.push(
        t("flowko_desk_history_corrected", {
          ...base,
          list: d.corrected.map((field) => t(`flowko_desk_corrected_${field}`)).join(", "),
        })
      );
    else continue;
    const overrides = Array.isArray(d.overrides) ? d.overrides.filter((k) => typeof k === "string") : [];
    if (overrides.length > 0) {
      const list = overrides.map((k) => t(`flowko_desk_override_${k}`)).join(", ");
      lines.push(t("flowko_desk_history_overrides", { list, ...RAW }));
    }
  }
  return lines;
}

export function BookingDetailsSheet(props: {
  booking: DeskBooking;
  onClose: () => void;
  /** Flowko U35: the appointment on the calendar that gets the focus when this closes. */
  returnFocusTo?: RefObject<HTMLElement>;
}) {
  const { t } = useLocale();
  const ctx = useDeskContext();
  const writes = useDeskWrites(ctx);
  const { booking, onClose } = props;
  const timeZone = ctx.view?.timeZone ?? "UTC";
  const startMs = ms(booking.start);

  // Flowko U28c (M2): the move panel, closed until „Prestavi“; date = the booking's business-local date, no time.
  const [moveOpen, setMoveOpen] = useState(false);
  const [moveDate, setMoveDate] = useState(() => todayIn(timeZone, new Date(startMs)));
  const [moveTime, setMoveTime] = useState("");
  const [moveError, setMoveError] = useState<string | null>(null);
  // Flowko U32d
  const [correctOpen, setCorrectOpen] = useState(false);
  const correctRef = useRef<HTMLButtonElement & HTMLAnchorElement>(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  // Flowko U28c (review): opening the panel brings it into view (it sits under the action row, below the fold on a
  // phone) and moves focus to its heading, so Tab goes straight to Datum. The heading, not Datum itself: focusing a
  // date input would pop the native date picker on phones.
  const panelRef = useRef<HTMLFormElement>(null);
  const panelTitleRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (!moveOpen) return;
    panelRef.current?.scrollIntoView?.({ block: "nearest" });
    panelTitleRef.current?.focus();
  }, [moveOpen]);

  const lines = visitLines(booking.steps ?? []); // Flowko U36
  // Flowko U37
  const lineId = useId();
  const title = booking.serviceNames.join(", ") || booking.title;
  const worker = ctx.view?.days.flatMap((d) => d.columns).find((c) => c.memberId === booking.memberId);
  const history = historyLines(booking.actions, timeZone, t, booking.online);
  const cancelledKey = cancelledLabelKey(booking);
  // Flowko U33: the desk's booking right (desk-view's canBook); the server checks it again.
  const mayBookNext = !ctx.actor.fixed || booking.memberId === ctx.view?.me.memberId;

  const moveToField = async () => {
    let start: Ms;
    try {
      start = wallClockToMs(moveDate, moveTime, timeZone);
    } catch {
      setMoveError("flowko_desk_required_time");
      return;
    }
    setMoveError(null);
    setBusy(true);
    const outcome = await ctx.moveMode.moveTo(booking, start, { fieldCodes: ["in_past"] });
    setBusy(false);
    if (outcome.kind === "error" && outcome.code === "in_past") setMoveError(outcome.message);
  };

  const toggleNoShow = async () => {
    setBusy(true);
    await writes.noShow({ bookingId: booking.bookingId, noShow: !booking.noShow });
    setBusy(false);
  };

  const cancel = () =>
    ctx.whileSaving(booking.bookingId, async () => {
      setBusy(true);
      const outcome = await writes.cancel({ bookingId: booking.bookingId, reason: reason.trim() || null });
      setBusy(false);
      if (outcome.kind === "done") {
        setCancelOpen(false);
        onClose();
      }
    });

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        aria-describedby={lineId}
        onCloseAutoFocus={() => {
          // Flowko U35: unless the next sheet („Naslednji termin“) has it already.
          focusUnlessTaken(props.returnFocusTo?.current);
        }}>
        <SheetHeader>
          <SheetTitle>{title}</SheetTitle>
          <p id={lineId} data-testid="desk-details-time" className="text-default text-sm">
            {dayjs(booking.start).tz(timeZone).format("D. M. YYYY")} · {formatHm(startMs, timeZone)}–
            {formatHm(ms(booking.end), timeZone)}
            {worker?.displayName && ` · ${worker.displayName}`}
          </p>
          {booking.noShow && <Badge variant="orange">{t("flowko_desk_no_show_mark")}</Badge>}
          {cancelledKey && (
            <Badge variant="gray" data-testid="desk-details-cancelled">
              {t(cancelledKey)}
            </Badge>
          )}
          {cancelledKey && booking.cancelReason && (
            <p data-testid="desk-details-cancel-reason" className="text-default whitespace-pre-line text-sm">
              {t("flowko_desk_cancel_reason_line", { reason: booking.cancelReason, ...RAW })}
            </p>
          )}
        </SheetHeader>
        <SheetBody className="flex flex-col gap-5">
          {lines.length > 1 && (
            <section className="flex flex-col gap-1">
              <h3 className="text-emphasis text-sm font-semibold">{t("flowko_desk_steps")}</h3>
              <ul className="text-default flex flex-col gap-1 text-sm">
                {lines.map((line) => (
                  <li
                    key={line.start}
                    data-testid="desk-details-step"
                    className="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-3.5">
                    <span className="tabular-nums">
                      {formatHm(ms(line.start), timeZone)}–{formatHm(ms(line.end), timeZone)}
                    </span>{" "}
                    <span className="break-words">
                      {line.kind === "processing" ? t("flowko_desk_step_processing") : line.serviceName}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="flex flex-col gap-1">
            <h3 className="text-emphasis text-sm font-semibold">{t("flowko_desk_customer")}</h3>
            <p className="text-default text-sm">{booking.customer.name}</p>
            {booking.customer.phone && (
              <a className="text-default text-sm underline" href={`tel:${booking.customer.phone}`}>
                {printPhone(booking.customer.phone)}
              </a>
            )}
            {booking.customer.email && (
              <a className="text-default text-sm underline" href={`mailto:${booking.customer.email}`}>
                {booking.customer.email}
              </a>
            )}
            {/* Flowko U32b: a name only. */}
            {!booking.customer.phone && !booking.customer.email && (
              <>
                <p className="text-default text-sm">{t("flowko_desk_no_contact")}</p>
                <p className="text-subtle text-xs">{t("flowko_desk_no_contact_hint")}</p>
              </>
            )}
            {/* Flowko U32d */}
            {booking.mayCorrect && (
              <div className="mt-2 flex flex-col gap-3">
                <Button
                  ref={correctRef}
                  color="secondary"
                  size="sm"
                  StartIcon="pencil"
                  className="self-start"
                  aria-expanded={correctOpen}
                  onClick={() => {
                    setMoveOpen(false);
                    setCorrectOpen(true);
                  }}>
                  {t("flowko_desk_correct")}
                </Button>
                {correctOpen && (
                  <CorrectCustomerPanel
                    booking={booking}
                    onClose={() => {
                      setCorrectOpen(false);
                      correctRef.current?.focus();
                    }}
                  />
                )}
              </div>
            )}
          </section>

          {(booking.mayMove ||
            booking.mayReenter ||
            booking.mayNoShow ||
            booking.mayCancel ||
            mayBookNext) && (
            <section className="flex flex-col gap-3">
              <div className="flex flex-wrap gap-2">
                {booking.mayMove && (
                  <Button
                    StartIcon="arrow-right"
                    aria-expanded={moveOpen}
                    onClick={() => {
                      // Flowko U28c (M2): opens the move panel below; the calendar mode is the panel's link.
                      setMoveError(null);
                      setCorrectOpen(false); // Flowko U32d
                      setMoveOpen(true);
                    }}>
                    {t("flowko_desk_move")}
                  </Button>
                )}
                {mayBookNext && (
                  // Flowko U33
                  <Button
                    color="secondary"
                    StartIcon="calendar"
                    onClick={() => {
                      ctx.setNextFrom(booking);
                      onClose();
                    }}>
                    {t("flowko_desk_next")}
                  </Button>
                )}
                {booking.mayReenter && (
                  <Button
                    color="secondary"
                    StartIcon="users"
                    onClick={() => {
                      ctx.setReenterFrom(booking);
                      onClose();
                    }}>
                    {t("flowko_desk_reenter")}
                  </Button>
                )}
                {booking.mayNoShow && (
                  <Button
                    color="secondary"
                    StartIcon={booking.noShow ? "rotate-ccw" : "user-x"}
                    disabled={busy}
                    onClick={() => void toggleNoShow()}>
                    {t(booking.noShow ? "flowko_desk_no_show_undo" : "flowko_desk_no_show_mark_action")}
                  </Button>
                )}
                {booking.mayCancel && (
                  <Button color="destructive" StartIcon="ban" onClick={() => setCancelOpen(true)}>
                    {t("flowko_desk_cancel_booking")}
                  </Button>
                )}
              </div>
              {booking.mayMove && moveOpen && (
                // Flowko U28c (M2, M3): the move panel; the details above stay visible. A form, so Enter confirms.
                <form
                  ref={panelRef}
                  data-testid="desk-move-panel"
                  className="border-default bg-muted flex flex-col gap-3 rounded-md border p-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!busy && moveTime !== "") void moveToField();
                  }}>
                  <h3
                    ref={panelTitleRef}
                    tabIndex={-1}
                    className="text-emphasis text-sm font-semibold outline-none">
                    {t("flowko_desk_move_panel_title")}
                  </h3>
                  <TextField
                    name="flowko-desk-move-date"
                    type="date"
                    label={t("date")}
                    value={moveDate}
                    onChange={(e) => setMoveDate(e.target.value)}
                  />
                  {/* Flowko U32a: also when a service of the booking is gone: a move keeps its own steps. */}
                  {localDateSchema.safeParse(moveDate).success && (
                    <FreeStartChips
                      date={moveDate}
                      memberId={booking.memberId}
                      timeZone={timeZone}
                      value={moveTime}
                      onPick={setMoveTime}
                      movingBookingId={booking.bookingId}
                    />
                  )}
                  <TextField
                    name="flowko-desk-move-time"
                    type="time"
                    label={t("time")}
                    step={(ctx.view?.slotStepMinutes ?? 15) * 60}
                    value={moveTime}
                    onChange={(e) => setMoveTime(e.target.value)}
                  />
                  {moveError && (
                    <p role="alert" className="text-error text-sm">
                      {t(moveError)}
                    </p>
                  )}
                  <div className="flex flex-wrap justify-end gap-2">
                    <Button
                      color="secondary"
                      onClick={() => {
                        setMoveError(null);
                        setMoveOpen(false);
                      }}>
                      {t("cancel")}
                    </Button>
                    <Button type="submit" disabled={busy || moveTime === ""} loading={busy}>
                      {t("flowko_desk_move_confirm")}
                    </Button>
                  </div>
                  <button
                    type="button"
                    className="text-subtle hover:text-emphasis self-start text-sm underline"
                    onClick={() => {
                      ctx.moveMode.start(booking);
                      onClose();
                    }}>
                    {t("flowko_desk_move_on_calendar")}
                  </button>
                </form>
              )}
            </section>
          )}

          {history.length > 0 && (
            <section className="flex flex-col gap-1">
              <h3 className="text-emphasis text-sm font-semibold">{t("flowko_desk_history")}</h3>
              <ul className="text-subtle text-sm">
                {history.map((line, i) => (
                  // History lines may repeat (two identical marks); the order is the identity.
                  // biome-ignore lint/suspicious/noArrayIndexKey: append-only list, never reordered
                  <li key={i} data-testid="desk-history-line">
                    {line}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </SheetBody>
        <Dialog open={cancelOpen} onOpenChange={setCancelOpen}>
          <ConfirmationDialogContent
            variety="danger"
            title={t("flowko_desk_cancel_booking")}
            cancelBtnText={t("cancel")}
            confirmBtn={
              <Button color="destructive" loading={busy} onClick={() => void cancel()}>
                {t("flowko_desk_cancel_booking")}
              </Button>
            }>
            <div className="mt-3">
              {/* Flowko U28: TextAreaField's label points at an id its textarea never gets; Label + TextArea do. */}
              <Label htmlFor="flowko-desk-cancel-reason">{t("flowko_desk_cancel_reason")}</Label>
              <TextArea
                id="flowko-desk-cancel-reason"
                maxLength={500}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </div>
          </ConfirmationDialogContent>
        </Dialog>
      </SheetContent>
    </Sheet>
  );
}
