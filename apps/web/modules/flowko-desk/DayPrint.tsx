// Flowko U32a: the printed day: one list per worker, under each other, A4 portrait, black on white. Always mounted
// with „Dan“ and hidden on screen, so „Natisni dan“ and the browser's own print command give the same paper. It sits
// directly under <body> (a portal): in print everything else on the page is hidden, open sheets and menus included.
// A list that fits on one page is never split, and every list names the date, so loose pages stay clear.
// The sheet has its own plain CSS, so the app's dark theme and grid never reach the paper. No e-mail addresses.
// Flowko U41: nor is „Spletno“ on it: who booked a visit changes nothing for the person who works from the list.
import dayjs from "@calcom/dayjs";
import type { DeskView } from "@calcom/features/flowkoBusiness/desk";
import { formatHm } from "@calcom/lib/flowkoBusiness/desk";
import { holidayLabel } from "@calcom/lib/flowkoBusiness/holidays";
import { type PrintRow, type PrintWorker, printDayModel } from "@calcom/lib/flowkoBusiness/printDay";
import { useLocale } from "@calcom/lib/hooks/useLocale";
import { RAW } from "@calcom/web/lib/flowko/i18nRaw";
import { useMemo } from "react";
import { createPortal } from "react-dom";
import { formatDateLabel } from "./DateBar";
import { deskNowMs } from "./NowLine";

/** Rows for appointments written in by hand. */
const EMPTY_ROWS = ["empty-1", "empty-2", "empty-3"];

const PRINT_CSS = `
.flowko-day-print { display: none; }
@media print {
  @page { size: A4 portrait; margin: 12mm; }
  html, body { background: #fff !important; color-scheme: light !important; height: auto !important; overflow: visible !important; }
  body > *:not(.flowko-day-print) { display: none !important; }
  .flowko-day-print { display: block; color: #000; font-family: var(--font-sans), system-ui, sans-serif; font-size: 10pt; line-height: 1.3; }
  .flowko-day-print header { display: flex; justify-content: space-between; align-items: baseline; gap: 8mm; border-bottom: 1.5pt solid #000; padding-bottom: 2mm; margin-bottom: 4mm; break-after: avoid; }
  .flowko-day-print h1 { font-size: 15pt; font-weight: 700; white-space: nowrap; }
  .flowko-day-print header p { font-size: 9pt; text-align: right; text-wrap: balance; }
  .flowko-day-print .holiday { font-weight: 700; margin-bottom: 3mm; }
  .flowko-day-print table { width: calc(100% - 1pt); border-collapse: collapse; table-layout: fixed; margin-bottom: 6mm; break-inside: avoid; }
  .flowko-day-print thead { display: table-header-group; }
  .flowko-day-print tr { break-inside: avoid; }
  .flowko-day-print th, .flowko-day-print td { border: 0.5pt solid #555; padding: 1.2mm 2mm; text-align: left; vertical-align: top; overflow-wrap: break-word; }
  .flowko-day-print th { font-size: 9pt; font-weight: 600; }
  .flowko-day-print .worker th { border: 0; padding: 0 0 1mm; font-size: 10pt; font-weight: 400; }
  .flowko-day-print .worker b { font-size: 12.5pt; margin-right: 3mm; }
  .flowko-day-print .worker .date { float: right; font-size: 9pt; padding-top: 1mm; }
  .flowko-day-print .time { white-space: nowrap; font-variant-numeric: tabular-nums; }
  .flowko-day-print .empty td { height: 8.5mm; }
  .flowko-day-print .away { break-inside: avoid; margin-bottom: 3mm; }
  .flowko-day-print .away b { font-size: 12.5pt; margin-right: 3mm; }
  .flowko-day-print .privacy { font-size: 9pt; break-inside: avoid; }
}
`;

function RowCells(props: { row: PrintRow }) {
  const { t } = useLocale();
  const { row } = props;
  if (row.kind !== "booking") {
    return (
      <>
        <td className="time">{row.time ?? t("flowko_desk_print_all_day")}</td>
        <td colSpan={4}>{t(row.kind === "busy" ? "flowko_desk_busy" : "flowko_desk_time_off")}</td>
      </>
    );
  }
  return (
    <>
      <td className="time">
        <b>{row.time}</b>
      </td>
      <td>
        <b>{row.customer}</b>
        {row.noShow && <div>{t("flowko_desk_no_show_mark")}</div>}
      </td>
      <td>{row.noContact ? t("flowko_desk_no_contact") : row.phone}</td>
      <td>
        {row.services}
        {row.waiting.map((gap) => (
          <div key={gap.from}>
            {t("flowko_desk_print_waiting")}{" "}
            <span className="time">
              {gap.from}–{gap.to}
            </span>
          </div>
        ))}
      </td>
      <td />
    </>
  );
}

