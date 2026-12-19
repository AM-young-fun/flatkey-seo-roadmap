import { isDeepStrictEqual } from "node:util";
import type { Prisma } from "@prisma/client";
import { KIND, validateDay } from "../../../scripts/lib/keyword-day.cjs";
import { prisma } from "../prisma";

// Used only after the existing private analytics importer has checked the
// dedicated credential, origin, request size and JSON syntax. No overwrites.
export async function importKeywordDay(input: unknown, headers: HeadersInit) {
  let day;
  try { day=validateDay(input); }
  catch { return Response.json({message:"词库数据的日期、范围或明细不完整。"}, {status:400,headers}); }
  const key={kind:KIND,date:day.date};
  const changed=await prisma.seoAnalyticsDay.createMany({
    data:[{...key,observedAt:new Date(day.observedAt),complete:true,payload:day as Prisma.InputJsonValue}],
    skipDuplicates:true,
  });
  const existing=await prisma.seoAnalyticsDay.findUniqueOrThrow({where:{kind_date:key},select:{payload:true,complete:true}});
  if (!existing.complete || !isDeepStrictEqual(existing.payload,day))
    return Response.json({message:"当天已有不同的定稿记录，已保留原版。"}, {status:409,headers});
  return Response.json({...key,stored:changed.count===1,verified:true,complete:true,
    propertyRows:day.byProperty.rows.length,pageRows:day.byPage.rows.length}, {headers});
}
