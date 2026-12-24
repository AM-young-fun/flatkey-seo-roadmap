import { prisma } from "../prisma";
import { batchSchema,batchDigest,advanceBatch,saveArgs,type BatchRecord } from "../seo-batch";
const kind="SEO_BROWSER_RESEARCH_V1";
const siteDomain="flatkey.ai";
const key=(day:string,rev:number)=>kind+":"+day+":"+String(rev).padStart(10,"0");
export async function readBatch(day:string):Promise<BatchRecord|null>{
  const row=await prisma.seoReportVersion.findFirst({where:{kind,siteDomain,periodStart:new Date(day)},orderBy:{id:"desc"},select:{id:true,payload:true}});
  if(!row)return null;
  const revision=Number(row.id.split(":").pop());
  const report=batchSchema.parse(row.payload);
  if(report.day!==day||!Number.isSafeInteger(revision)||revision<1||row.id!==key(day,revision))throw Error("invalid_record");
  return {report,revision,digest:batchDigest(report)};
}
export async function saveBatch(input:unknown){
  const args=saveArgs.parse(input),day=args.report.day,previous=await readBatch(day);
  const next=advanceBatch(previous,args);
  if(next!==previous){
    // A fixed id per day and revision is the compare-and-set fence. No overwrites.
    await prisma.seoReportVersion.createMany({data:[{id:key(day,next.revision),kind,siteDomain,
      periodStart:new Date(day),periodEnd:new Date(day),payload:next.report}],skipDuplicates:true});
  }
  const stored=await readBatch(day);
  if(stored?.digest!==next.digest||stored.revision!==next.revision)throw Error("revision_conflict");
  return {day,revision:stored.revision,digest:stored.digest,releaseAllowed:false};
}
