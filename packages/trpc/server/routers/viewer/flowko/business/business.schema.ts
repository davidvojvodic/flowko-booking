// Flowko U29a: strict input shape of viewer.flowko.business.updateSettings (S2, S14). Shapes and generous size caps
// only, plus the reminder choice (REMINDER_CHOICES): the field rules (name, phone, address, e-mail, opening hours,
// slot grid) live in businessSettingsSchema, which settings.ts applies, so a refused value answers bad_profile
// rather than a zod message. Slug and time zone are not editable, so they are not keys here. The actor is always
// ctx.user.id.
import { ONLINE_HORIZON_DAYS, ONLINE_NOTICE_MINUTES } from "@calcom/lib/flowkoBusiness/online";
import { CANCEL_HOURS, type CancelHours } from "@calcom/lib/flowkoBusiness/onlineCancel";
import { isReminderChoice } from "@calcom/lib/flowkoBusiness";
import { z } from "zod";

/** Early 400 for an oversized payload; generous so an untrimmed value still reaches the service's rule. */
const TEXT_MAX = 500;
/** Opening intervals per weekday: a cap against junk only; the interval rules are the service's. */
const DAY_ENTRIES_MAX = 24;

const openingEntrySchema = z.object({ from: z.string().max(5), to: z.string().max(5) }).strict();
const openingDaySchema = z.array(openingEntrySchema).max(DAY_ENTRIES_MAX);
const openingHoursShape = z
  .object({
    mon: openingDaySchema,
    tue: openingDaySchema,
    wed: openingDaySchema,
    thu: openingDaySchema,
    fri: openingDaySchema,
    sat: openingDaySchema,
    sun: openingDaySchema,
  })
  .strict();

export const ZUpdateSettingsInput = z
  .object({
    name: z.string().max(TEXT_MAX),
    phone: z.string().max(TEXT_MAX),
    address: z.string().max(TEXT_MAX).nullable(),
    email: z.string().max(TEXT_MAX).nullable(),
    openingHours: openingHoursShape,
    slotGridMinutes: z.number().int(),
    holidaysClosed: z.boolean(),
    reminderOffsets: z.array(z.number().int()).max(2).refine(isReminderChoice),
    sharedDevice: z.boolean(),
    // superjson carries the Date the form loaded (business.settings' updatedAt); an invalid Date is refused.
    expectedUpdatedAt: z.date(),
    confirm: z.boolean().default(false),
  })
  .strict();
export type TUpdateSettingsInput = z.infer<typeof ZUpdateSettingsInput>;

// Flowko U41: the exact input of viewer.flowko.business.updateOnlineSettings; the caps are those of the services router.
// The rules of the privacy notice live in privacyNoticeSchema, which onlineSettings.ts applies (bad_profile); the caps
// here are above them, so spaces and line breaks around a full text still reach that rule.
const MAX_INT4 = 2147483647;
const idSchema = z.number().int().positive().max(MAX_INT4);
export const ZUpdateOnlineSettingsInput = z
  .object({
    on: z.boolean(),
    services: z.array(z.object({ id: idSchema, open: z.boolean() }).strict()).max(500),
    workers: z.array(z.object({ memberId: idSchema, online: z.boolean() }).strict()).max(200),
    visitEmail: z.boolean(),
    privacyNotice: z
      .discriminatedUnion("kind", [
        z.object({ kind: z.literal("link"), url: z.string().max(3_000) }).strict(),
        z.object({ kind: z.literal("text"), text: z.string().max(30_000) }).strict(),
      ])
      .nullable(),
    noticeMinutes: z.number().refine((minutes) => ONLINE_NOTICE_MINUTES.includes(minutes)),
    horizonDays: z.number().refine((days) => ONLINE_HORIZON_DAYS.includes(days)),
    selfCancelHours: z
      .number()
      .refine((hours): hours is CancelHours => CANCEL_HOURS.some((choice) => choice === hours)),
    expectedUpdatedAt: z.date(),
  })
  .strict();
export type TUpdateOnlineSettingsInput = z.infer<typeof ZUpdateOnlineSettingsInput>;
