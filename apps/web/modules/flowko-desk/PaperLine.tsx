// Flowko U32c: one line of „Prepis iz zvezka“: time, services, customer, state. What was understood (the phone or
// e-mail split off the name, „Brez kontakta“) shows below the customer before it is saved. Enter reads the whole line:
// the first cell with a mistake gets the focus and its text, and nothing is sent. A line that is being saved or is
// saved is plain text; one with a warning or an error can still be edited, except after a lost answer: it may be saved.
import type { KeyboardEvent } from "react";
import { useEffect, useId, useRef, useState } from "react";

import type { DeskService } from "@calcom/features/flowkoBusiness/desk";
import {
  matchServices,
  onlyService,
  parseCustomerText,
  parseTimeText,
} from "@calcom/lib/flowkoBusiness/paperEntry";
import { printPhone } from "@calcom/lib/flowkoBusiness/printPhone";
import { wallClockToMs } from "@calcom/lib/flowkoSalon";
import { useDebounce } from "@calcom/lib/hooks/useDebounce";
import { useLocale } from "@calcom/lib/hooks/useLocale";
import { trpc } from "@calcom/trpc/react";
import classNames from "@calcom/ui/classNames";
import { Button } from "@calcom/ui/components/button";
import { Icon } from "@calcom/ui/components/icon";
import { RAW } from "@calcom/web/lib/flowko/i18nRaw";

import { MAX_SERVICES } from "./BookingSheet";
import { problemLines, stepNamesOf } from "./ConfirmProblemsDialog";
import { LOOKUP_DEBOUNCE_MS } from "./CustomerField";
import { PAPER_INPUT_CLASS, PaperCombobox } from "./PaperCombobox";
import type { PaperCells, PaperLineData, PaperPayload } from "./usePaperQueue";

type Cell = "time" | "service" | "customer";
type CellError = { cell: Cell; message: string };

const CUSTOMER_MESSAGE = {
  no_name: "flowko_desk_required_name",
  bad_phone: "flowko_desk_paper_bad_phone",
  bad_customer: "flowko_desk_error_bad_customer",
} as const;
/** Errors that can be gone on the next try without a change of the line. */
const RETRY_CODES: ReadonlyArray<PaperLineData["code"]> = [
  "unknown",
  "TOO_MANY_REQUESTS",
  "UNAUTHORIZED",
  "needs_actor",
  "forbidden",
];
/** Codes whose usual text does not fit a line. */
const PAPER_MESSAGE: Partial<Record<NonNullable<PaperLineData["code"]>, string>> = {
  duplicate_time: "flowko_desk_paper_duplicate",
  UNAUTHORIZED: "flowko_desk_paper_signed_out",
};
/** The name, a phone and an e-mail together; the server's own caps are checked when the line is read. */
const MAX_CUSTOMER_TEXT = 380;

const customerKey = (c: { name: string; phone: string | null; email: string | null }) =>
  [c.name, c.phone, c.email].filter(Boolean).join(" ");

/** The line as one save, or the first cell that cannot be read. */
function readLine(
  line: PaperCells,
  at: { date: string; timeZone: string; memberId: number; minutes: number }
): { payload: PaperPayload } | { error: CellError } {
  const time = parseTimeText(line.time);
  if (!time) return { error: { cell: "time", message: "flowko_desk_paper_bad_time" } };
  if (line.serviceIds.length === 0 || line.serviceText.trim() !== "") {
    const full = line.serviceIds.length >= MAX_SERVICES;
    const message = full ? "flowko_desk_services_hint" : "flowko_desk_paper_bad_service";
    return { error: { cell: "service", message } };
  }
  const customer = parseCustomerText(line.customer);
  if (!customer.ok) return { error: { cell: "customer", message: CUSTOMER_MESSAGE[customer.problem] } };
  const { name, phone, email } = customer;
  const start = wallClockToMs(at.date, time, at.timeZone);
  return {
    payload: {
      workerMemberId: at.memberId,
      serviceIds: line.serviceIds,
      start: new Date(start).toISOString(),
      end: new Date(start + at.minutes * 60_000).toISOString(),
      customer: phone || email ? { name, phone, email } : { name, noContact: true },
      copied: true,
    },
  };
}

