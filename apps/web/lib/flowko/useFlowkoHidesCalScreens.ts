// Flowko U27: true when Cal's own screens (event types, availability, out of office) are closed for the signed-in user:
// a WORKER or STAFF member of a business and, since U40, the owner of a team. The answer is the server's rule
// (business.me, hidesCalScreens). Flowko U40: true while the query loads too, so nothing shows up and leaves again; an
// owner who works alone, a user in no business and an error without data get the screens. This only tidies the
// client: the server guards (the write routes and the page redirects) are the security.
import { useFlowkoBusiness } from "./useFlowkoBusiness";

export function useFlowkoHidesCalScreens(): boolean {
  const { status, me } = useFlowkoBusiness();
  if (status === "loading") return true;
  return status === "member" && me.hidesCalScreens;
}
