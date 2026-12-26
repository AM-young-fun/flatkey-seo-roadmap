import { Prisma } from "@prisma/client";
import type { PrismaClient } from "@prisma/client";

type Database = Pick<PrismaClient, "$queryRaw" | "$executeRaw">;
type Day = { kind: string; date: string; observedAt: Date; complete: boolean; payload: unknown };
type Event = { requestId: string; requestHash: string; recordKey: string; kind: string; version: number; createdAt: Date; payload: unknown };
// JSON values must cross the database driver as text. Passing a JSON object
// through its numeric serializer can change the last bit of an IEEE-754 value.
export async function readExactAnalytics(db: Database, kind: string, date: string): Promise<Day | null> {
  const rows = await db.$queryRaw<Array<Omit<Day, "payload"> & { payloadText: string }>>(Prisma.sql`
    SELECT kind, date, "observedAt", complete, payload::text AS "payloadText"
    FROM "SeoAnalyticsDay" WHERE kind=${kind} AND date=${date}`);
  if (!rows[0]) return null;
  const { payloadText, ...row } = rows[0];
  return { ...row, payload: JSON.parse(payloadText) };
}
export async function readExactAudit(db: Database, requestId: string): Promise<Event | null> {
  const rows = await db.$queryRaw<Array<Omit<Event, "payload"> & { payloadText: string }>>(Prisma.sql`
    SELECT "requestId", "requestHash", "recordKey", kind, version, "createdAt", payload::text AS "payloadText"
    FROM "SeoWorkflowEvent" WHERE "requestId"=${requestId}`);
  if (!rows[0]) return null;
  const { payloadText, ...row } = rows[0];
  return { ...row, payload: JSON.parse(payloadText) };
}
export async function writeExactAnalytics(db: Database, row: Day, create: boolean) {
  return create ? db.$executeRaw(Prisma.sql`
    INSERT INTO "SeoAnalyticsDay" (kind,date,"observedAt",complete,payload)
    VALUES (${row.kind},${row.date},${row.observedAt},${row.complete},${JSON.stringify(row.payload)}::jsonb)
    ON CONFLICT (kind,date) DO NOTHING`) : db.$executeRaw(Prisma.sql`
    UPDATE "SeoAnalyticsDay" SET complete=${row.complete},"observedAt"=${row.observedAt},payload=${JSON.stringify(row.payload)}::jsonb
    WHERE kind=${row.kind} AND date=${row.date}`);
}
export async function writeExactAudit(db: Database, event: Omit<Event, "createdAt">) {
  await db.$executeRaw(Prisma.sql`
    INSERT INTO "SeoWorkflowEvent" ("requestId","requestHash","recordKey",kind,version,payload)
    VALUES (${event.requestId},${event.requestHash},${event.recordKey},${event.kind},${event.version},${JSON.stringify(event.payload)}::jsonb)`);
  return readExactAudit(db, event.requestId);
}
