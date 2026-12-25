import type { CalendarEvent, Person } from "@calcom/types/Calendar";
import { flowkoOnlineNote } from "../../lib/flowkoOnlineNote"; // Flowko U41
import { BaseScheduledEmail } from "./BaseScheduledEmail";

export const AttendeeScheduledEmail = (
  props: {
    calEvent: CalendarEvent;
    attendee: Person;
  } & Partial<React.ComponentProps<typeof BaseScheduledEmail>>
) => {
  return (
    <BaseScheduledEmail
      locale={props.attendee.language.locale}
      timeZone={props.attendee.timeZone}
      t={props.attendee.language.translate}
      timeFormat={props.attendee?.timeFormat}
      flowkoNote={flowkoOnlineNote(props.calEvent, props.attendee.language.translate)}
      flowkoPreviousTime={props.calEvent.flowkoPreviousTime} // Flowko U42
      {...props}
    />
  );
};
