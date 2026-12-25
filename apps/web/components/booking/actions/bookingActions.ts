import { isWithinMinimumRescheduleNotice } from "@calcom/features/bookings/lib/reschedule/isWithinMinimumRescheduleNotice";
import { BookingStatus, SchedulingType } from "@calcom/prisma/enums";
import type { ActionType } from "@calcom/ui/components/table";

import type { BookingItemProps } from "../types";

export interface BookingActionContext {
  booking: BookingItemProps;
  isUpcoming: boolean;
  isOngoing: boolean;
  isBookingInPast: boolean;
  isCancelled: boolean;
  isConfirmed: boolean;
  isRejected: boolean;
  isPending: boolean;
  isRescheduled: boolean;
  isRecurring: boolean;
  isTabRecurring: boolean;
  isTabUnconfirmed: boolean;
  isDisabledCancelling: boolean;
  isDisabledRescheduling: boolean;
  hidesCalScreens?: boolean; // Flowko U40: see isMovingClosed
  isCalVideoLocation: boolean;
  showPendingPayment: boolean;
  isAttendee: boolean;
  cardCharged: boolean;
  attendeeList: Array<{
    name: string;
    email: string;
    id: number;
    noShow: boolean;
    phoneNumber: string | null;
  }>;
  getSeatReferenceUid: () => string | undefined;
  t: (key: string) => string;
}

// Flowko U27: a salon (mirror) booking is the desk's own record of a worker's appointment (event type metadata
// flowkoMirror, set by the booking writer). Cal's reschedule, reschedule request, edit location, additional
// guests and report would act on the mirror, not on the salon booking; cancel stays (it is routed to the
// step-aware cancel), as do confirm/reject and no-show.
const MIRROR_HIDDEN_EDIT_ACTIONS = ["reschedule", "reschedule_request", "change_location", "add_members"];

export function isFlowkoMirrorBooking(booking: BookingItemProps): boolean {
  const metadata = booking.eventType?.metadata as { flowkoMirror?: unknown } | null | undefined;
  return metadata?.flowkoMirror === true;
}

// Flowko U40: Cal moves nothing for a person who is booked only through the business, so a visit they have from before
// (theirs as the host) offers no move and no request for a new time; the server refuses both (calMovingClosedFor).
const MOVING_ACTIONS = ["reschedule", "reschedule_request"];

function isMovingClosed(context: BookingActionContext): boolean {
  return context.hidesCalScreens === true && isViewerTheHost(context.booking);
}

export function shouldShowReportAction(context: BookingActionContext): boolean {
  return !isFlowkoMirrorBooking(context.booking);
}

// Flowko U28 (D4): Cal's markNoShow refuses a business booking; the desk has its own no-show (bookings.noShow).
// So a mirror row offers no no-show action, no attendee toggle and no no-show dialog (no dead buttons).
export function shouldShowNoShowAction(context: BookingActionContext): boolean {
  return !isFlowkoMirrorBooking(context.booking);
}

/** Whether the booking list's attendee menus show the no-show toggle: past booking, not a mirror row. */
export function shouldShowAttendeeNoShow(booking: BookingItemProps, isBookingInPast: boolean): boolean {
  return isBookingInPast && !isFlowkoMirrorBooking(booking);
}

export function getPendingActions(context: BookingActionContext): ActionType[] {
  const { booking, isPending, isTabRecurring, isTabUnconfirmed, isRecurring, showPendingPayment, t } =
    context;

  const actions: ActionType[] = [];

  // For bookings with payment, only confirm if the booking is paid for
  // Original logic: (isPending && !paymentAppData.enabled) || (paymentAppData.enabled && !!paymentAppData.price && booking.paid)
  if ((isPending && !showPendingPayment) || (showPendingPayment && booking.paid)) {
    actions.push({
      id: "confirm",
      bookingUid: booking.uid,
      label: (isTabRecurring || isTabUnconfirmed) && isRecurring ? t("confirm_all") : t("confirm"),
      icon: "check" as const,
      disabled: false, // This would be controlled by mutation state in the component
    });
  }

  actions.push({
    id: "reject",
    label: (isTabRecurring || isTabUnconfirmed) && isRecurring ? t("reject_all") : t("reject"),
    icon: "ban",
    disabled: false, // This would be controlled by mutation state in the component
  });

  return actions;
}