/** The customer as understood: „Ana Novak 041 123 456“ or „Ana Brez kontakta“. */
function CustomerRead(props: { text: string; withName: boolean }) {
  const { t } = useLocale();
  const customer = parseCustomerText(props.text);
  if (!customer.ok) return null;
  const { name, phone, email } = customer;
  const tags =
    phone || email ? [phone && printPhone(phone), email].filter(Boolean) : [t("flowko_desk_no_contact")];
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      {(props.withName || phone || email) && <span className="break-words">{name}</span>}
      {tags.map((tag) => (
        <span key={tag} className="bg-emphasis text-emphasis break-all rounded px-1.5 py-0.5 text-xs">
          {tag}
        </span>
      ))}
    </span>
  );
}

export function PaperLine(props: {
  number: number;
  line: PaperLineData;
  /** The line to type in: it cannot be removed. */
  last: boolean;
  /** A new number above 0 puts the focus into the first empty cell. */
  focusKey: number;
  memberId: number;
  date: string;
  timeZone: string;
  services: DeskService[];
  onEdit: (cells: Partial<PaperCells>) => void;
  onSubmit: (payload: PaperPayload) => void;
  onConfirm: () => void;
  onRetry: () => void;
  onRemove: () => void;
}) {
  const { t } = useLocale();
  const { line, memberId, timeZone, services, focusKey } = props;
  const id = useId();
  const timeRef = useRef<HTMLInputElement>(null);
  const serviceRef = useRef<HTMLInputElement>(null);
  const customerRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<CellError | null>(null);
  const [inCustomer, setInCustomer] = useState(false);

  useEffect(() => {
    if (focusKey === 0) return;
    const { time, serviceIds, serviceText, customer } = line;
    const empty =
      time.trim() === ""
        ? timeRef
        : serviceIds.length === 0 && serviceText.trim() === ""
          ? serviceRef
          : customer.trim() === ""
            ? customerRef
            : timeRef;
    empty.current?.focus();
    // Only a new number moves the focus, never a typed letter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusKey]);

  // Earlier customers: asked by the typed name (or a number alone) while the cell has the focus; a name with its
  // contact needs no offer.
  const customer = parseCustomerText(line.customer);
  const wanted =
    customer.ok && (customer.phone || customer.email) ? "" : customer.name || line.customer.trim();
  const query = useDebounce(wanted, LOOKUP_DEBOUNCE_MS).slice(0, 80);
  const enabled = inCustomer && query.length >= 2 && wanted !== "";
  const lookup = trpc.viewer.flowko.bookings.customers.useQuery({ query }, { enabled, staleTime: 30_000 });
  const customers = enabled ? (lookup.data ?? []) : [];

  const chosen = line.serviceIds
    .map((serviceId) => services.find((s) => s.id === serviceId))
    .filter((s): s is DeskService => s !== undefined);
  const offered =
    line.serviceIds.length >= MAX_SERVICES
      ? []
      : matchServices(line.serviceText, services, memberId).filter((s) => !line.serviceIds.includes(s.id));

  const label = (column: string) => t("flowko_desk_paper_cell", { column, number: props.number, ...RAW });
  const edit = (cells: Partial<PaperCells>) => {
    setError(null);
    props.onEdit(cells);
  };
  /** Left by a tap, the text becomes the service it can only mean; a mistake shown in another cell stays. */
  const leaveServices = () => {
    const only = onlyService(line.serviceText, offered);
    if (!only) return;
    setError((shown) => (shown?.cell === "service" ? null : shown));
    props.onEdit({ serviceIds: [...line.serviceIds, only.id], serviceText: "" });
  };
  const enter = () => {
    const minutes = chosen.reduce((sum, s) => sum + s.totalMinutes, 0);
    const read = readLine(line, { date: props.date, timeZone, memberId, minutes });
    if ("payload" in read) {
      setError(null);
      props.onSubmit(read.payload);
      return;
    }
    setError(read.error);
    const refs = { time: timeRef, service: serviceRef, customer: customerRef };
    refs[read.error.cell].current?.focus();
  };
  const describedBy = (cell: Cell) => (error?.cell === cell ? `${id}-${cell} ${id}-error` : `${id}-${cell}`);
  const cellError = (cell: Cell) =>
    error?.cell === cell ? (
      <p id={`${id}-error`} role="alert" className="text-error px-2 pb-2 text-xs">
        {t(error.message)}
      </p>
    ) : null;
  const serviceKeys = (event: KeyboardEvent<HTMLInputElement>, pickActive: () => void) => {
    if (event.key === "+") {
      event.preventDefault();
      pickActive();
    } else if (event.key === "Backspace" && line.serviceText === "" && line.serviceIds.length > 0) {
      event.preventDefault();
      edit({ serviceIds: line.serviceIds.slice(0, -1) });
    }
  };

  const sent = line.state === "saving" || line.state === "saved";
  const plain = sent || line.code === "unknown";
  const lines =
    line.state === "warning"
      ? problemLines(line.problems ?? [], line.googleUnavailable ?? false, stepNamesOf(chosen), timeZone, t)
      : [];
  const unclear = line.message === "flowko_desk_paper_unclear";
  const reason = (line.code && PAPER_MESSAGE[line.code]) ?? line.message;
  const cellClass = "border-subtle border align-top";

  return (
    <tr
      data-testid={`paper-line-${props.number}`}
      data-state={line.state}
      className={classNames(
        "text-emphasis text-sm",
        (line.state === "warning" || line.state === "error") && "bg-semantic-attention-subtle"
      )}>
      {plain ? (
        <>
          <td className={classNames(cellClass, "px-2 py-2.5 tabular-nums")}>
            {parseTimeText(line.time) ?? line.time}
          </td>
          <td className={classNames(cellClass, "break-words px-2 py-2.5")}>
            {chosen.map((s) => s.name).join(", ")}
          </td>
          <td className={classNames(cellClass, "px-2 py-2.5")}>
            <CustomerRead text={line.customer} withName />
          </td>
        </>
      ) : (
        <>
          <td className={cellClass}>
            <input
              ref={timeRef}
              type="text"
              aria-label={label(t("time"))}
              aria-invalid={error?.cell === "time" || undefined}
              aria-describedby={error?.cell === "time" ? `${id}-error` : undefined}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              maxLength={5}
              value={line.time}
              className={classNames(PAPER_INPUT_CLASS, "tabular-nums")}
              onChange={(e) => edit({ time: e.target.value })}
              onBlur={() => {
                const read = parseTimeText(line.time);
                // Only a draft: rewriting a marked line would drop its warning. The shown mistake stays too.
                if (line.state === "draft" && read && read !== line.time) props.onEdit({ time: read });
              }}
              onKeyDown={(e) => {
                if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
                e.preventDefault();
                enter();
              }}
            />
            {cellError("time")}
          </td>
          <td className={cellClass}>
            {chosen.length > 0 && (
              <ul id={`${id}-service`} className="flex flex-wrap gap-1 px-2 pt-2">
                {chosen.map((s) => (
                  <li
                    key={s.id}
                    className="bg-emphasis text-emphasis flex max-w-full items-center gap-1 rounded px-1.5 py-0.5 text-xs">
                    <span className="break-words">{s.name}</span>
                    {/* Backspace does the same from the keyboard, so Tab goes straight on to the customer. */}
                    <button
                      type="button"
                      tabIndex={-1}
                      aria-label={label(`${t("remove")}: ${s.name}`)}
                      onClick={() => {
                        edit({ serviceIds: line.serviceIds.filter((serviceId) => serviceId !== s.id) });
                        serviceRef.current?.focus();
                      }}>
                      <Icon name="x" className="h-3 w-3" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <PaperCombobox
              label={label(t("flowko_desk_services"))}
              value={line.serviceText}
              options={offered.map((s) => ({ key: String(s.id), label: s.name }))}
              firstIsActive
              capitals="off"
              invalid={error?.cell === "service"}
              describedBy={describedBy("service")}
              inputRef={serviceRef}
              maxLength={80}
              onChange={(serviceText) => edit({ serviceText })}
              onPick={(key) => edit({ serviceIds: [...line.serviceIds, Number(key)], serviceText: "" })}
              onEnter={enter}
              onFocusChange={(focused) => !focused && leaveServices()}
              onKey={serviceKeys}>
              {cellError("service")}
            </PaperCombobox>
          </td>
          <td className={cellClass}>
            <PaperCombobox
              label={label(t("flowko_desk_customer"))}
              value={line.customer}
              options={customers.map((c) => ({
                key: customerKey(c),
                label: c.name,
                hint:
                  [c.phone && printPhone(c.phone), c.email].filter(Boolean).join(" · ") ||
                  t("flowko_desk_no_contact"),
              }))}
              loading={lookup.isFetching}
              capitals="words"
              placeholder={t("flowko_desk_paper_customer_placeholder")}
              invalid={error?.cell === "customer"}
              describedBy={describedBy("customer")}
              inputRef={customerRef}
              maxLength={MAX_CUSTOMER_TEXT}
              onChange={(text) => edit({ customer: text })}
              onPick={(key) => edit({ customer: key })}
              onEnter={enter}
              onFocusChange={setInCustomer}>
              <div id={`${id}-customer`} className="px-2 pb-2 text-xs empty:hidden">
                {customer.ok && <CustomerRead text={line.customer} withName={false} />}
              </div>
              {cellError("customer")}
            </PaperCombobox>
          </td>
        </>
      )}
      <td className={classNames(cellClass, "px-2 py-2.5")}>
        {/* Read out as one: which appointment, then what became of it. Not the line's number: a removed line changes
            the others' numbers, and each would be read out again. */}
        <div aria-live="polite" aria-atomic="true" className="break-words">
          {line.state !== "draft" && (
            <span className="sr-only">{`${parseTimeText(line.time) ?? line.time} ${customer.name}: `}</span>
          )}
          {line.state === "saving" && <span className="text-subtle">{t("flowko_desk_paper_saving")}</span>}
          {line.state === "saved" && (
            <span className="text-semantic-success font-medium">{t("flowko_desk_paper_saved")}</span>
          )}
          {lines.map((text) => (
            <p key={text}>{text}</p>
          ))}
          {line.state === "error" && (
            <p>
              {!unclear && t("flowko_desk_paper_failed")}
              {reason ? `${unclear ? "" : ". "}${t(reason)}` : ""}
            </p>
          )}
        </div>
        {!sent && !props.last && (
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            {line.state === "warning" && (
              <Button
                color="secondary"
                size="sm"
                aria-label={label(t("flowko_desk_confirm_save"))}
                onClick={props.onConfirm}>
                {t("flowko_desk_confirm_save")}
              </Button>
            )}
            {line.state === "error" && RETRY_CODES.includes(line.code) && (
              <Button color="secondary" size="sm" aria-label={label(t("try_again"))} onClick={props.onRetry}>
                {t("try_again")}
              </Button>
            )}
            <Button
              color="minimal"
              size="sm"
              variant="icon"
              StartIcon="trash-2"
              aria-label={label(t("flowko_desk_paper_remove"))}
              onClick={props.onRemove}
            />
          </div>
        )}
      </td>
    </tr>
  );
}
