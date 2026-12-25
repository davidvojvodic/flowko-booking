import {
  getBookingUrl,
  getCancelLink,
  // Flowko U27
  getFlowkoBusinessContactLine,
  getRescheduleLink,
} from "@calcom/lib/CalEventParser";
import { type MoveLines, moveLines } from "@calcom/lib/flowkoBusiness/moveLines"; // Flowko U42
import type { CalendarEvent, Person } from "@calcom/types/Calendar";

// Flowko U28: isOrganizer = the mail is the worker's (BaseScheduledEmail's isOrganizer), a business booking's
// worker gets no customer cancel link (D3).
export function ManageLink(props: { calEvent: CalendarEvent; attendee: Person; isOrganizer?: boolean }) {
  // Only the original attendee can make changes to the event
  // Guests cannot
  const t = props.attendee.language.translate;
  const cancelLink = getCancelLink(
    {
      platformClientId: props.calEvent.platformClientId,
      platformCancelUrl: props.calEvent.platformCancelUrl,
      type: props.calEvent.type,
      organizer: props.calEvent.organizer,
      recurringEvent: props.calEvent.recurringEvent,
      bookerUrl: props.calEvent.bookerUrl,
      uid: props.calEvent.uid,
      attendeeSeatId: props.calEvent.attendeeSeatId,
      team: props.calEvent.team,
    },
    props.attendee
  );
  const rescheduleLink = getRescheduleLink({ calEvent: props.calEvent, attendee: props.attendee });
  const bookingLink = getBookingUrl({
    platformClientId: props.calEvent.platformClientId,
    platformBookingUrl: props.calEvent.platformBookingUrl,
    bookerUrl: props.calEvent.bookerUrl,
    type: props.calEvent.type,
    uid: props.calEvent.uid,
    organizer: props.calEvent.organizer,
    attendeeSeatId: props.calEvent.attendeeSeatId,
  });

  const isOriginalAttendee = props.attendee.email === props.calEvent.attendees[0]?.email;
  const isOrganizer = props.calEvent.organizer.email === props.attendee.email;
  const hasCancelLink = Boolean(cancelLink) && !props.calEvent.disableCancelling;
  const hasRescheduleLink = Boolean(rescheduleLink) && !props.calEvent.disableRescheduling;
  const hasBookingLink = Boolean(bookingLink);
  const isRecurringEvent = props.calEvent.recurringEvent;
  const shouldDisplayRescheduleLink = Boolean(hasRescheduleLink && !isRecurringEvent);
  const isTeamMember = props.calEvent.team?.members.some((member) => props.attendee.email === member.email);

  // Flowko U27: a business booking: the cancel link and "call the business", never the reschedule link (E2)
  if (props.calEvent.flowkoBusiness) {
    if (!isOriginalAttendee && !isOrganizer && !isTeamMember) return null;
    // Flowko U28: the cancel link is the customer's right; the worker's mail carries the contact line only (D3)
    const isWorkerMail = props.isOrganizer === true || (isOrganizer && !isOriginalAttendee);
    const link = hasCancelLink && !isWorkerMail ? cancelLink : "";
    return (
      <FlowkoBusinessManageLink
        t={t}
        cancelLink={link}
        contactLine={getFlowkoBusinessContactLine(props.calEvent.flowkoBusiness, t)}
        moving={link ? moveLines(props.calEvent.flowkoBusiness, t) : null}
      />
    );
  }

  if (
    (isOriginalAttendee || isOrganizer || isTeamMember) &&
    (hasCancelLink || (!isRecurringEvent && hasRescheduleLink) || hasBookingLink)
  ) {
    return (
      <div
        style={{
          fontFamily: "Roboto, Helvetica, sans-serif",
          fontSize: "16px",
          fontWeight: 500,
          lineHeight: "0px",
          textAlign: "left",
          color: "#101010",
        }}>
        <p
          style={{
            fontWeight: 400,
            lineHeight: "24px",
            textAlign: "center",
            width: "100%",
          }}>
          {(shouldDisplayRescheduleLink || hasCancelLink) && <>{t("need_to_make_a_change")}</>}
          {shouldDisplayRescheduleLink && (
            <span>
              <a
                href={rescheduleLink}
                style={{
                  color: "#374151",
                  marginLeft: "5px",
                  marginRight: "5px",
                  textDecoration: "underline",
                }}>
                <>{t("reschedule")}</>
              </a>
              {hasCancelLink && <>{t("or_lowercase")}</>}
            </span>
          )}
          {hasCancelLink && (
            <span>
              <a
                href={cancelLink}
                style={{
                  color: "#374151",
                  marginLeft: "5px",
                  textDecoration: "underline",
                }}>
                <>{t("cancel_booking_link")}</>
              </a>
            </span>
          )}

          {props.calEvent.platformClientId && hasBookingLink && (
            <span>
              {(hasCancelLink || shouldDisplayRescheduleLink) && (
                <span
                  style={{
                    marginLeft: "5px",
                  }}>
                  {t("or_lowercase")}
                </span>
              )}
              <a
                href={bookingLink}
                style={{
                  color: "#374151",
                  marginLeft: "5px",
                  textDecoration: "underline",
                }}>
                <>{t("check_here")}</>
              </a>
            </span>
          )}
        </p>
      </div>
    );
  }

  // Don't have the rights to the manage link
  return null;
}

// Flowko U27: the call to action of a cancelled or declined business booking's mail (E2): only the
// call-the-business line. null for every other booking (Cal's callToAction={null}).
export function flowkoCancelledCallToAction(calEvent: CalendarEvent, t: Person["language"]["translate"]) {
  if (!calEvent.flowkoBusiness) return null;
  return (
    <FlowkoBusinessManageLink
      t={t}
      cancelLink=""
      contactLine={getFlowkoBusinessContactLine(calEvent.flowkoBusiness, t)}
    />
  );
}

// Flowko U27: the manage block of a business booking (E2): the cancel link, then the call-the-business line.
function FlowkoBusinessManageLink(props: {
  t: Person["language"]["translate"];
  cancelLink: string;
  contactLine: string;
  /** Flowko U42: the lines for a visit that the link moves too */
  moving?: MoveLines | null;
}) {
  const { t, moving } = props;
  return (
    <div
      style={{
        fontFamily: "Roboto, Helvetica, sans-serif",
        fontSize: "16px",
        fontWeight: 500,
        lineHeight: "0px",
        textAlign: "left",
        color: "#101010",
      }}>
      <p
        style={{
          fontWeight: 400,
          lineHeight: "24px",
          textAlign: "center",
          width: "100%",
        }}>
        {props.cancelLink && (
          <>
            {moving?.here ?? t("flowko_cancel_here")}
            <a
              href={props.cancelLink}
              style={{
                color: "#374151",
                marginLeft: "5px",
                textDecoration: "underline",
              }}>
              {moving?.link ?? t("cancel_booking_link")}
            </a>
            <br />
          </>
        )}
        {moving?.call ?? props.contactLine}
      </p>
    </div>
  );
}