export function getCancelEventAction(context: BookingActionContext): ActionType {
  const { booking, isTabRecurring, isRecurring, t } = context;

  return {
    id: "cancel",
    label: isTabRecurring && isRecurring ? t("cancel_all_remaining") : t("cancel_event"),
    icon: "circle-x",
    color: "destructive",
    disabled: isActionDisabled("cancel", context),
    bookingUid: booking.uid,
  };
}

export function getVideoOptionsActions(context: BookingActionContext): ActionType[] {
  const { booking, isBookingInPast, isConfirmed, isCalVideoLocation, t } = context;

  return [
    {
      id: "view_recordings",
      label: t("view_recordings"),
      icon: "video",
      disabled: !(isBookingInPast && isConfirmed && isCalVideoLocation && booking.isRecorded),
    },
    {
      id: "meeting_session_details",
      label: t("view_session_details"),
      icon: "info",
      disabled: !(isBookingInPast && isConfirmed && isCalVideoLocation),
    },
  ];
}

export function getEditEventActions(context: BookingActionContext): ActionType[] {
  const {
    booking,
    isBookingInPast,
    isDisabledRescheduling,
    getSeatReferenceUid,
    isAttendee,
    t,
  } = context;
  const seatReferenceUid = getSeatReferenceUid();

  const isReassignableRoundRobin =
    booking.eventType.schedulingType === SchedulingType.ROUND_ROBIN &&
    (!booking.eventType.hostGroups || booking.eventType.hostGroups.length <= 1);
  const isManagedChildEvent = booking.eventType.parentId != null;
  const isReassignable = isReassignableRoundRobin || isManagedChildEvent;

  const actions: (ActionType | null)[] = [
    {
      id: "reschedule",
      icon: "clock",
      label: t("reschedule_booking"),
      href: `/reschedule/${booking.uid}${
        booking.seatsReferences.length && isAttendee && seatReferenceUid
          ? `?seatReferenceUid=${seatReferenceUid}`
          : ""
      }`,
      disabled: isActionDisabled("reschedule", {
        ...context,
        booking,
        isBookingInPast,
        isDisabledRescheduling,
      }),
    },
    {
      id: "reschedule_request",
      icon: "send",
      iconClassName: "rotate-45 w-[16px] -translate-x-0.5 ",
      label: t("send_reschedule_request"),
      disabled:
        isActionDisabled("reschedule_request", {
          ...context,
          booking,
          isBookingInPast,
          isDisabledRescheduling,
        }) || booking.seatsReferences.length > 0,
    },
    {
      id: "change_location",
      label: t("edit_location"),
      icon: "map-pin",
      disabled: isActionDisabled("change_location", context),
    },
    booking.eventType?.disableGuests
      ? null
      : {
          id: "add_members",
          label: t("additional_guests"),
          icon: "user-plus",
          disabled: isActionDisabled("add_members", context),
        },
    isReassignable
      ? {
          id: "reassign",
          label: t("reassign"),
          icon: "users",
          disabled: isActionDisabled("reassign", context),
        }
      : null,
  ];

  // Flowko U27: see isFlowkoMirrorBooking
  const hideOnMirror = isFlowkoMirrorBooking(booking);
  const hideMoving = isMovingClosed(context); // Flowko U40
  return (actions.filter(Boolean) as ActionType[]).filter(
    (action) =>
      !(hideOnMirror && MIRROR_HIDDEN_EDIT_ACTIONS.includes(action.id)) &&
      !(hideMoving && MOVING_ACTIONS.includes(action.id))
  );
}

// Flowko: without teams the organizer is a booking's only host. U8c's booker view drops user.id (and the
// host's report) from a row the caller only attends (get.handler.ts toBookingForBooker), and reportBooking
// refuses anyone without host access, so Report on such a row only ever got FORBIDDEN. A missing id on either
// side reads as "not the host".
function isViewerTheHost(booking: BookingItemProps): boolean {
  const viewerId = booking.loggedInUser?.userId;
  const hostId = booking.user?.id;
  return viewerId != null && hostId != null && viewerId === hostId;
}

export function getReportAction(context: BookingActionContext): ActionType {
  const { booking, t } = context;

  return {
    id: "report",
    label: t("report_booking"),
    icon: "flag",
    color: "destructive",
    // Flowko: only the host may report (see isViewerTheHost)
    disabled: !!booking.report || !isViewerTheHost(booking),
  };
}

