// Flowko U27: strict input shapes for viewer.flowko.bookings.*. The services trust input shape, so every schema pins it
// exactly. Opening hours, roster, notice and fit rules stay in the services; the actor is always ctx.user.id.
import { localDateSchema } from "@calcom/lib/flowkoBusiness";
import { CUSTOMER_SEARCH_MAX } from "@calcom/lib/flowkoBusiness/customerSearch";
import { z } from "zod";

const MAX_INT4 = 2147483647;
const idSchema = z.number().int().positive().max(MAX_INT4);
const serviceIdsSchema = z.array(idSchema).min(1).max(5);
// UTC ISO instant ("...Z", the client sends toISOString()); an offset or a local "2026-11-16 09:00" is refused.
const startSchema = z.string().datetime();
const actorMemberIdSchema = idSchema.nullish();

// Flowko U32a: for a new visit its services, for a move the booking alone (its services may be gone by now).
export const ZFreeStartsInput = z.union([
  z.object({ date: localDateSchema, serviceIds: serviceIdsSchema }).strict(),
  z.object({ date: localDateSchema, movingBookingId: idSchema }).strict(),
]);
export type TFreeStartsInput = z.infer<typeof ZFreeStartsInput>;

export const ZCreateBookingInput = z
  .object({
    workerMemberId: idSchema,
    serviceIds: serviceIdsSchema,
    start: startSchema,
    customer: z
      .object({
        // Flowko U28 (R17): early 400 instead of a lookup first
        name: z.string().max(80),
        email: z.string().max(254).nullish(),
        phone: z.string().max(32).nullish(),
        // Flowko U32b: a name only; the service refuses it beside a phone or an e-mail.
        noContact: z.literal(true).optional(),
      })
      .strict(),
    confirmOverride: z.boolean().default(false),
    actorMemberId: actorMemberIdSchema,
    // Flowko U32b: copied from the paper notebook, so no mail goes out now.
    copied: z.literal(true).optional(),
  })
  .strict();
export type TCreateBookingInput = z.infer<typeof ZCreateBookingInput>;

export const ZCancelBookingInput = z
  .object({
    bookingId: idSchema,
    reason: z.string().max(500).nullish(),
    actorMemberId: actorMemberIdSchema,
    // Flowko U29e: E6, R10 — „Prestavi k drugemu delavcu“: the new worker; the service checks role and target.
    handoverToMemberId: idSchema.optional(),
  })
  .strict();
export type TCancelBookingInput = z.infer<typeof ZCancelBookingInput>;

export const ZMoveBookingInput = z
  .object({
    bookingId: idSchema,
    start: startSchema,
    confirmOverride: z.boolean().default(false),
    actorMemberId: actorMemberIdSchema,
  })
  .strict();
export type TMoveBookingInput = z.infer<typeof ZMoveBookingInput>;

// Flowko U28: the desk's reads and its no-show write. Dates are real calendar dates (localDateSchema); the week must
// start on a Monday, which the service checks (bad_roster).
export const ZDayInput = z.object({ date: localDateSchema }).strict();
export type TDayInput = z.infer<typeof ZDayInput>;

export const ZWeekInput = z.object({ weekStart: localDateSchema, memberId: idSchema }).strict();
export type TWeekInput = z.infer<typeof ZWeekInput>;

export const ZCustomersInput = z.object({ query: z.string().trim().min(1).max(80) }).strict();
export type TCustomersInput = z.infer<typeof ZCustomersInput>;

// Flowko U35: a text too short to search is answered with nobody, not refused.
export const ZCustomerVisitsInput = z
  .object({ query: z.string().trim().min(1).max(CUSTOMER_SEARCH_MAX) })
  .strict();
export type TCustomerVisitsInput = z.infer<typeof ZCustomerVisitsInput>;

// Flowko U35: the customer is named by one of their appointments, so no name or phone travels here. `after` comes from
// the answer before it.
export const ZPastVisitsInput = z
  .object({
    bookingId: idSchema,
    after: z.object({ start: startSchema, bookingId: idSchema, endedBy: startSchema }).strict().optional(),
  })
  .strict();
export type TPastVisitsInput = z.infer<typeof ZPastVisitsInput>;

export const ZNoShowInput = z
  .object({ bookingId: idSchema, noShow: z.boolean(), actorMemberId: actorMemberIdSchema })
  .strict();
export type TNoShowInput = z.infer<typeof ZNoShowInput>;

// Flowko U32d: the customer's details to change (the caps of `create`): one left out stays as stored, null or an empty
// contact is removed.
export const ZCorrectInput = z
  .object({
    bookingId: idSchema,
    customer: z
      .object({
        name: z.string().max(80).optional(),
        email: z.string().max(254).nullish(),
        phone: z.string().max(32).nullish(),
      })
      .strict(),
    actorMemberId: actorMemberIdSchema,
  })
  .strict();
export type TCorrectInput = z.infer<typeof ZCorrectInput>;
