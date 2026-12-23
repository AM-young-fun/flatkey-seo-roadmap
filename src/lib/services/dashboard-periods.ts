import {readFile} from "node:fs/promises";
import {join,isAbsolute} from "node:path";
import {readAcquisitionPeriods} from "@/lib/services/seo-acquisition-period";
import {acquisitionPeriodSchema, type AcquisitionPeriod} from "../seo-acquisition-period";
import type {DateRange} from "../seo-date-range";

export async function dashboardPeriods(local:boolean,ranges:DateRange[]):Promise<AcquisitionPeriod[]> {
  if(!ranges.length)return [];
  if(!local){
    const results=await Promise.allSettled(ranges.map(readAcquisitionPeriods));
    return results.flatMap(result=>result.status==="fulfilled"?result.value:[]);
  }
  const dir=process.env.SEO_WORKFLOW_PREVIEW_DIR||join(process.cwd(),".local","seo-workflow");
  if(!isAbsolute(dir))throw Error("invalid_preview");
  const raw=await readFile(join(dir,"acquisition-periods.json"),"utf8").catch((e:NodeJS.ErrnoException)=>{
    if(e.code==="ENOENT")return "[]";
    throw e;
  });
  const rows=acquisitionPeriodSchema.array().parse(JSON.parse(raw));
  return rows.filter(row=>ranges.some(range=>row.start===range.start&&row.end===range.end));
}
