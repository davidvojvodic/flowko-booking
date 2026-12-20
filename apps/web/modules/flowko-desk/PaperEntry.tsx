// Flowko U32c: „Prepis iz zvezka“ (design A, David 20 Dec 2026): a table to type one page of the paper notebook into,
// with the chosen worker's day beside it, read only. Time, services, customer, Enter; nobody is mailed (`copied`).
// The lines and their saving (usePaperQueue) live in the desk, so they outlive this screen when the window gets narrow.
// The page (date and worker) is the queue's; another one starts a new table (keyed). A past date has no lines; a worker
// without a shift that day gets one note above the table instead of a surprise on every line.
import { useEffect, useRef, useState } from "react";

import type { DeskColumn, DeskService, DeskView } from "@calcom/features/flowkoBusiness/desk";
import { freeEdgesFor } from "@calcom/lib/flowkoBusiness/desk";
import { useLocale } from "@calcom/lib/hooks/useLocale";
import { trpc } from "@calcom/trpc/react";
import { Button } from "@calcom/ui/components/button";
import { RAW } from "@calcom/web/lib/flowko/i18nRaw";

import { DayGrid } from "./DayGrid";
import { PaperLine } from "./PaperLine";
import { WorkerPicker } from "./WorkerPicker";
import type { PaperQueue } from "./usePaperQueue";

/** A second click within this time is the same click: the lines have moved under the pointer meanwhile. */
const DOUBLE_CLICK_MS = 500;

function PaperTable(props: {
  date: string;
  timeZone: string;
  memberId: number;
  services: DeskService[];
  queue: PaperQueue;
  focusFirst: boolean;
}) {
  const { t } = useLocale();
  const { queue } = props;
  // Enter goes on in the last line, a line's button in the cell that had the focus last (gone with its line: also in the
  // last line). An answer from the server never moves the focus.
  const [focusKey, setFocusKey] = useState(props.focusFirst ? 1 : 0);
  const goOn = () => setFocusKey((key) => key + 1);
  const lastCell = useRef<HTMLInputElement | null>(null);
  const [backKey, setBackKey] = useState(0);
  useEffect(() => {
    if (backKey === 0) return;
    if (lastCell.current?.isConnected) lastCell.current.focus();
    else goOn();
  }, [backKey]);
  const clickedAt = useRef(0);
  const onButton = (act: () => unknown) => {
    if (Date.now() - clickedAt.current < DOUBLE_CLICK_MS) return;
    clickedAt.current = Date.now();
    act();
    setBackKey((key) => key + 1);
  };
  const head = "text-subtle px-2 pb-1 text-left text-xs font-semibold";

  return (
    <div>
      <table
        aria-labelledby="flowko-desk-paper-title"
        className="w-full table-fixed border-collapse"
        onFocus={(e) => {
          if (e.target instanceof HTMLInputElement) lastCell.current = e.target;
        }}>
        <thead>
          <tr>
            <th scope="col" className={`${head} w-16`}>
              {t("time")}
            </th>
            <th scope="col" className={head}>
              {t("flowko_desk_services")}
            </th>
            <th scope="col" className={head}>
              {t("flowko_desk_customer")}
            </th>
            <th scope="col" className={`${head} w-[26%]`}>
              <span className="sr-only">{t("status")}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {queue.lines.map((line, i) => {
            const last = i === queue.lines.length - 1;
            return (
              <PaperLine
                key={line.id}
                number={i + 1}
                line={line}
                last={last}
                focusKey={last ? focusKey : 0}
                memberId={props.memberId}
                date={props.date}
                timeZone={props.timeZone}
                services={props.services}
                onEdit={(cells) => queue.edit(line.id, cells)}
                onSubmit={(payload) => {
                  if (queue.submit(line.id, payload)) goOn();
                }}
                onConfirm={() => onButton(() => queue.confirm(line.id))}
                onRetry={() => onButton(() => queue.retry(line.id))}
                onRemove={() => onButton(() => queue.remove(line.id))}
              />
            );
          })}
        </tbody>
      </table>
      <p className="text-subtle mt-2 text-xs">{t("flowko_desk_paper_hint")}</p>
    </div>
  );
}

