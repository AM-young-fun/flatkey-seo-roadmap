import type { Prisma } from "@prisma/client";
import { prisma } from "../prisma";
import { advanceColdLibrary, coldInput, coldRecord } from "../cold-library";

const siteDomain="flatkey.ai",kind="SEO_COLD_LIBRARY_V1";
const key=(revision:number)=>kind+":"+String(revision).padStart(12,"0");

export async function readColdLibrary(db:Prisma.TransactionClient=prisma) {
  const latest=await db.seoReportVersion.findFirst({where:{siteDomain,kind},orderBy:{id:"desc"},
    select:{id:true,payload:true}});
  if(!latest)return null;
  const value=coldRecord.parse(latest.payload);
  if(latest.id!==key(value.revision))throw Error("invalid_cold_version");
  return value;
}

export async function lockColdLibrary(tx: Prisma.TransactionClient) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('seo-cold-library-v1'))`;
}

export async function appendColdLibrary(input:unknown) {
  const data=coldInput.parse(input);
  return prisma.$transaction(async tx=>{
    await lockColdLibrary(tx);
    const old=await readColdLibrary(tx);
    const next=advanceColdLibrary(old,data);
    if(next===old)return old;
    const date=new Date(next.report.asOf.slice(0,10));
    await tx.seoReportVersion.create({data:{siteDomain,kind,id:key(next.revision),
      periodStart:date,periodEnd:date,payload:next}});
    return next;
  },{maxWait:10000,timeout:30000});
}
