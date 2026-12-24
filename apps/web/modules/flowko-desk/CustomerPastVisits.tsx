// Flowko U35: a customer's past visits in „Poišči stranko“: a line with their number, the visits only on a tap.
"use client";

import { useInfiniteQuery } from "@tanstack/react-query";
import { type ReactElement, useEffect, useId, useRef, useState } from "react";

import type {
  CustomerEntry,
  CustomerVisit,
  PastVisits,
  PastVisitsCursor,
} from "@calcom/features/flowkoBusiness/customerVisits";
import { PAST_VISITS_PAGE } from "@calcom/lib/flowkoBusiness/customerSearch";
import { useLocale } from "@calcom/lib/hooks/useLocale";
import { trpc } from "@calcom/trpc/react";
import classNames from "@calcom/ui/classNames";
import { Button } from "@calcom/ui/components/button";
import { Icon } from "@calcom/ui/components/icon";
import { SkeletonText } from "@calcom/ui/components/skeleton";
import { PAST_VISITS_KEY } from "./useDeskData";

const LINK =
  "text-brand-default flex min-h-11 items-center gap-1.5 px-3 text-sm font-medium underline-offset-2 hover:underline";

export function CustomerPastVisits(props: {
  customer: CustomerEntry;
  /** One visit as in the list of the upcoming ones. */
  row: (visit: CustomerVisit) => ReactElement;
}) {
  const { t } = useLocale();
  const utils = trpc.useUtils();
  const { bookingId, pastCount } = props.customer;
  const [open, setOpen] = useState(false);
  const lineId = useId();
  const lineRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const focusAt = useRef<number | null>(null);

  // Not trpc's own infinite query: in this version it leaves the last cursor on the input, so a list read again from
  // the top could start in the middle.
  const past = useInfiniteQuery({
    // A closed list is let go: opened again, it is read again and starts with the newest 5.
    queryKey: [PAST_VISITS_KEY, open ? bookingId : null],
    queryFn: ({ pageParam }): Promise<PastVisits> =>
      utils.client.viewer.flowko.bookings.pastVisits.query(
        { bookingId, after: pageParam ?? undefined },
        { context: { skipBatch: true } }
      ),
    initialPageParam: null as PastVisitsCursor | null,
    getNextPageParam: (page) => page.next,
    enabled: open,
    staleTime: 0,
    gcTime: 0,
  });
  const pages = past.data?.pages ?? [];
  const visits = pages.flatMap((page) => page.visits);
  const olderCount = pages[pages.length - 1]?.olderCount ?? 0;
  // The list's own number once it is here: a visit may have ended or been cancelled since the search.
  const number = past.data ? visits.length + olderCount : pastCount;

  // After „Pokaži starejše“ the focus goes to the first visit it brought: the button is gone at the end of the list.
  useEffect(() => {
    if (focusAt.current === null) return;
    listRef.current?.querySelectorAll("button")[focusAt.current]?.focus();
    focusAt.current = null;
  }, [past.data]);
  // How the last request for older ones failed, to tell it from a failure to read the shown ones again.
  const olderError = useRef<Error | null>(null);
  const loadOlder = async () => {
    if (past.isFetchingNextPage) return;
    focusAt.current = visits.length;
    olderError.current = (await past.fetchNextPage()).error;
  };
  const tryAgain = () => {
    if (past.error === olderError.current) {
      void loadOlder();
      return;
    }
    lineRef.current?.focus();
    void past.refetch();
  };

  return (
    <>
      <button
        ref={lineRef}
        id={lineId}
        type="button"
        aria-expanded={open}
        className={LINK}
        onClick={() => setOpen(!open)}>
        {t("flowko_desk_search_past", { number })}
        <Icon
          name="chevron-down"
          className={classNames("h-4 w-4 shrink-0 transition-transform", open && "rotate-180")}
        />
      </button>
      {open && (
        <div aria-busy={past.isFetching}>
          {past.isPending && <PastSkeleton count={pastCount} />}
          {visits.length > 0 && (
            <ul ref={listRef} aria-labelledby={lineId}>
              {visits.map((visit) => props.row(visit))}
            </ul>
          )}
          {past.isError && (
            <div role="alert" className="flex flex-wrap items-center gap-3 px-3 py-1">
              <p className="text-error text-sm">{t("flowko_desk_search_past_error")}</p>
              <Button color="secondary" loading={past.isFetching} onClick={tryAgain}>
                {t("try_again")}
              </Button>
            </div>
          )}
          {!past.isError && olderCount > 0 && (
            // Not disabled while it loads: a disabled button would lose the focus.
            <button
              type="button"
              className={classNames(LINK, past.isFetchingNextPage && "opacity-60")}
              onClick={() => void loadOlder()}>
              {t("flowko_desk_search_older", { number: olderCount })}
            </button>
          )}
        </div>
      )}
    </>
  );
}

/** As high as the visits that replace it, so the customers below stay where they are. */
function PastSkeleton({ count }: { count: number }) {
  return (
    <div aria-hidden="true">
      {Array.from({ length: Math.min(count, PAST_VISITS_PAGE) }, (_, i) => (
        <div key={i} className="flex h-12 flex-col justify-center gap-2 px-3">
          <SkeletonText className="h-3 w-52" />
          <SkeletonText className="h-3 w-28" />
        </div>
      ))}
      {count > PAST_VISITS_PAGE && <div className="h-11" />}
    </div>
  );
}
