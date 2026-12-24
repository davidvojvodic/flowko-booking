// Flowko U28: the desk (/koledar), client-only (desk-view-client.tsx). Day view: one column per worker, the date
// in the URL (?date=, default today in the business time zone from the server's clock), polling every 30 s
// (R13), the „who are you“ chip (R9), and on a phone one column at a time with a worker select (R15). Taps open
// the booking sheet (empty spot) or the details sheet (a booking); in move mode (R12) a tap moves the booking
// instead, and the mode survives a date change because its state lives here. From md up the week view (D2,
// ?view=week&worker=) shows one worker x seven days; a phone always gets the day view.
// Flowko U29a (S7): the chip only when the owner's „shared device“ switch is on (business.me.sharedDevice); off, the
// signed-in member acts and no role sees a chip. Rights (canBook) stay with the role. `me` polls with the desk
// (useDeskBusinessMePoll), so a tablet left open follows a switch saved on another device.
// Flowko U29b (S1, S13): „Urnik“ (?view=roster, ?rosterMode=week|usual) on every size: the day/week reads stop, the
// chip and the worker pickers hide, move mode ends on entry, and „today“ comes from roster.week. The Urnik draft and
// its leave guard live here (keyed by week + mode, so a date inside the week and a resize keep it); a date change
// into another week, a view change, a mode change and a day-header tap run through the guard.
// Flowko U32a: „Natisni dan“ (from md up, „Dan“ only) prints the day: DayPrint, hidden on screen, is mounted with it.
// Flowko U32c: „Prepis iz zvezka“ (from md up, „Dan“ only) shows PaperEntry in place of the calendar: the table and the
// chosen worker's day. The worker is ?worker=, else the user's own column, else the first one they may book in. Another
// view ends it; another date keeps it. Its lines live here (usePaperQueue), so a narrow window or a turned tablet keeps
// them. While a line is open, leaving its date, worker or view asks through the leave guard, and the desk's „today“
// waits: after midnight the page of the old day stays until it is done.
// Flowko U35: „Poišči stranko“ in every view and on every size. A visit chosen there opens on its day and stays marked
// (`found`) until something else is opened. Unsaved work asks first, opening the search ends a move, and an appointment
// that another device has moved away in the meantime gives a message in place of a day without it.
"use client";

