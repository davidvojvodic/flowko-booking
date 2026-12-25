// Flowko U41: cancelling without the e-mail: what the form at /<business>/odpoved sends and the only answers it gets.
// The form itself asks isCancelName and looksLikeEmail (onlineCancel.ts), so no schema library reaches the visitor.
import { z } from "zod";
import { isCancelName } from "./onlineCancel";
import { localDateSchema } from "./roster";

/** POST /api/flowko/odpoved */
export const cancelFormSchema = z
  .object({
    slug: z.string().min(1).max(100),
    name: z.string().trim().max(200).refine(isCancelName),
    email: z.string().trim().email().max(254),
    /** On the salon's clock. */
    date: localDateSchema,
    time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  })
  .strict();
export type CancelFormInput = z.infer<typeof cancelFormSchema>;

/**
 * received = the same whether a visit was found or not, the e-mail tells; past = that time has gone by, which the clock
 * alone decides; off = there is no such page.
 */
export type CancelFormAnswer = { code: "received" | "past" | "off" };
