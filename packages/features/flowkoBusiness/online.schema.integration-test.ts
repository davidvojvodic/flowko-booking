// @vitest-environment node
// Flowko U41: what online booking stores (migration 20261225180000_flowko_online_booking) on a real database
// (prismock ignores CHECKs, unique keys and foreign-key actions). Proves: rows that name none of the new columns, as
// the version before writes them, are closed: page off, service closed; rows from before the migration are closed too
// and otherwise unchanged; the database takes only the choices of the settings page; one online visit per booking and
// per form key, gone with the booking; the table has no column for a name, phone or e-mail. Runs only with
// VITEST_MODE=integration against the throwaway DB.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import prisma from "@calcom/prisma";
import { beforeAll, describe, expect, it } from "vitest";

const RUN = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const MIGRATION = "20261225180000_flowko_online_booking";

let seq = 0;

async function newBooking(): Promise<number> {
  seq += 1;
  const booking = await prisma.booking.create({
    data: {
      uid: `online-${seq}-${RUN}`,
      title: "Visit",
      startTime: new Date("2027-01-15T12:00:00Z"),
      endTime: new Date("2027-01-15T12:45:00Z"),
    },
    select: { id: true },
  });
  return booking.id;
}

describe("U41 online booking on a real database", () => {
  let businessId: number;

  beforeAll(async () => {
    const rows = await prisma.$queryRaw<{ id: number }[]>`
      INSERT INTO "FlowkoBusiness" ("name", "slug", "openingHours", "updatedAt")
      VALUES ('Salon online', ${`online-${RUN}`}, '{}'::jsonb, now())
      RETURNING "id"`;
    businessId = rows[0].id;
  });

  it("the migration is the 603rd and is applied", async () => {
    const rows = await prisma.$queryRaw<{ n: bigint; applied: bigint }[]>`
      SELECT count(*) AS n,
        count(*) FILTER (WHERE "migration_name" = ${MIGRATION}
          AND "finished_at" IS NOT NULL AND "rolled_back_at" IS NULL) AS applied
      FROM "_prisma_migrations"`;
    expect(Number(rows[0].n)).toBe(603);
    expect(Number(rows[0].applied)).toBe(1);
  });

  it("a business that names no new column: page off, 2 hours, 60 days, e-mail on, no privacy notice", async () => {
    const business = await prisma.flowkoBusiness.findUniqueOrThrow({
      where: { id: businessId },
      select: {
        onlinePageOn: true,
        onlineNoticeMinutes: true,
        onlineHorizonDays: true,
        onlineVisitEmail: true,
        privacyNoticeUrl: true,
        privacyNoticeText: true,
        selfCancelHours: true,
      },
    });
    expect(business).toEqual({
      onlinePageOn: false,
      onlineNoticeMinutes: 120,
      onlineHorizonDays: 60,
      onlineVisitEmail: true,
      privacyNoticeUrl: null,
      privacyNoticeText: null,
      selfCancelHours: 24,
    });
  });

  it("a service and a worker as the version before writes them: the service is closed online, the worker is not", async () => {
    // Every column the version before knows and sends, and none of the new ones.
    const services = await prisma.$queryRaw<{ openOnline: boolean; onlineBookable: boolean }[]>`
      INSERT INTO "FlowkoService"
        ("businessId", "name", "category", "steps", "priceCents", "position", "createdAt", "updatedAt")
      VALUES (${businessId}, 'Older version', NULL, '[]'::jsonb, 2500, 0, now(), now())
      RETURNING "openOnline", "onlineBookable"`;
    expect(services).toEqual([{ openOnline: false, onlineBookable: true }]);
    const members = await prisma.$queryRaw<{ online: boolean }[]>`
      INSERT INTO "FlowkoBusinessMember" ("businessId", "role", "displayName", "updatedAt")
      VALUES (${businessId}, 'STAFF'::"FlowkoBusinessRole", 'Older version', now())
      RETURNING "online"`;
    expect(members).toEqual([{ online: true }]);
  });

  it("rows from before the migration are closed and otherwise unchanged", async () => {
    // The tables as they were, in a schema of their own, then the real migration file on them.
    const schema = `u41_${RUN}`;
    const tables = ["FlowkoBusiness", "FlowkoBusinessMember", "FlowkoService", "Booking"];
    const sql = readFileSync(
      path.join(__dirname, "../../prisma/migrations", MIGRATION, "migration.sql"),
      "utf8"
    ).replaceAll('"public".', `"${schema}".`);
    const statements = sql
      .split("\n")
      .filter((line) => !line.startsWith("--"))
      .join("\n")
      .split(/;\s*(?:\n|$)/)
      .filter((statement) => statement.trim() !== "");
    const before = await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
      for (const table of tables) {
        await tx.$executeRawUnsafe(
          `CREATE TABLE "${schema}"."${table}" (LIKE "public"."${table}" INCLUDING ALL)`
        );
      }
      await tx.$executeRawUnsafe(
        `ALTER TABLE "${schema}"."FlowkoBusiness" DROP COLUMN "onlinePageOn", DROP COLUMN "onlineNoticeMinutes",
         DROP COLUMN "onlineHorizonDays", DROP COLUMN "onlineVisitEmail", DROP COLUMN "privacyNoticeUrl",
         DROP COLUMN "privacyNoticeText"`
      );
      await tx.$executeRawUnsafe(`ALTER TABLE "${schema}"."FlowkoBusinessMember" DROP COLUMN "online"`);
      await tx.$executeRawUnsafe(`ALTER TABLE "${schema}"."FlowkoService" DROP COLUMN "openOnline"`);
      await tx.$executeRawUnsafe(
        `INSERT INTO "${schema}"."FlowkoBusiness" ("name", "slug", "openingHours", "selfCancelHours", "updatedAt")
         VALUES ('Existing', 'existing', '{}'::jsonb, 0, now())`
      );
      await tx.$executeRawUnsafe(
        `INSERT INTO "${schema}"."FlowkoService" ("businessId", "name", "steps", "onlineBookable", "updatedAt")
         SELECT "id", n, '[]'::jsonb, true, now() FROM "${schema}"."FlowkoBusiness", unnest(ARRAY['A', 'B']) AS n`
      );
      const rows = await tx.$queryRawUnsafe<{ row: Record<string, unknown> }[]>(
        `SELECT to_jsonb(b) AS row FROM "${schema}"."FlowkoBusiness" b`
      );
      for (const statement of statements) await tx.$executeRawUnsafe(statement);
      return rows[0].row;
    });
    try {
      const services = await prisma.$queryRawUnsafe<{ openOnline: boolean }[]>(
        `SELECT "openOnline" FROM "${schema}"."FlowkoService"`
      );
      expect(services).toEqual([{ openOnline: false }, { openOnline: false }]);
      const after = await prisma.$queryRawUnsafe<{ row: Record<string, unknown> }[]>(
        `SELECT to_jsonb(b) AS row FROM "${schema}"."FlowkoBusiness" b`
      );
      expect(after[0].row).toEqual({
        ...before,
        onlinePageOn: false,
        onlineNoticeMinutes: 120,
        onlineHorizonDays: 60,
        onlineVisitEmail: true,
        privacyNoticeUrl: null,
        privacyNoticeText: null,
      });
    } finally {
      await prisma.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`);
    }
  });

  const set = (data: Parameters<typeof prisma.flowkoBusiness.update>[0]["data"]) =>
    prisma.flowkoBusiness.update({ where: { id: businessId }, data, select: { id: true } });

  it("takes the notices and horizons of the settings page and no other", async () => {
    for (const onlineNoticeMinutes of [60, 240, 1440, 120]) await set({ onlineNoticeMinutes });
    for (const onlineHorizonDays of [14, 30, 90, 60]) await set({ onlineHorizonDays });
    for (const onlineNoticeMinutes of [0, 30, 180, 2880]) {
      await expect(set({ onlineNoticeMinutes })).rejects.toThrow(/FlowkoBusiness_onlineNoticeMinutes_choice/);
    }
    for (const onlineHorizonDays of [0, 7, 61, 365]) {
      await expect(set({ onlineHorizonDays })).rejects.toThrow(/FlowkoBusiness_onlineHorizonDays_choice/);
    }
  });

  it("takes a privacy notice as an https link or as a text of up to 20,000 characters, never both", async () => {
    await set({ privacyNoticeUrl: "https://salon.example/zasebnost" });
    await expect(set({ privacyNoticeText: "Besedilo" })).rejects.toThrow(/FlowkoBusiness_privacyNotice_one/);
    await set({ privacyNoticeUrl: null, privacyNoticeText: "č".repeat(20_000) });
    await expect(set({ privacyNoticeText: "č".repeat(20_001) })).rejects.toThrow(
      /FlowkoBusiness_privacyNoticeText_length/
    );
    await expect(set({ privacyNoticeText: "" })).rejects.toThrow(/FlowkoBusiness_privacyNoticeText_length/);
    for (const privacyNoticeUrl of ["http://salon.example", "javascript:alert(1)", "salon.example", ""]) {
      await expect(set({ privacyNoticeText: null, privacyNoticeUrl })).rejects.toThrow(
        /FlowkoBusiness_privacyNoticeUrl_https/
      );
    }
    await set({ privacyNoticeUrl: null, privacyNoticeText: null });
  });

  describe("the online visit", () => {
    const visit = (
      bookingId: number,
      formKey: string = randomUUID(),
      totalPriceCents: number | null = 2500
    ) => prisma.flowkoOnlineVisit.create({ data: { bookingId, businessId, formKey, totalPriceCents } });

    it("one per booking and one per form key, with or without a price", async () => {
      const [first, second] = [await newBooking(), await newBooking()];
      const formKey = randomUUID();
      await expect(visit(first, formKey)).resolves.toMatchObject({ totalPriceCents: 2500 });
      await expect(visit(second, formKey)).rejects.toMatchObject({ code: "P2002" });
      await expect(visit(first)).rejects.toMatchObject({ code: "P2002" });
      await expect(visit(second, randomUUID(), null)).resolves.toMatchObject({ totalPriceCents: null });
    });

    it("refuses a form key that is no key and a negative price", async () => {
      const bookingId = await newBooking();
      await expect(visit(bookingId, "Katja Bizjak")).rejects.toThrow(/FlowkoOnlineVisit_formKey_uuid/);
      await expect(visit(bookingId, randomUUID(), -1)).rejects.toThrow(/FlowkoOnlineVisit_totalPriceCents/);
    });

    it("goes with its booking", async () => {
      const bookingId = await newBooking();
      const { id } = await visit(bookingId);
      await prisma.booking.delete({ where: { id: bookingId } });
      await expect(prisma.flowkoOnlineVisit.findUnique({ where: { id } })).resolves.toBeNull();
    });

    it("has no other columns than these: no name, phone or e-mail", async () => {
      const columns = await prisma.$queryRaw<{ name: string }[]>`
        SELECT column_name::text AS name FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'FlowkoOnlineVisit'`;
      expect(columns.map((column) => column.name).sort()).toEqual([
        "bookingId",
        "businessId",
        "createdAt",
        "formKey",
        "id",
        "totalPriceCents",
      ]);
    });
  });
});
