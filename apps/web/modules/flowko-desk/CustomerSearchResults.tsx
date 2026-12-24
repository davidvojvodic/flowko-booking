// Flowko U35: what „Poišči stranko“ found: each customer with the contact and the upcoming visits, the nearest first,
// and the past ones on a tap.
"use client";

import type {
  CustomerEntry,
  CustomerVisit,
  CustomerVisits,
} from "@calcom/features/flowkoBusiness/customerVisits";
import { formatHm } from "@calcom/lib/flowkoBusiness/desk";
import { printPhone } from "@calcom/lib/flowkoBusiness/printDay";
import { addDays, todayIn } from "@calcom/lib/flowkoBusiness/roster";
import { useLocale } from "@calcom/lib/hooks/useLocale";
import { trpc } from "@calcom/trpc/react";
import classNames from "@calcom/ui/classNames";
import { Button } from "@calcom/ui/components/button";
import { Icon } from "@calcom/ui/components/icon";
import { SkeletonText } from "@calcom/ui/components/skeleton";
import { CustomerPastVisits } from "./CustomerPastVisits";
import { formatDateLabel } from "./DateBar";

/** `date` = the visit's day in the business. */
export type OnChoose = (visit: CustomerVisit, date: string) => void;
/** The business's clock when the answer was given: „danes“ is its day, not the device's. */
type Clock = { timeZone: string; now: string };

const LIST = "border-subtle divide-subtle divide-y rounded-lg border";

