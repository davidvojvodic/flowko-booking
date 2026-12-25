// Flowko U41: cancelling without the e-mail: what the form at /<business>/odpoved sends and the only answers it gets.
// The form and the request check the same rules. Client-safe.
import { z } from "zod";
import { MEMBER_NAME_MAX, memberNameProblem } from "./memberName";
import { localDateSchema } from "./roster";

/** A person's name: as every name in the app, and no web address, because it stands in the salon's mail. */
export const cancelNameSchema = z
  .string()
  .trim()
  .max(MEMBER_NAME_MAX)
  .refine((name) => memberNameProblem(name) === null && !/[/\\]|www\./i.test(name));

export const cancelEmailSchema = z.string().trim().email().max(254);

/** POST /api/flowko/odpoved */
export const cancelFormSchema = z
  .object({
    slug: z.string().min(1).max(100),
    name: cancelNameSchema,
    email: cancelEmailSchema,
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