export function PaperEntry(props: {
  /** Undefined while another date loads (the desk shows its own loading and error texts). */
  view: DeskView | undefined;
  receivedAt: number;
  today: string;
  /** The columns this user may book in. */
  workers: DeskColumn[];
  queue: PaperQueue;
  onWorkerChange: (memberId: number) => void;
  onDone: () => void;
}) {
  const { t } = useLocale();
  const { view, queue } = props;
  const servicesQuery = trpc.viewer.flowko.business.services.useQuery(undefined, { staleTime: 60_000 });
  const services = servicesQuery.data;
  // Opening the screen puts the focus into the first cell; a later date or worker change leaves it where it is.
  const opening = useRef(true);
  useEffect(() => {
    opening.current = false;
  }, []);

  const column = queue.page?.column;
  const date = queue.page?.date ?? props.today;
  const past = date < props.today;
  const noShift =
    column !== undefined &&
    freeEdgesFor({ shifts: column.shifts, timeOff: column.timeOff, busy: [] }).length === 0;

  return (
    <section aria-labelledby="flowko-desk-paper-title" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <h2 id="flowko-desk-paper-title" className="text-emphasis text-base font-semibold">
          {t("flowko_desk_paper_button")}
        </h2>
        {props.workers.length > 0 && (
          <WorkerPicker
            workers={props.workers}
            value={column?.memberId ?? null}
            onChange={props.onWorkerChange}
          />
        )}
        {column && !past && (
          <span data-testid="paper-progress" className="text-subtle text-sm tabular-nums">
            {t("flowko_desk_paper_progress", { saved: queue.saved, open: queue.open })}
          </span>
        )}
        <Button color="secondary" className="ml-auto" onClick={props.onDone}>
          {t("flowko_desk_paper_done")}
        </Button>
      </div>
      {view && column && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_16rem] xl:grid-cols-[minmax(0,1fr)_20rem]">
          <div className="flex min-w-0 flex-col gap-3">
            {past ? (
              <p className="text-default text-sm">{t("flowko_desk_error_in_past")}</p>
            ) : (
              <>
                <p className="text-subtle text-sm">{t("flowko_desk_paper_intro")}</p>
                {noShift && (
                  <p className="bg-semantic-attention-subtle text-attention rounded-md px-3 py-2 text-sm font-medium">
                    {t("flowko_desk_paper_no_shift", { name: column.displayName, ...RAW })}
                  </p>
                )}
                {services && !services.some((s) => s.workerMemberIds.includes(column.memberId)) && (
                  <p className="text-subtle text-sm">{t("flowko_desk_services_none")}</p>
                )}
                {!services && servicesQuery.error && (
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-error text-sm">{t("flowko_settings_services_load_error")}</p>
                    <Button color="secondary" onClick={() => void servicesQuery.refetch()}>
                      {t("try_again")}
                    </Button>
                  </div>
                )}
                <PaperTable
                  key={`${date}-${column.memberId}`}
                  date={date}
                  timeZone={view.timeZone}
                  memberId={column.memberId}
                  services={services ?? []}
                  queue={queue}
                  focusFirst={opening.current}
                />
              </>
            )}
          </div>
          {/* Stays beside a long table, under the page's own sticky heading. */}
          <div data-testid="paper-day" className="min-w-0 lg:sticky lg:top-20 lg:self-start">
            <DayGrid
              view={view}
              date={date}
              receivedAt={props.receivedAt}
              onlyMemberId={column.memberId}
              onBook={() => undefined}
              canBook={() => false}
            />
          </div>
        </div>
      )}
    </section>
  );
}
