-- Flowko U41: online booking (Spletne rezervacije). FlowkoBusiness: "onlinePageOn" = the booking page is on,
-- "onlineNoticeMinutes" and "onlineHorizonDays" = how late and how far ahead customers may book, "onlineVisitEmail" =
-- an e-mail to the business at each new online visit, "privacyNoticeUrl" or "privacyNoticeText" = its privacy notice.
-- FlowkoBusinessMember."online" = customers may choose this worker. FlowkoService."openOnline" = customers may book it
-- (the older "onlineBookable" stays unused: it starts as true). FlowkoOnlineVisit = one row per visit a customer made
-- on the booking page; it holds no name, phone or e-mail. The body up to the hand SQL is the offline `prisma migrate
-- diff` output; the CHECKs below it are hand-written (Prisma cannot express them).
-- Additive only: new columns with defaults or NULL and one new table; no existing column or row is changed. The page of
-- every business is off and every service is closed, also for rows written later by a version that does not know the
-- new columns.
-- To remove it, a later migration runs:
--   DROP TABLE "public"."FlowkoOnlineVisit";
--   ALTER TABLE "public"."FlowkoService" DROP COLUMN "openOnline";
--   ALTER TABLE "public"."FlowkoBusinessMember" DROP COLUMN "online";
--   ALTER TABLE "public"."FlowkoBusiness" DROP COLUMN "onlinePageOn", DROP COLUMN "onlineNoticeMinutes",
--     DROP COLUMN "onlineHorizonDays", DROP COLUMN "onlineVisitEmail", DROP COLUMN "privacyNoticeUrl",
--     DROP COLUMN "privacyNoticeText";
-- (the CHECKs go with their columns) and the same change deletes the `// Flowko U41:` blocks and the FlowkoOnlineVisit
-- model from schema.prisma.

-- AlterTable
ALTER TABLE "public"."FlowkoBusiness" ADD COLUMN     "onlineHorizonDays" INTEGER NOT NULL DEFAULT 60,
ADD COLUMN     "onlineNoticeMinutes" INTEGER NOT NULL DEFAULT 120,
ADD COLUMN     "onlinePageOn" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "onlineVisitEmail" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "privacyNoticeText" TEXT,
ADD COLUMN     "privacyNoticeUrl" TEXT;

-- AlterTable
ALTER TABLE "public"."FlowkoBusinessMember" ADD COLUMN     "online" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "public"."FlowkoService" ADD COLUMN     "openOnline" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "public"."FlowkoOnlineVisit" (
    "id" SERIAL NOT NULL,
    "bookingId" INTEGER NOT NULL,
    "businessId" INTEGER NOT NULL,
    "formKey" TEXT NOT NULL,
    "totalPriceCents" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FlowkoOnlineVisit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "FlowkoOnlineVisit_bookingId_key" ON "public"."FlowkoOnlineVisit"("bookingId");

-- CreateIndex
CREATE UNIQUE INDEX "FlowkoOnlineVisit_formKey_key" ON "public"."FlowkoOnlineVisit"("formKey");

-- CreateIndex
CREATE INDEX "FlowkoOnlineVisit_businessId_createdAt_idx" ON "public"."FlowkoOnlineVisit"("businessId", "createdAt");

-- AddForeignKey
ALTER TABLE "public"."FlowkoOnlineVisit" ADD CONSTRAINT "FlowkoOnlineVisit_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "public"."Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."FlowkoOnlineVisit" ADD CONSTRAINT "FlowkoOnlineVisit_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "public"."FlowkoBusiness"("id") ON DELETE CASCADE ON UPDATE CASCADE;



-- AddCheckConstraint: how late customers may book is one of the four choices (1, 2, 4 or 24 hours)
ALTER TABLE "public"."FlowkoBusiness" ADD CONSTRAINT "FlowkoBusiness_onlineNoticeMinutes_choice" CHECK ("onlineNoticeMinutes" IN (60, 120, 240, 1440));

-- AddCheckConstraint: how far ahead customers may book is one of the four choices
ALTER TABLE "public"."FlowkoBusiness" ADD CONSTRAINT "FlowkoBusiness_onlineHorizonDays_choice" CHECK ("onlineHorizonDays" IN (14, 30, 60, 90));

-- AddCheckConstraint: the link to the privacy notice is unset or an https address of at most 2000 characters
ALTER TABLE "public"."FlowkoBusiness" ADD CONSTRAINT "FlowkoBusiness_privacyNoticeUrl_https" CHECK ("privacyNoticeUrl" IS NULL OR ("privacyNoticeUrl" ~ '^https://.' AND char_length("privacyNoticeUrl") <= 2000));

-- AddCheckConstraint: the text of the privacy notice is unset or 1 to 20,000 characters
ALTER TABLE "public"."FlowkoBusiness" ADD CONSTRAINT "FlowkoBusiness_privacyNoticeText_length" CHECK ("privacyNoticeText" IS NULL OR char_length("privacyNoticeText") BETWEEN 1 AND 20000);

-- AddCheckConstraint: the privacy notice is a link or a text, never both
ALTER TABLE "public"."FlowkoBusiness" ADD CONSTRAINT "FlowkoBusiness_privacyNotice_one" CHECK ("privacyNoticeUrl" IS NULL OR "privacyNoticeText" IS NULL);

-- AddCheckConstraint: the key of the form is a lower-case UUID, never anything a customer typed
ALTER TABLE "public"."FlowkoOnlineVisit" ADD CONSTRAINT "FlowkoOnlineVisit_formKey_uuid" CHECK ("formKey" ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$');

-- AddCheckConstraint: the total the customer saw is unset or not negative
ALTER TABLE "public"."FlowkoOnlineVisit" ADD CONSTRAINT "FlowkoOnlineVisit_totalPriceCents_not_negative" CHECK ("totalPriceCents" IS NULL OR "totalPriceCents" >= 0);
