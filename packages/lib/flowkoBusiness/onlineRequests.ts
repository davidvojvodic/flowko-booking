// Flowko U41: what the booking page of a team asks while a customer chooses a person and a time and books, and
// everything it is answered. `code` says what happened, in the same field as the refusals of the frame
// (publicRequest.ts). Client-safe.
import { z } from "zod";
import { type MemberNameProblem, memberNameProblem } from "./memberName";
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

/** A title, not the first half of a web address: „dr.Ana“. A single letter is an initial: „J.Novak“. */
const TITLES = ["dr", "mag", "prof", "doc", "ing", "inž", "dipl", "spec", "univ", "med", "sv", "st", "ml"];
const DOTTED_RE = /([^\s./@]+)\.([a-zčšž]{2,})(\/)?/gi;

function holdsWebAddress(name: string): boolean {
  if (/:\/\/|www\./i.test(name)) return true;
  let found = false;
  name.replace(DOTTED_RE, (whole, before: string, _after: string, slash: string | undefined) => {
    if (slash || (before.length > 1 && !TITLES.includes(before.toLowerCase()))) found = true;
    return whole;
  });
  return found;
}

/**
 * The problem of a customer's name, or null: the rule for every name in the app, and no web address, because the name
 * stands in the confirmation. The form asks this too, so both say the same.
 */
export function onlineNameProblem(raw: string): MemberNameProblem | "address" | null {
  return memberNameProblem(raw) ?? (holdsWebAddress(raw) ? "address" : null);
}

/** „Rezerviraj termin“: POST /api/flowko/rezervacija/termin. */
export const onlineSaveSchema = z
  .object({
    ...choice,
    /** null = „Kdorkoli“. */
    workerId: idSchema.nullable(),
    /** A start as the day's answer gave it. */
    start: z.string().datetime(),
    /** What the customer saw: the length and the total of the whole visit (null = no total was shown). */
    minutes: z.number().int().positive(),
    priceCents: z.number().int().min(0).max(MAX_INT4).nullable(),
    /**
     * Made anew whenever the choice (services, worker, start) changes, and kept while the same one is sent again: a
     * repeat then gives the answer of the first time.
     */
    formKey: z.string().uuid(),
    name: z
      .string()
      .max(200)
      .refine((name) => onlineNameProblem(name) === null),
    /** Both are checked again as everywhere in the app (customer.ts). */
    phone: z.string().trim().min(1).max(40),
    email: z.string().trim().email().max(254),
    /** Hidden on the page, so a person leaves it empty. */
    website: z.string().max(1000),
  })
  .strict();
export type OnlineSaveInput = z.infer<typeof onlineSaveSchema>;

/**
 * taken = nobody has that time any more; changed = the offer is not the one the customer saw; limit = already 3
 * upcoming visits; off = the page is switched off; failed = it did not work, try again (the same form key); notNow =
 * not possible right now, call. In all of them nothing is saved.
 */
export type OnlineSaveRefusal = { code: "taken" | "changed" | "limit" | "off" | "failed" | "notNow" };
export type OnlineSaved = {
  code: "saved";
  timeZone: string;
  /** The visit's day in the salon's time zone, "YYYY-MM-DD". */
  date: string;
  start: string;
  end: string;
  services: string[];
  /** Who it is with, also after „Kdorkoli“. */
  worker: string;
};
export type OnlineSaveAnswer = OnlineSaved | OnlineSaveRefusal;
