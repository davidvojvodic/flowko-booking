// Flowko U42: what „Vaš termin“ asks while a customer moves a visit by the link, and everything it is answered. The link's
// code says which visit; the server knows the rest. Client-safe.
import { z } from "zod";
import { localDateSchema } from "./roster";

const visit = {
  /** The code of the link. */
  uid: z.string().min(1).max(100),
  /** The visit's start (ISO) as the customer sees it: VisitPage.moveFrom. */
  from: z.string().datetime(),
};

/** After „Prestavi termin“: POST /api/flowko/prestavitev/pregled. */
export const moveOverviewSchema = z.object(visit).strict();
export type MoveOverviewInput = z.infer<typeof moveOverviewSchema>;

/** After a day is tapped: POST /api/flowko/prestavitev/dan. */
export const moveDaySchema = z.object({ ...visit, date: localDateSchema }).strict();
export type MoveDayInput = z.infer<typeof moveDaySchema>;

/**
 * changed = the visit cannot be moved by the link any more, or it stands at another time than the customer sees: the
 * page has to be read again; failed = the times did not load, which never means that nothing is free.
 */
export type MoveTimesRefusal = { code: "changed" | "failed" };

/** `dates` = the days with a free time, "YYYY-MM-DD" in the salon's time zone; none = nothing is free. */
export type MoveOverviewAnswer =
  | { code: "ok"; timeZone: string; firstDate: string; lastDate: string; dates: string[] }
  | MoveTimesRefusal;

/** The starts of the day (ISO), without the one the visit has now. */
export type MoveDayAnswer = { code: "ok"; starts: string[] } | MoveTimesRefusal;

/** „Potrdi prestavitev“: POST /api/flowko/prestavitev/termin. */
export const moveSaveSchema = z
  .object({ ...visit, /** The new start (ISO). */ to: z.string().datetime() })
  .strict();
export type MoveSaveInput = z.infer<typeof moveSaveSchema>;

/**
 * saved = the visit stands at the new time, moved just now or before: its day and „10:00“ on the salon's clock; changed =
 * as above; taken = the new time cannot be had, the visit stands where it stood; failed = nothing was written, try again.
 */
export type MoveSaveAnswer =
  | { code: "saved"; date: string; time: string }
  | { code: "changed" | "taken" | "failed" };