/** `typed` is what stands in the field now, `query` the text the server is asked for. */
export function CustomerSearchResults(props: { typed: string; query: string; onChoose: OnChoose }) {
  const { t } = useLocale();
  const { query } = props;
  const lookup = trpc.viewer.flowko.bookings.customerVisits.useQuery(
    { query },
    {
      // The earlier customers stay while the text changes; each opening reads again, visits change all day.
      placeholderData: (earlier) => earlier,
      staleTime: 0,
      // Never waits for the day's Google read in the same batch.
      trpc: { context: { skipBatch: true } },
    }
  );

  // Customers are never shown beside a failure: they may be another text's.
  if (lookup.error) {
    return (
      <div role="alert" className="flex flex-wrap items-center gap-3">
        <p className="text-error text-sm">{t("flowko_desk_search_error")}</p>
        <Button color="secondary" loading={lookup.isFetching} onClick={() => void lookup.refetch()}>
          {t("try_again")}
        </Button>
      </div>
    );
  }
  const found: CustomerVisits | undefined = lookup.data;
  const busy = props.typed !== query || lookup.isFetching;

  return (
    <div className="flex flex-col gap-2.5" aria-busy={busy}>
      <p role="status" className="sr-only">
        {!busy && found && foundText(found, t)}
      </p>
      {!found && <CustomerSearchSkeleton />}
      {found?.customers.length === 0 && (
        <div className={classNames("text-sm", busy && "opacity-60")}>
          <p className="text-emphasis">{t("flowko_desk_customer_none")}</p>
          <p className="text-subtle">{t("flowko_desk_search_none_hint")}</p>
        </div>
      )}
      {found?.hasMore && <p className="text-subtle text-xs">{t("flowko_desk_search_more")}</p>}
      {found && found.customers.length > 0 && (
        <ul
          aria-label={t("flowko_desk_search_results")}
          className={classNames(LIST, "transition-opacity", busy && "opacity-60")}>
          {found.customers.map((c) => (
            <Customer
              key={`${c.name}|${c.phone ?? ""}|${c.email ?? ""}`}
              customer={c}
              clock={found}
              onChoose={props.onChoose}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

function foundText({ customers, hasMore }: CustomerVisits, t: ReturnType<typeof useLocale>["t"]): string {
  if (hasMore) return t("flowko_desk_search_found_more");
  if (customers.length === 0) return t("flowko_desk_customer_none");
  // Not `count`: i18next would look for a plural form of the key.
  return t("flowko_desk_search_found", { number: customers.length });
}

function Customer(props: { customer: CustomerEntry; clock: Clock; onChoose: OnChoose }) {
  const { t } = useLocale();
  const { name, phone, email, upcoming, pastCount } = props.customer;
  const contact = phone ? printPhone(phone) : email;
  return (
    <li className="py-2">
      <div className="flex flex-wrap justify-between gap-x-3 px-3">
        <h3 className="text-emphasis break-words text-base font-semibold">{name}</h3>
        <span className="text-default break-all text-sm leading-6 tabular-nums">
          {contact ?? t("flowko_desk_no_contact")}
        </span>
      </div>
      {!contact && <p className="text-subtle px-3 pb-1 text-xs">{t("flowko_desk_search_same_name")}</p>}
      {upcoming.length === 0 ? (
        <p className="text-subtle px-3 py-1 text-sm">{t("flowko_desk_search_no_upcoming")}</p>
      ) : (
        <ul aria-label={t("flowko_desk_search_upcoming")}>
          {upcoming.map((v) => (
            <Visit key={v.bookingId} visit={v} clock={props.clock} onChoose={props.onChoose} />
          ))}
        </ul>
      )}
      {pastCount > 0 && (
        <CustomerPastVisits
          customer={props.customer}
          row={(v) => (
            <Visit key={v.bookingId} visit={v} clock={props.clock} onChoose={props.onChoose} past />
          )}
        />
      )}
    </li>
  );
}

function Visit(props: { visit: CustomerVisit; clock: Clock; onChoose: OnChoose; past?: boolean }) {
  const { visit, clock, onChoose } = props;
  const { t, i18n } = useLocale();
  const date = todayIn(clock.timeZone, new Date(visit.start));
  const day = visitDay(date, clock, i18n?.language ?? "sl", t);
  const at = (iso: string) => formatHm(new Date(iso).getTime(), clock.timeZone);
  const time = `${at(visit.start)}–${at(visit.end)}`;
  const services = visit.serviceNames.join(", ");
  return (
    <li>
      <button
        type="button"
        aria-label={[day, time, visit.workerName, services].filter(Boolean).join(", ")}
        className="hover:bg-subtle flex min-h-12 w-full items-center justify-between gap-2 px-3 py-1 text-left"
        onClick={() => onChoose(visit, date)}>
        <span className="min-w-0 text-sm">
          <span
            className={classNames(
              "block tabular-nums",
              props.past ? "text-default" : "text-emphasis font-medium"
            )}>{`${day} · ${time}`}</span>
          <span className="text-subtle block break-words">
            {[visit.workerName, services].filter(Boolean).join(" · ")}
          </span>
        </span>
        <Icon name="chevron-right" className="text-subtle h-4 w-4 shrink-0" />
      </button>
    </li>
  );
}

/** „torek, 24. november“ but „jutri, 17. november“; the year only when it is not the current one. */
function visitDay(
  date: string,
  clock: Clock,
  language: string,
  t: ReturnType<typeof useLocale>["t"]
): string {
  const today = todayIn(clock.timeZone, new Date(clock.now));
  const near = date === today ? "today" : date === addDays(today, 1) ? "tomorrow" : null;
  const label = formatDateLabel(date, language, {
    weekday: near !== null,
    year: date.slice(0, 4) === today.slice(0, 4),
  });
  return near ? t(`flowko_desk_search_${near}`, { date: label }) : label;
}

export function CustomerSearchSkeleton() {
  return (
    <div aria-hidden="true" className={LIST}>
      {["w-36", "w-28", "w-32"].map((width) => (
        <div key={width} className="flex flex-col gap-2 p-3">
          <SkeletonText className={classNames("h-4", width)} />
          <SkeletonText className="h-3 w-60" />
          <SkeletonText className="h-3 w-32" />
        </div>
      ))}
    </div>
  );
}