export function getAfterEventActions(context: BookingActionContext): ActionType[] {
  const { booking, cardCharged, attendeeList, t } = context;

  const actions: (ActionType | null)[] = [
    ...getVideoOptionsActions(context),
    booking.status === BookingStatus.ACCEPTED && booking.paid && booking.payment[0]?.paymentOption === "HOLD"
      ? {
          id: "charge_card",
          label: cardCharged ? t("no_show_fee_charged") : t("collect_no_show_fee"),
          icon: "credit-card",
          disabled: cardCharged,
        }
      : null,
    // Flowko U28 (D4): not on a salon mirror row, see shouldShowNoShowAction
    shouldShowNoShowAction(context)
      ? {
          id: "no_show",
          label:
            attendeeList.length === 1 && attendeeList[0].noShow
              ? t("unmark_as_no_show")
              : t("mark_as_no_show"),
          icon: attendeeList.length === 1 && attendeeList[0].noShow ? "eye" : "eye-off",
          disabled: false, // This would be controlled by booking state in the component
        }
      : null,
  ];

  return actions.filter(Boolean) as ActionType[];
}

export function shouldShowPendingActions(context: BookingActionContext): boolean {
  const { isPending, isUpcoming, isCancelled } = context;
  return isPending && isUpcoming && !isCancelled;
}

export function shouldShowEditActions(context: BookingActionContext): boolean {
  const { isPending, isTabRecurring, isRecurring, isCancelled } = context;
  return !isPending && !(isTabRecurring && isRecurring) && !isCancelled;
}

export function shouldShowRecurringCancelAction(context: BookingActionContext): boolean {
  const { isTabRecurring, isRecurring } = context;
  return isTabRecurring && isRecurring;
}

export function shouldShowIndividualReportButton(context: BookingActionContext): boolean {
  const { booking, isPending, isUpcoming, isCancelled, isRejected } = context;
  if (!shouldShowReportAction(context)) return false; // Flowko U27
  const hasDropdown = shouldShowEditActions(context);
  // Flowko: only the host may report (see isViewerTheHost)
  if (!isViewerTheHost(booking)) return false;
  return !booking.report && !hasDropdown && (isCancelled || isRejected || (isPending && isUpcoming));
}

export function isActionDisabled(actionId: string, context: BookingActionContext): boolean {
  const {
    booking,
    isBookingInPast,
    isDisabledRescheduling,
    isDisabledCancelling,
    isAttendee,
    isCancelled,
    isRejected,
  } = context;

  switch (actionId) {
    case "reschedule":
    case "reschedule_request":
      // Only apply minimum reschedule notice restriction if user is NOT the organizer
      // If user is an attendee (or not authenticated), apply the restriction
      const isUserOrganizer =
        !isAttendee &&
        booking.loggedInUser?.userId &&
        booking.user?.id &&
        booking.loggedInUser.userId === booking.user.id;
      const isWithinMinimumNotice =
        !isUserOrganizer &&
        isWithinMinimumRescheduleNotice(
          new Date(booking.startTime),
          booking.eventType.minimumRescheduleNotice ?? null
        );
      return (
        isCancelled ||
        isRejected ||
        (isBookingInPast && !booking.eventType.allowReschedulingPastBookings) ||
        isDisabledRescheduling ||
        isWithinMinimumNotice
      );
    case "cancel":
      return isDisabledCancelling || isBookingInPast || isCancelled || isRejected;
    case "view_recordings":
      return !(isBookingInPast && booking.status === BookingStatus.ACCEPTED && context.isCalVideoLocation);
    case "meeting_session_details":
      return !(isBookingInPast && booking.status === BookingStatus.ACCEPTED && context.isCalVideoLocation);
    case "charge_card":
      return context.cardCharged;
    case "reassign":
    case "change_location":
    case "add_members":
      return isBookingInPast || isCancelled || isRejected;
    default:
      return false;
  }
}

export function getActionLabel(actionId: string, context: BookingActionContext): string {
  const { isTabRecurring, isRecurring, attendeeList, cardCharged, t } = context;

  switch (actionId) {
    case "reject":
      return (isTabRecurring || context.isTabUnconfirmed) && isRecurring ? t("reject_all") : t("reject");
    case "confirm":
      return (isTabRecurring || context.isTabUnconfirmed) && isRecurring ? t("confirm_all") : t("confirm");
    case "cancel":
      return isTabRecurring && isRecurring ? t("cancel_all_remaining") : t("cancel_event");
    case "no_show":
      return attendeeList.length === 1 && attendeeList[0].noShow
        ? t("unmark_as_no_show")
        : t("mark_as_no_show");
    case "charge_card":
      return cardCharged ? t("no_show_fee_charged") : t("collect_no_show_fee");
    default:
      return t(actionId);
  }
}