function WorkerList(props: { worker: PrintWorker; date: string }) {
  const { t } = useLocale();
  const { worker, date } = props;
  const name = worker.locked ? t("flowko_desk_locked_column", { name: worker.name, ...RAW }) : worker.name;
  const shift =
    worker.shifts.length > 0
      ? t("flowko_desk_print_shift", { list: worker.shifts.join(", "), ...RAW })
      : t(worker.absent ? "flowko_desk_time_off" : "flowko_desk_print_no_shift");
  const notes = [
    shift,
    worker.googleUnavailable ? t("flowko_desk_google_unavailable") : null,
    !worker.away && worker.rows.length === 0 ? t("flowko_desk_print_none") : null,
  ]
    .filter(Boolean)
    .join(" · ");

  if (worker.away) {
    return (
      <p className="away" data-testid="desk-print-worker">
        <b>{name}</b>
        {notes}
      </p>
    );
  }
  return (
    <table data-testid="desk-print-worker">
      <colgroup>
        <col style={{ width: "17%" }} />
        <col style={{ width: "22%" }} />
        <col style={{ width: "17%" }} />
        <col style={{ width: "24%" }} />
        <col style={{ width: "20%" }} />
      </colgroup>
      {/* The name and the date are part of the header, so they repeat with it on a new page. */}
      <thead>
        <tr className="worker">
          <th colSpan={5}>
            <span className="date">{date}</span>
            <b>{name}</b>
            {notes}
          </th>
        </tr>
        <tr>
          <th>{t("time")}</th>
          <th>{t("flowko_desk_customer")}</th>
          <th>{t("flowko_desk_customer_phone")}</th>
          <th>{t("flowko_desk_services")}</th>
          <th>{t("flowko_desk_print_col_notes")}</th>
        </tr>
      </thead>
      <tbody>
        {worker.rows.map((row) => (
          <tr key={row.key} data-testid="desk-print-row">
            <RowCells row={row} />
          </tr>
        ))}
        {EMPTY_ROWS.map((key) => (
          <tr key={key} className="empty">
            <td />
            <td />
            <td />
            <td />
            <td />
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function DayPrint(props: {
  view: DeskView;
  /** When the answer arrived on this device (react-query dataUpdatedAt). */
  receivedAt: number;
}) {
  const { t, i18n } = useLocale();
  const { view } = props;
  const workers = useMemo(() => printDayModel(view), [view]);
  const day = view.days[0];
  if (!day) return null;
  // `view.now` is rounded down to the booking grid; the device clock names the minute within that slot (R18).
  const readAt = deskNowMs(
    new Date(view.now).getTime(),
    props.receivedAt,
    view.slotStepMinutes,
    props.receivedAt
  );
  const date = formatDateLabel(day.date, i18n.language ?? "sl");

  return createPortal(
    <div className="flowko-day-print" data-testid="desk-print">
      <style>{PRINT_CSS}</style>
      <header>
        <h1>{date}</h1>
        <p>
          {t("flowko_desk_print_stamp", {
            // The day the answer was read, not the printed day: tomorrow's list is often printed the evening before.
            date: dayjs(readAt).tz(view.timeZone).format("D. M. YYYY"),
            time: formatHm(readAt, view.timeZone),
            ...RAW,
          })}
        </p>
      </header>
      {day.holiday && (
        <p className="holiday">
          {t(day.holiday.open ? "flowko_desk_holiday_open" : "flowko_desk_holiday_closed", {
            name: holidayLabel(day.holiday.name),
            ...RAW,
          })}
        </p>
      )}
      {workers.map((worker) => (
        <WorkerList key={worker.memberId} worker={worker} date={date} />
      ))}
      <p className="privacy">{t("flowko_desk_print_privacy")}</p>
    </div>,
    document.body
  );
}
