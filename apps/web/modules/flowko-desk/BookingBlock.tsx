// Flowko U28: one business booking in a worker's column (R14). Drawn from its step copy: busy steps solid and
// tappable (open the details), processing steps hatched, see-through and pass taps through to the column, so a
// processing gap of a colouring looks and acts free (R10). An untrusted copy (steps null) is one solid block
// (U24 E2). The wrapper itself takes no pointer events; its lane gives the left offset and width. In move mode
// (`passThrough`, R12) the busy steps let taps through too, so a spot under a booking (the moving one's own
// included: „15 min later“) reaches the column's tap handler.
// Flowko U29e (E6, R11): a cancelled booking is one faded block over its whole [start, end] (steps ignored), not
// dashed, its label first („Odpovedala stranka“ / „Odpovedano“, not struck through) and the booking's time, customer
// and services struck through; the aria-label starts with the label. A tap opens its details (the sheet shows who
// cancelled, when and why); in move mode it lets taps through like any block.
// Flowko U29f (F2, R9-R11): a live booking takes one of two tones (the column picks them, touch rule): "a" =
// the brand purple with white text, "b" = the pale lilac with dark text; both with a thin brand edge (on "b"
// it sets the block off the white band), a tentative booking's dashed 2 px edge replacing it. Every busy step
// of one booking takes its tone; processing steps and cancelled blocks are unchanged. The wrapper carries
// data-tone (live only).
// Flowko U35: the appointment chosen from „Poišči stranko“ is marked (`found`), each working part of it on its own:
// another customer may be booked in the waiting time between them.
// Flowko U41: a visit the customer booked on the page has a globe and „Spletno“ under its lines; where the part is too
// low for a fourth line, only the globe beside the time. The word is always in the name a screen reader reads. A
// cancelled one has no mark (its label says what counts now); the history in the details keeps it.
import type { RefObject } from "react"; // Flowko U35

import type { DeskBooking } from "@calcom/features/flowkoBusiness/desk";
import { type BookingTone, formatHm, stepSegments, toPx } from "@calcom/lib/flowkoBusiness/desk";
import type { Ms } from "@calcom/lib/flowkoSalon";
import { useLocale } from "@calcom/lib/hooks/useLocale";
import classNames from "@calcom/ui/classNames";
import { Icon } from "@calcom/ui/components/icon"; // Flowko U41

const HATCH =
  "repeating-linear-gradient(135deg, transparent, transparent 6px, rgba(100, 116, 139, 0.18) 6px, rgba(100, 116, 139, 0.18) 12px)";

export const ms = (iso: string): Ms => new Date(iso).getTime();

/** Flowko U29f (R9): fill and text of a live busy step per tone; a solid tint, not opacity (F2). */
const TONE_CLASS: Record<BookingTone, string> = {
  a: "bg-brand-default text-brand",
  b: "bg-brand-subtle text-emphasis",
};

/** Flowko U35: one choice from the search; `ref` = the first working part, for the scroll and the focus. */
export type FoundBooking = { bookingId: number; ref: RefObject<HTMLButtonElement> };

/**
 * Flowko U35: a dark line, and a light one inside it for the purple tone. All within the block, so the grid's edge and a
 * neighbour never cut it; `outline` stays free for the browser's focus ring. The margins count when it is scrolled into
 * view: the names of the workers above, the hours on the left and a phone's bottom bar lie over the grid.
 */
const FOUND_CLASS =
  "scroll-mb-20 scroll-ml-14 scroll-mt-28 border-[color:var(--cal-text-emphasis)] shadow-[inset_0_0_0_2px_var(--cal-text-emphasis),inset_0_0_0_4px_var(--cal-bg)]";

/** Flowko U41: a line of the block (text-xs, leading-tight), and what its padding and edge take. */
const LINE_PX = 15;
const FRAME_PX = 6;

/** Flowko U41: the globe takes the colour of the text and stays whole where the text beside it is cut. */
const Globe = () => <Icon name="globe" size={12} className="shrink-0" />;

/** The booking's step segments in epoch ms (busy only for lanes and free time). */
export function bookingSegments(b: DeskBooking) {
  return stepSegments({
    start: ms(b.start),
    end: ms(b.end),
    steps: b.steps ? b.steps.map((s) => ({ ...s, start: ms(s.start), end: ms(s.end) })) : null,
  });
}

/** Flowko U29e (E6): the i18n key of a cancelled booking's label; null for a live booking. */
export function cancelledLabelKey(b: DeskBooking): string | null {
  if (!b.cancelled) return null;
  if (b.cancelled.late) return "flowko_online_late"; // Flowko U41
  return b.cancelled.by === "customer"
    ? "flowko_desk_cancelled_by_customer"
    : "flowko_desk_cancelled_by_desk";
}

