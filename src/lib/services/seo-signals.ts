import { prisma } from "../prisma";
import { shiftDay } from "../seo-date-range";
import { advanceSignal, saveSignalArgs, signalDigest, signalSchema, type Signal, type SignalRecord } from "../seo-signals";

const siteDomain="flatkey.ai";
type Channel=Signal["channel"];
const kind=(channel:Channel)=>"SEO_OVERVIEW_V1_"+channel.toUpperCase();
const key=(r:Signal,revision:number)=>[kind(r.channel),r.day,String(revision).padStart(10,"0")].join(":");

export async function readSignal(day:string,channel:Channel,lookback=0):Promise<SignalRecord|null>{
  const row=await prisma.seoReportVersion.findFirst({
    where:{siteDomain,kind:kind(channel),periodStart:{gte:new Date(shiftDay(day,-lookback)),lte:new Date(day)}},
    orderBy:{id:"desc"},select:{id:true,payload:true}
  });
  if(!row)return null;
  const report=signalSchema.parse(row.payload);
  const revision=Number(row.id.split(":").pop());
  if(report.day>day||report.day<shiftDay(day,-lookback)||report.channel!==channel||
    !Number.isSafeInteger(revision)||revision<1||row.id!==key(report,revision))throw Error("invalid_record");
  return {report,revision,digest:signalDigest(report)};
}

export async function saveSignal(input:unknown){
  const args=saveSignalArgs.parse(input);
  const {report}=args;
  const {day,channel}=report;
  const previous=await readSignal(day,channel);
  const next=advanceSignal(previous,args);
  if(next!==previous){
    // Appending one revision per channel and day prevents stale or concurrent overwrites.
    await prisma.seoReportVersion.createMany({data:[{
      id:key(report,next.revision),siteDomain,kind:kind(channel),periodStart:new Date(day),
      periodEnd:new Date(day),payload:next.report
    }],skipDuplicates:true});
  }
  const stored=await readSignal(day,channel);
  if(stored?.revision!==next.revision||stored.digest!==next.digest)throw Error("revision_conflict");
  return {day,channel,revision:stored.revision,digest:stored.digest,releaseAllowed:false};
}
