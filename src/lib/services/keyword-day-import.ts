import { isDeepStrictEqual } from "node:util";
import { KIND, validateDay } from "../../../scripts/lib/keyword-day.cjs";
import { prisma } from "../prisma";

type StoredDay = {kind:string;date:string;observedAt:Date;complete:boolean;payload:string};

// Keep fractional positions in JSON text across the database client boundary.
// Converting through the ORM's JSON numbers can change a final decimal digit.
export async function readKeywordDay(date:string) {
  const rows = await prisma.$queryRaw<StoredDay[]>`
    SELECT kind, date, "observedAt", complete, payload::text AS payload
    FROM "SeoAnalyticsDay" WHERE kind = ${KIND} AND date = ${date}
  `;
  return rows.map(row => ({...row,payload:JSON.parse(row.payload) as unknown}));
}

// Used only after the existing private analytics importer has checked the
// dedicated credential, origin, request size and JSON syntax. No overwrites.
export async function importKeywordDay(input: unknown, headers: HeadersInit) {
  let day;
  try { day=validateDay(input); }
  catch { return Response.json({message:"词库数据的日期、范围或明细不完整。"}, {status:400,headers}); }
  const key={kind:KIND,date:day.date};
  const changed=await prisma.$executeRaw`
    INSERT INTO "SeoAnalyticsDay" (kind, date, "observedAt", complete, payload)
    VALUES (${KIND}, ${day.date}, ${day.observedAt}::timestamptz AT TIME ZONE 'UTC', true, ${JSON.stringify(day)}::jsonb)
    ON CONFLICT (kind, date) DO NOTHING
  `;
  const [existing]=await readKeywordDay(day.date);
  if (!existing) throw Error("keyword_day_readback_failed");
  if (!existing.complete || !isDeepStrictEqual(existing.payload,day))
    return Response.json({message:"当天已有不同的定稿记录，已保留原版。"}, {status:409,headers});
  return Response.json({...key,stored:changed===1,verified:true,complete:true,
    propertyRows:day.byProperty.rows.length,pageRows:day.byPage.rows.length}, {headers});
}
