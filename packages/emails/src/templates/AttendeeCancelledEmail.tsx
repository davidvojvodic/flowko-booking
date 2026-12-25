import { flowkoCancelReceipt } from "../../lib/flowkoCancelReceipt"; // Flowko U41
// Flowko U27: a cancelled business booking's call-the-business line
import { flowkoCancelledCallToAction } from "../components/ManageLink";
import { AttendeeScheduledEmail } from "./AttendeeScheduledEmail";

export const AttendeeCancelledEmail = (props: React.ComponentProps<typeof AttendeeScheduledEmail>) => {
  const receipt = flowkoCancelReceipt(props.calEvent, props.attendee); // Flowko U41
  return (
    <AttendeeScheduledEmail
      title="event_request_cancelled"
      headerType="xCircle"
      subject="event_cancelled_subject"
      // Flowko U41: under today's line, only for the customer's own cancellation
      subtitle={
        receipt === null ? undefined : (
          <>
            {props.attendee.language.translate("emailed_you_and_any_other_attendees")}
            <br />
            {receipt}
          </>
        )
      }
      // Flowko U27: a business booking keeps the call-the-business line (E2)
      callToAction={flowkoCancelledCallToAction(props.calEvent, props.attendee.language.translate)}
      {...props}
    />
  );
};
