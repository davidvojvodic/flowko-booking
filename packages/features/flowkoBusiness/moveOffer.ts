// Flowko U42: whether a mail to the customer offers to move the visit by the link. visitToMove is asked when the mail is
// sent, so a mail never promises what the page refuses. The mails' lines (packages/lib/flowkoBusiness/moveLines.ts) and
// the sentence of a visit booked online only read `moveHours`. Server only.
import logger from "@calcom/lib/logger";
import type { CalendarEvent } from "@calcom/types/Calendar";
import type { FlowkoDb } from "./db";
import { visitToMove } from "./visitMove";

const log = logger.getSubLogger({ prefix: ["flowko-business-booking-mail"] });

/**
 * The mail's event with the hours of the deadline if the customer can move this visit by the link now. Otherwise, and
 * when that cannot be found out, the event as it was: its mail says to call.
 */
export async function withMoveOffer<E extends CalendarEvent>(db: FlowkoDb, evt: E): Promise<E> {
  const { flowkoBusiness, uid }: CalendarEvent = evt;
  if (!flowkoBusiness?.phone || !uid) return evt;
  try {
    const visit = await visitToMove(db, uid, new Date());
    return visit ? { ...evt, flowkoBusiness: { ...flowkoBusiness, moveHours: visit.deadlineHours } } : evt;
  } catch (error) {
    log.warn("flowko_move_offer_unknown", { error: error instanceof Error ? error.name : "unknown" });
    return evt;
  }
}
