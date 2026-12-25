// Flowko U27: the server-page guard for Cal's own event-type, availability and out-of-office screens (U28: it
// sends the member to the desk). A WORKER or STAFF member of a business (D2) gets the desk and Cal's bookings
// list only. Flowko U40: so does the owner of a team; an owner who works alone keeps the screens. One rule decides,
// calScreensClosedFor. Uses the global client (like callPage.ts: the Cal pages have no `db`). Server only.
import { calScreensClosedFor } from "@calcom/features/flowkoBusiness/mirror";
import { prisma } from "@calcom/prisma";
import { redirect } from "next/navigation";
import { FLOWKO_MEMBER_HOME } from "./deskPage";

/**
 * The screens are closed for this user → redirect to the desk (a locked member goes on from there to the bookings
 * list); an owner who works alone and a user in no business pass through. Next's redirect throws, so call it
 * outside any try/catch, after the page's session read.
 */
export async function redirectIfCalScreensHidden(userId: number): Promise<void> {
  if (await calScreensClosedFor(prisma, userId)) {
    redirect(FLOWKO_MEMBER_HOME); // Flowko U28: was /bookings/upcoming
  }
}
