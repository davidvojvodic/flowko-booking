// Flowko U28: the desk's reads. The day polls every 30 s and on window focus (R13: no push channel, two tablets
// are normal); `invalidate` refreshes every day and week view after a desk write, `refetch` the shown day (the
// write hooks refetch before a dialog or an error shows, R13).
// Flowko U28b (B3): `invalidate` covers the free starts too, so a booking sheet never offers a start a desk write
// just took. Flowko U35: and what „Poišči stranko“ found, which may be open again while a write is still being saved.
import { useQueryClient } from "@tanstack/react-query"; // Flowko U35
import { useCallback } from "react";

import type { DeskView } from "@calcom/features/flowkoBusiness/desk";
import { trpc } from "@calcom/trpc/react";

export const DESK_POLL_MS = 30_000;
/** Flowko U35: first part of the query key of a customer's past visits, which are not read through trpc's own hooks. */
export const PAST_VISITS_KEY = "flowkoPastVisits";

// Flowko U29b (S16): exported, Urnik's saves refresh the desk's bookings and free starts too (shifts drive them).
export function useInvalidateDesk() {
  const utils = trpc.useUtils();
  const queryClient = useQueryClient(); // Flowko U35
  return useCallback(
    () =>
      Promise.all([
        utils.viewer.flowko.bookings.day.invalidate(),
        utils.viewer.flowko.bookings.week.invalidate(),
        utils.viewer.flowko.bookings.freeStarts.invalidate(),
        // Flowko U35
        utils.viewer.flowko.bookings.customerVisits.invalidate(),
        queryClient.invalidateQueries({ queryKey: [PAST_VISITS_KEY] }),
      ]),
    [utils, queryClient]
  );
}

export function useDeskDay(date: string, options: { enabled?: boolean } = {}) {
  const query = trpc.viewer.flowko.bookings.day.useQuery(
    { date },
    { refetchInterval: DESK_POLL_MS, refetchOnWindowFocus: true, enabled: options.enabled ?? true }
  );
  const invalidate = useInvalidateDesk();
  // Flowko U28: an annotation, not a cast: the inferred route output must stay assignable to DeskView.
  const view: DeskView | undefined = query.data;
  return {
    view,
    isPending: query.isPending,
    error: query.error,
    /** When the shown answer arrived (device clock); the now-line counts from here (R18). */
    receivedAt: query.dataUpdatedAt,
    refetch: query.refetch,
    invalidate,
  };
}

/**
 * Flowko U29a (S7): keeps viewer.flowko.business.me fresh at the desk with the day's polling (R13), so a tablet
 * left open on /koledar follows the owner's „shared device“ switch from another device within 30 s. Same query key
 * as useFlowkoBusiness (one cache entry): the desk keeps reading `me` through useFlowkoBusiness, this observer only
 * refetches it (the shell's 5-minute, no-focus options elsewhere are unchanged).
 */
export function useDeskBusinessMePoll(): void {
  trpc.viewer.flowko.business.me.useQuery(undefined, {
    refetchInterval: DESK_POLL_MS,
    refetchOnWindowFocus: true,
    staleTime: DESK_POLL_MS,
  });
}

/** ACTIVE members of the business (staff and desk-only included): the „who are you“ list (R9). */
export function useDeskMembers() {
  return trpc.viewer.flowko.business.members.useQuery(undefined, { staleTime: 60_000 });
}

/**
 * Flowko U28 (D2): one worker x seven days; `weekStart` is the Monday of the business-zone week. Same polling as the
 * day (R13). `memberId` null (no worker chosen yet) keeps the query off.
 */
export function useDeskWeek(weekStart: string, memberId: number | null, options: { enabled?: boolean } = {}) {
  const query = trpc.viewer.flowko.bookings.week.useQuery(
    { weekStart, memberId: memberId ?? 0 },
    {
      refetchInterval: DESK_POLL_MS,
      refetchOnWindowFocus: true,
      enabled: (options.enabled ?? true) && memberId !== null,
    }
  );
  const invalidate = useInvalidateDesk();
  const view: DeskView | undefined = query.data;
  return {
    view,
    isPending: query.isPending,
    error: query.error,
    receivedAt: query.dataUpdatedAt,
    refetch: query.refetch,
    invalidate,
  };
}