// Flowko U29e (E10.1): the phone worker option and the move banners pass RAW (a name or a customer shows once).
import { createRef, useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { DeskBooking } from "@calcom/features/flowkoBusiness/desk";
import { todayIn } from "@calcom/lib/flowkoBusiness/roster";
import { useLocale } from "@calcom/lib/hooks/useLocale";
import useMediaQuery from "@calcom/lib/hooks/useMediaQuery";
import { trpc } from "@calcom/trpc/react";
import { Button } from "@calcom/ui/components/button";
import { showToast } from "@calcom/ui/components/toast"; // Flowko U35
import { RAW } from "@calcom/web/lib/flowko/i18nRaw";
import { useFlowkoBusiness } from "@calcom/web/lib/flowko/useFlowkoBusiness";

import { ActorChip } from "./ActorChip";
import type { FoundBooking } from "./BookingBlock"; // Flowko U35
import { BookingDetailsSheet } from "./BookingDetailsSheet";
import { BookingSheet } from "./BookingSheet";
import { ConfirmProblemsDialog } from "./ConfirmProblemsDialog";
import { CustomerSearch } from "./CustomerSearch"; // Flowko U35
import type { OnChoose } from "./CustomerSearchResults"; // Flowko U35
import { DateBar, type DeskViewKind, type RosterModeKind, useDeskParams } from "./DateBar";
import { DayGrid } from "./DayGrid";
import { DayPrint } from "./DayPrint"; // Flowko U32a
import type { DeskContextValue } from "./DeskContext";
import { DeskContext } from "./DeskContext";
import { PaperEntry } from "./PaperEntry"; // Flowko U32c
import { RosterView } from "./RosterView";
import { WeekGrid, mondayOf } from "./WeekGrid";
import type { DeskBookTarget } from "./WorkerColumn";
import { WorkerPicker } from "./WorkerPicker";
import { useDeskActor } from "./useDeskActor";
import { useDeskBusinessMePoll, useDeskDay, useDeskMembers, useDeskWeek } from "./useDeskData";
import { useDeskWrites } from "./useDeskWrites";
import { useMoveMode } from "./useMoveMode";
import { usePaperQueue } from "./usePaperQueue"; // Flowko U32c
import { useRosterWeek } from "./useRosterData";
import { useRosterDraft } from "./useRosterDraft";
import { useUnsavedGuard } from "./useUnsavedGuard";

/** Below Tailwind's md (768 px). */
const PHONE_QUERY = "(max-width: 767px)";

export default function DeskView() {
  const { t } = useLocale();
  const business = useFlowkoBusiness();
  // Flowko U29a (S7): `me` (the shared device switch) polls with the desk, so the chip follows another device's save.
  useDeskBusinessMePoll();
  const utils = trpc.useUtils();
  const params = useDeskParams();
  const isPhone = useMediaQuery(PHONE_QUERY);

  // Until the server has answered, today is the browser's; then the business's (server clock, R18).
  const [today, setToday] = useState(() =>
    todayIn(Intl.DateTimeFormat().resolvedOptions().timeZone, new Date())
  );
  const date = params.state.date ?? today;
  // Flowko U28 (D2): the week view from md up; weekStart = the Monday of the business-zone date (not the browser's
  // or the profile's week start). The worker: ?worker= if it has a column, else the user's own, else the first.
  const weekMode = params.state.view === "week" && !isPhone;
  // Flowko U29b (S1, D2): Urnik on every size (no phone fallback). The usual week is the owner's (D5): any other
  // role reading ?rosterMode=usual gets the week mode.
  const inRoster = params.state.view === "roster";
  const me = business.status === "member" ? business.me : null;
  const rosterKind: RosterModeKind =
    params.state.rosterMode === "usual" && me?.role === "OWNER" ? "usual" : "week";
  const weekStart = mondayOf(date);
  // Flowko U29b (S13): outside Urnik the draft is scoped to no week, so leaving Urnik by any path drops it.
  const draft = useRosterDraft(inRoster ? weekStart : "", rosterKind);
  const roster = useRosterWeek(weekStart, { enabled: inRoster, paused: draft.dirty });
  const members = useDeskMembers();
  const workers = useMemo(() => (members.data ?? []).filter((m) => m.hasColumn), [members.data]);
  const meId = business.status === "member" ? business.me.memberId : null;
  const weekWorker =
    (
      workers.find((w) => w.memberId === params.state.worker) ??
      workers.find((w) => w.memberId === meId) ??
      workers[0]
    )?.memberId ?? null;
  const dayQuery = useDeskDay(date, { enabled: !weekMode && !inRoster });
  const weekQuery = useDeskWeek(weekStart, weekWorker, { enabled: weekMode });
  const day = weekMode ? weekQuery : dayQuery;
  const view = day.view;

  const session = useMemo(
    () =>
      me
        ? { businessId: me.businessId, memberId: me.memberId, role: me.role, sharedDevice: me.sharedDevice }
        : null,
    [me]
  );
  const actor = useDeskActor(session, members.data);

  const [bookTarget, setBookTarget] = useState<DeskBookTarget | null>(null);
  const [detailsBookingId, setDetailsBookingId] = useState<number | null>(null);
  const [reenterFrom, setReenterFrom] = useState<DeskBooking | null>(null);
  const [nextFrom, setNextFrom] = useState<DeskBooking | null>(null); // Flowko U33
  const [paperOpen, setPaperOpen] = useState(false); // Flowko U32c
  // Flowko U35: the text lives here, so it is still there when the panel opens again; never in the address or on the
  // device, it is a customer's name.
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchText, setSearchText] = useState("");
  const searchButton = useRef<HTMLButtonElement>(null);
  // Flowko U35: the appointment chosen from the search. Another day, view or (on a phone) worker lets go of it, however
  // it is opened: a button, a link or the browser's Back; then nothing opens later either.
  const [found, setFound] = useState<
    (FoundBooking & { memberId: number; date: string; chosenAt: number }) | null
  >(null);
  const foundInView =
    found !== null &&
    !weekMode &&
    !inRoster &&
    !paperOpen &&
    date === found.date &&
    (!isPhone || params.state.worker === found.memberId);
  useEffect(() => {
    if (!found || foundInView) return;
    setFound(null);
    setDetailsBookingId((open) => (open === found.bookingId ? null : open));
  }, [found, foundInView]);

  const writes = useDeskWrites({ actor, refetch: day.refetch, invalidate: day.invalidate });
  const closeDetails = useCallback(() => setDetailsBookingId(null), []);
  // Flowko U35: only its own: the search may have opened another one while the move was being saved.
  const closeMoved = useCallback(
    (bookingId: number) => setDetailsBookingId((open) => (open === bookingId ? null : open)),
    []
  );
  const moveMode = useMoveMode(writes, { onMoved: closeMoved });
  const moving = moveMode.moving;
  const onBook = (target: DeskBookTarget) => (moving ? moveMode.tap(target) : setBookTarget(target));
  // Flowko U28 (R5): a WORKER (fixed actor) books and moves only in her own column; the server refuses the rest.
  const canBook = (column: { isMe: boolean }) => !actor.fixed || column.isMe;
  const onOpenDetails = (bookingId: number) => {
    if (moving) return;
    setDetailsBookingId(bookingId);
    if (bookingId !== found?.bookingId) setFound(null); // Flowko U35
  };
  const detailsBooking =
    detailsBookingId === null
      ? undefined
      : view?.days.flatMap((d) => d.bookings).find((b) => b.bookingId === detailsBookingId);
  // Flowko U35: chosen, but not on the day. An answer from before the choice does not count, it is as if the day had not
  // been loaded; a later one is sure: another device has moved it to another day or to another worker (which makes a
  // new appointment).
  const foundMissing = foundInView && detailsBookingId === found.bookingId && !detailsBooking;
  const foundGone = foundMissing && view !== undefined && day.receivedAt > found.chosenAt;
  const shownDay = foundMissing ? undefined : view;
  useEffect(() => {
    if (!foundGone) return;
    setFound(null);
    setDetailsBookingId(null);
    showToast(t("flowko_desk_search_gone"), "warning");
    if (document.activeElement === document.body) searchButton.current?.focus();
  }, [foundGone, t]);

  const columns = view?.days[0]?.columns ?? [];
  // Flowko U32c: the columns a page can be copied into, the one asked for, and the page's lines.
  const paper = paperOpen && !isPhone && !weekMode && !inRoster;
  const paperWorkers = columns.filter((c) => !c.locked && canBook(c));
  const paperColumn =
    paperWorkers.find((c) => c.memberId === params.state.worker) ??
    paperWorkers.find((c) => c.isMe) ??
    paperWorkers[0];
  const paperQueue = usePaperQueue({
    page: paperOpen && paperColumn ? { date, column: paperColumn } : null,
    create: writes.create,
    readDay: async () => {
      const asked = Date.now();
      const answer = await day.refetch();
      // A failed or cancelled refetch still hands back the last answer, which says nothing about a save made since.
      if (answer.error || answer.dataUpdatedAt < asked) return null;
      return answer.data?.days.flatMap((d) => d.bookings) ?? null;
    },
    refresh: day.invalidate,
  });
  const paperBusy = paperQueue.open > 0;
  // Never dirty both at once: the roster's draft lives in „Urnik“ only, the lines in „Dan“ only.
  const { guard, dialog: unsavedDialog } = useUnsavedGuard(
    draft.dirty || paperBusy,
    () => {
      draft.discard();
      paperQueue.discard();
    },
    paperBusy
      ? {
          params: ["view", "date", "worker"],
          body: t("flowko_desk_paper_unsaved"),
          settling: paperQueue.settling,
        }
      : undefined
  );
  const togglePaper = () => {
    if (!paperOpen && moving) moveMode.stop();
    guard(() => setPaperOpen(!paperOpen));
  };
  const onWorkerChange = (memberId: number) => {
    if (memberId !== paperQueue.page?.column.memberId) guard(() => params.setWorker(memberId));
  };

  // Flowko U29b (S1): in Urnik only roster.week's `today` counts (a cached day answer never competes with it).
  const rosterToday = roster.view?.today;
  useEffect(() => {
    if (inRoster) {
      if (rosterToday && rosterToday !== today) setToday(rosterToday);
      return;
    }
    if (!view || paperBusy) return; // Flowko U32c: the open page keeps its day
    const businessToday = todayIn(view.timeZone, new Date(view.now));
    if (businessToday !== today) setToday(businessToday);
  }, [inRoster, rosterToday, view, today, paperBusy]);

  // Flowko U28c (M3): the moving booking's worker, by name (never declined), for the banner. An empty name falls
  // through to the next source; with none at all the banner names the customer instead (review).
  const movingWorkerName = moving
    ? (members.data ?? []).find((m) => m.memberId === moving.memberId)?.displayName ||
      columns.find((c) => c.memberId === moving.memberId)?.displayName ||
      ""
    : "";
  const openDay = (d: string) => {
    params.setView("day");
    params.setDate(d === today ? null : d);
  };
  // Flowko U29b (S13): Urnik's in-page switches. A date change inside the shown week runs at once (a phone day
  // arrow keeps the draft); another week, another view or mode asks first while the draft is dirty.
  const onDateChange = (next: string | null) => {
    const apply = () => params.setDate(next);
    // Flowko U32c: outside Urnik the guard asks only while a copied line is open.
    const stays = inRoster ? mondayOf(next ?? today) === weekStart : (next ?? today) === date;
    if (stays) apply();
    else guard(apply);
  };
  const onViewChange = (next: DeskViewKind) => {
    const apply = () => {
      setPaperOpen(false); // Flowko U32c
      // Flowko U29b (S1): no booking taps in Urnik, so entering it ends move mode.
      if (next === "roster" && moving) moveMode.stop();
      // Flowko U28 (R12): „move me to Thursday“: the week opens on the moving booking's worker.
      if (next === "week" && moving) params.setWorker(moving.memberId);
      params.setView(next);
    };
    if (inRoster && next === "roster") apply();
    else guard(apply);
  };
  const onRosterModeChange = (next: RosterModeKind) => {
    if (next !== rosterKind) guard(() => params.setRosterMode(next));
  };
  // Flowko U28 (R12, R15): on a phone in move mode the one column shown is the moving booking's worker.
  const phoneMemberId = isPhone
    ? (moving?.memberId ??
      (columns.find((c) => c.memberId === params.state.worker) ?? columns.find((c) => c.isMe) ?? columns[0])
        ?.memberId ??
      null)
    : null;

  const context: DeskContextValue = {
    date,
    view,
    actor,
    refetch: day.refetch,
    invalidate: day.invalidate,
    bookTarget,
    setBookTarget,
    detailsBookingId,
    setDetailsBookingId,
    moveMode,
    reenterFrom,
    setReenterFrom,
    nextFrom,
    setNextFrom,
  };

  const onSearchOpenChange = (open: boolean) => {
    if (open) {
      setDetailsBookingId(null); // One chosen before and still waiting for its day must not open over it.
      if (moving) moveMode.stop();
    }
    setSearchOpen(open);
  };
  // Flowko U35: from the search to the appointment, or first the question about unsaved work: until it is answered the
  // panel stays as it is under it. The search is newer than the day shown (another device may have booked since), so the
  // day is read again; the appointment opens when it is there.
  const openFound: OnChoose = ({ bookingId, memberId }, visitDate) =>
    guard(() => {
      setSearchOpen(false);
      setPaperOpen(false);
      openDay(visitDate);
      params.setWorker(memberId);
      setFound({
        bookingId,
        memberId,
        date: visitDate,
        chosenAt: Date.now(),
        ref: createRef<HTMLButtonElement>(),
      });
      setDetailsBookingId(bookingId);
      void utils.viewer.flowko.bookings.day.invalidate({ date: visitDate });
    });

  // Flowko U35: in the row with the views on a phone, left of the other buttons from md up.
  const customerSearch = (
    <CustomerSearch
      open={searchOpen}
      onOpenChange={onSearchOpenChange}
      text={searchText}
      onTextChange={setSearchText}
      onChoose={openFound}
      buttonRef={searchButton}
      isPhone={isPhone}
    />
  );

  // Flowko U28: the layout lets only members in, so „no business“ here is a failed or stale answer: no grid that
  // cannot write (no actor), the load error with a retry of business.me instead.
  if (business.status === "none") {
    return (
      <div className="flex flex-col items-center gap-3 py-12">
        <p className="text-default text-sm">{t("flowko_desk_load_error")}</p>
        <Button color="secondary" onClick={() => void utils.viewer.flowko.business.me.refetch()}>
          {t("try_again")}
        </Button>
      </div>
    );
  }

  return (
    <DeskContext.Provider value={context}>
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <DateBar
            date={date}
            today={today}
            view={inRoster ? "roster" : weekMode ? "week" : "day"}
            weekAvailable={!isPhone}
            rosterMode={rosterKind}
            onDateChange={onDateChange}
            onViewChange={onViewChange}
            besideViews={isPhone && customerSearch}
          />
          {/* Flowko U29b (S1): no chip in Urnik: roster writes record the signed-in user. */}
          <div className="flex flex-wrap items-center gap-2">
            {!isPhone && customerSearch}
            {/* Flowko U32a: a phone prints nothing from here (the browser's own print still gives the day). */}
            {!isPhone && !weekMode && !inRoster && (
              <Button color="secondary" disabled={!view} onClick={() => window.print()}>
                {t("flowko_desk_print_button")}
              </Button>
            )}
            {/* Flowko U32c: typing a page needs the room of a tablet. */}
            {!isPhone && !weekMode && !inRoster && (
              <Button
                color={paperOpen ? "primary" : "secondary"}
                aria-pressed={paperOpen}
                disabled={!paperOpen && paperWorkers.length === 0}
                onClick={togglePaper}>
                {t("flowko_desk_paper_button")}
              </Button>
            )}
            {me?.sharedDevice === true && !inRoster && <ActorChip actor={actor} />}
          </div>
        </div>
        {inRoster && !roster.view && roster.error ? (
          <div className="flex flex-col items-center gap-3 py-12">
            <p className="text-default text-sm">{t("flowko_desk_load_error")}</p>
            <Button color="secondary" onClick={() => void roster.refetch()}>
              {t("try_again")}
            </Button>
          </div>
        ) : null}
        {inRoster && (roster.view || !roster.error) && (
          <RosterView
            view={roster.view}
            isPending={roster.isPending}
            // Flowko U29c (R11): a newer roster.week answer clears Urnik's refresh-failed notice.
            receivedAt={roster.receivedAt}
            mode={rosterKind}
            date={date}
            today={today}
            isPhone={isPhone}
            draft={draft}
            guard={guard}
            onOpenDay={(d) => guard(() => openDay(d))}
            onModeChange={onRosterModeChange}
          />
        )}
        {!inRoster && (
          <>
            {weekMode && workers.length > 0 && (
              <WorkerPicker workers={workers} value={weekWorker} onChange={params.setWorker} />
            )}
            {isPhone && columns.length > 0 && (
              <label className="text-default flex items-center gap-2 text-sm">
                <span>{t("flowko_desk_worker")}</span>
                <select
                  className="border-default bg-default text-emphasis h-9 flex-1 rounded-md border px-2 text-sm"
                  value={phoneMemberId ?? ""}
                  onChange={(e) => guard(() => params.setWorker(Number(e.target.value)))}>
                  {columns.map((c) => (
                    <option key={c.memberId} value={c.memberId}>
                      {c.locked
                        ? t("flowko_desk_locked_column", { name: c.displayName, ...RAW })
                        : c.displayName}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {moving && (
              // Flowko U28c (M3): a clearer banner right on top of the grid, naming the worker whose column to tap.
              <div
                data-testid="desk-move-banner"
                role="status"
                className="bg-semantic-info-subtle text-emphasis border-semantic-info flex items-center justify-between gap-3 rounded-md border px-4 py-3 text-base font-semibold">
                <span>
                  {movingWorkerName
                    ? t("flowko_desk_move_banner_column", { name: movingWorkerName, ...RAW })
                    : t("flowko_desk_move_banner", { name: moving.customer.name, ...RAW })}
                </span>
                <Button color="secondary" onClick={moveMode.stop}>
                  {t("cancel")}
                </Button>
              </div>
            )}
            {view && weekMode && (
              <WeekGrid
                view={view}
                receivedAt={day.receivedAt}
                onBook={onBook}
                canBook={canBook}
                onOpenDetails={onOpenDetails}
                onOpenDay={openDay}
                movingMemberId={moving?.memberId ?? null}
              />
            )}
            {paper && (
              <PaperEntry
                view={view}
                receivedAt={day.receivedAt}
                today={today}
                workers={paperWorkers}
                queue={paperQueue}
                onWorkerChange={onWorkerChange}
                onDone={togglePaper}
              />
            )}
            {shownDay && !weekMode && !paper && (
              <DayGrid
                view={shownDay}
                date={date}
                receivedAt={day.receivedAt}
                onlyMemberId={phoneMemberId}
                onBook={onBook}
                canBook={canBook}
                onOpenDetails={onOpenDetails}
                movingMemberId={moving?.memberId ?? null}
                found={found}
              />
            )}
            {!shownDay && day.error && (
              <div className="flex flex-col items-center gap-3 py-12">
                <p className="text-default text-sm">{t("flowko_desk_load_error")}</p>
                <Button color="secondary" onClick={() => void day.refetch()}>
                  {t("try_again")}
                </Button>
              </div>
            )}
            {!shownDay && !day.error && weekMode && members.data && weekWorker === null && (
              <p className="text-subtle py-12 text-center text-sm">{t("flowko_desk_no_columns")}</p>
            )}
            {!shownDay && !day.error && !(weekMode && members.data && weekWorker === null) && (
              <p className="text-subtle py-12 text-center text-sm">{t("loading")}</p>
            )}
          </>
        )}
      </div>
      {unsavedDialog}
      {/* By the view in the address, not by width: paper is narrow, and „Teden“ must not print as „Dan“. */}
      {view && params.state.view === "day" && <DayPrint view={view} receivedAt={day.receivedAt} />}
      {view && bookTarget && (
        <BookingSheet
          key={`${bookTarget.memberId}-${bookTarget.start}`}
          target={{ kind: "create", memberId: bookTarget.memberId, start: bookTarget.start }}
          onClose={() => setBookTarget(null)}
        />
      )}
      {view && reenterFrom && (
        <BookingSheet
          key={`reenter-${reenterFrom.bookingId}`}
          target={{ kind: "reenter", booking: reenterFrom }}
          onClose={() => setReenterFrom(null)}
        />
      )}
      {/* Flowko U33 */}
      {view && nextFrom && (
        <BookingSheet
          key={`next-${nextFrom.bookingId}`}
          target={{ kind: "next", booking: nextFrom }}
          onClose={() => setNextFrom(null)}
        />
      )}
      {detailsBooking && (
        <BookingDetailsSheet
          key={detailsBooking.bookingId}
          booking={detailsBooking}
          onClose={closeDetails}
          returnFocusTo={found?.ref} // Flowko U35: any other appointment ends `found`
        />
      )}
      {view && (
        <ConfirmProblemsDialog
          open={moveMode.confirm !== null}
          problems={moveMode.confirm?.problems ?? []}
          googleUnavailable={moveMode.confirm?.googleUnavailable ?? false}
          stepNames={moveMode.confirm?.booking.steps?.map((s) => s.serviceName) ?? []}
          fallbackName={moveMode.confirm?.booking.serviceNames.join(", ")}
          timeZone={view.timeZone}
          onConfirm={() => void moveMode.confirmOverride()}
          onClose={moveMode.dismissConfirm}
        />
      )}
    </DeskContext.Provider>
  );
}
