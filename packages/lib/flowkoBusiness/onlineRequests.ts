// Flowko U41: what the booking page of a team asks while a customer chooses a person and a time, and everything it is
// answered. `code` says what happened, in the same field as the refusals of the frame (publicRequest.ts). Client-safe.
import { z } from "zod";
import { ONLINE_SERVICES_MAX } from "./online";
import { localDateSchema } from "./roster";

const MAX_INT4 = 2_147_483_647;
const idSchema = z.number().int().positive().max(MAX_INT4);
const choice = {
  slug: z.string().min(1).max(100),
  serviceIds: z
    .array(idSchema)
    .min(1)
    .max(ONLINE_SERVICES_MAX)
    .refine((ids) => new Set(ids).size === ids.length),
};

/** After the services: POST /api/flowko/rezervacija/pregled. */
export const onlineOverviewSchema = z.object(choice).strict();
export type OnlineOverviewInput = z.infer<typeof onlineOverviewSchema>;

/** After a day is tapped: POST /api/flowko/rezervacija/dan. `workerId` null = „Kdorkoli“. */
export const onlineDaySchema = z
  .object({ ...choice, workerId: idSchema.nullable(), date: localDateSchema })
  .strict();
export type OnlineDayInput = z.infer<typeof onlineDaySchema>;

/**
 * off = the page is switched off or gone; changed = a chosen service or worker is not offered any more, so the list has
 * to be loaded again; failed = the times did not load, which never means that nothing is free.
 */
export type OnlineTimesRefusal = { code: "off" | "changed" | "failed" };

export type OnlineOverviewWorker = {
  id: number;
  name: string;
  /** The first free time (ISO), null = none within the horizon. */
  firstStart: string | null;
  /** The days with a free time, "YYYY-MM-DD" in the salon's time zone. */
  dates: string[];
};
/** Workers in calendar order. Someone whose times could not be read is not among them, and nothing says so. */
export type OnlineOverviewAnswer =
  | {
      code: "ok";
      timeZone: string;
      horizonDays: number;
      firstDate: string;
      lastDate: string;
      workers: OnlineOverviewWorker[];
    }
  | OnlineTimesRefusal;

/** The starts of the day (ISO), each once, for the worker or for „Kdorkoli“. */
export type OnlineDayAnswer = { code: "ok"; timeZone: string; starts: string[] } | OnlineTimesRefusal;