export function BookingBlock(props: {
  booking: DeskBooking;
  range: { from: Ms; to: Ms };
  pxPerMinute: number;
  timeZone: string;
  lane: number;
  lanes: number;
  zIndex: number;
  /** Flowko U32c: left out = the block takes no taps and no focus. */
  onOpenDetails?: (bookingId: number) => void;
  /** Flowko U28 (R12): move mode: busy steps take no pointer events and a tap goes on to the column. */
  passThrough?: boolean;
  /** Flowko U29f (R8, R11): the live booking's tone from its column; absent = "a"; never when cancelled. */
  tone?: BookingTone;
  /** Flowko U35 */
  found?: FoundBooking | null;
}) {
  const { t } = useLocale();
  const { booking: b, range, pxPerMinute, timeZone } = props;
  const top = Math.max(ms(b.start), range.from);
  const bottom = Math.min(ms(b.end), range.to);
  const px = (t: Ms) => toPx(t, range, pxPerMinute);
  const time = `${formatHm(ms(b.start), timeZone)}–${formatHm(ms(b.end), timeZone)}`;
  const services = b.serviceNames.join(", ");
  const online = b.online && !b.cancelled ? t("flowko_desk_online") : null; // Flowko U41
  const label = [time, b.customer.name, services, online].filter(Boolean).join(" · ");
  const tentative = b.status !== "ACCEPTED";
  const cancelledKey = cancelledLabelKey(b);
  const segments = bookingSegments(b)
    .map((s) => ({ ...s, start: Math.max(s.start, top), end: Math.min(s.end, bottom) }))
    .filter((s) => s.end > s.start);
  const firstBusy = segments.findIndex((s) => s.kind === "busy");
  const found = props.found?.bookingId === b.bookingId ? props.found : null; // Flowko U35
  // Flowko U41: is there a line left for the word?
  const first = segments[firstBusy];
  const lines = services ? 4 : 3;
  const onlineLine = first && px(first.end) - px(first.start) >= lines * LINE_PX + FRAME_PX;
  const wrapperStyle = {
    top: `${px(top)}px`,
    height: `${px(bottom) - px(top)}px`,
    left: `${(props.lane / props.lanes) * 100}%`,
    width: `${100 / props.lanes}%`,
    zIndex: props.zIndex,
    pointerEvents: "none" as const,
  };

  if (cancelledKey) {
    // Flowko U29e (E6, R11): one block, faded, struck through, labelled.
    const cancelledText = t(cancelledKey);
    return (
      <div
        data-testid={`desk-booking-${b.bookingId}`}
        data-cancelled={b.cancelled?.by}
        className="absolute px-0.5"
        style={wrapperStyle}>
        <div className="relative h-full">
          <button
            ref={found?.ref}
            type="button"
            data-kind="cancelled"
            aria-current={found ? "true" : undefined}
            disabled={!props.onOpenDetails} // Flowko U32c
            aria-label={`${cancelledText} · ${label}`}
            title={`${cancelledText} · ${label}`}
            onClick={(e) => {
              if (props.passThrough) return;
              e.stopPropagation();
              props.onOpenDetails?.(b.bookingId);
            }}
            className={classNames(
              "bg-muted text-default absolute inset-x-0 overflow-hidden rounded-md border px-1.5 py-0.5 text-left text-xs leading-tight opacity-60",
              found ? FOUND_CLASS : "border-subtle"
            )}
            style={{
              top: "0px",
              height: `${px(bottom) - px(top)}px`,
              pointerEvents: props.passThrough ? "none" : "auto",
            }}>
            <span data-testid="desk-cancelled-label" className="block break-words font-semibold">
              {cancelledText}
            </span>
            <span data-testid="desk-cancelled-text" className="block line-through">
              <span className="block tabular-nums">{time}</span>
              <span className="block truncate">{b.customer.name}</span>
              {services && <span className="block truncate">{services}</span>}
            </span>
          </button>
        </div>
      </div>
    );
  }

  const tone = props.tone ?? "a";
  return (
    <div
      data-testid={`desk-booking-${b.bookingId}`}
      data-tone={tone}
      className="absolute px-0.5"
      style={wrapperStyle}>
      <div className="relative h-full">
        {segments.map((s, i) =>
          s.kind === "processing" ? (
            <div
              key={`${s.kind}-${s.start}`}
              data-kind="processing"
              data-pattern="hatched"
              aria-hidden
              className="border-brand-default absolute inset-x-0 border-x-2 border-dashed"
              style={{
                top: `${px(s.start) - px(top)}px`,
                height: `${px(s.end) - px(s.start)}px`,
                backgroundImage: HATCH,
                pointerEvents: "none",
              }}
            />
          ) : (
            <button
              key={`${s.kind}-${s.start}`}
              ref={i === firstBusy ? found?.ref : undefined}
              type="button"
              data-kind="busy"
              aria-current={found ? "true" : undefined}
              disabled={!props.onOpenDetails} // Flowko U32c
              aria-label={label}
              title={label}
              onClick={(e) => {
                if (props.passThrough) return;
                e.stopPropagation();
                props.onOpenDetails?.(b.bookingId);
              }}
              className={classNames(
                "absolute inset-x-0 overflow-hidden rounded-md px-1.5 py-0.5 text-left text-xs leading-tight",
                found ? FOUND_CLASS : "border-brand-default shadow-sm",
                TONE_CLASS[tone],
                tentative ? "border-2 border-dashed opacity-80" : "border"
              )}
              style={{
                top: `${px(s.start) - px(top)}px`,
                height: `${px(s.end) - px(s.start)}px`,
                pointerEvents: props.passThrough ? "none" : "auto",
              }}>
              {i === firstBusy && (
                <>
                  {online && !onlineLine ? (
                    <span className="flex items-center gap-1 font-semibold tabular-nums">
                      <span className="min-w-0 overflow-hidden whitespace-nowrap">{time}</span>
                      <Globe />
                    </span>
                  ) : (
                    <span className="block font-semibold tabular-nums">{time}</span>
                  )}
                  <span className={classNames("block truncate", b.noShow && "line-through")}>
                    {b.customer.name}
                  </span>
                  {/* Flowko U29f (R9): 90 % keeps white on the brand at 5.24:1 (80 % was 4.49). */}
                  {services && <span className="block truncate opacity-90">{services}</span>}
                  {online && onlineLine && (
                    <span className="flex items-center gap-1 font-semibold">
                      <Globe />
                      <span className="min-w-0 truncate">{online}</span>
                    </span>
                  )}
                </>
              )}
            </button>
          )
        )}
      </div>
    </div>
  );
}
