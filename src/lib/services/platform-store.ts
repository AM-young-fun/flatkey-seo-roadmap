import { createHash } from "node:crypto";
import { gzipSync, gunzipSync } from "node:zlib";
import { z } from "zod";
import type { PrismaClient } from "@prisma/client";
import { parsePlatformPanel, type PlatformKind, type PlatformPanel } from "../platform-snapshot";
import { seoToday, validRange } from "../seo-date-range";
import { WorkflowError } from "../seo-workflow-state";

const kinds = ["competitors", "knowledge", "retirements"] as const;
const sharedFields = ["kind","version","status","checkedAt","sourceDay","issues","stats","releaseAllowed"];
const fields = {
  competitors:new Set([...sharedFields,"sourceHash","sources","opportunities","research"]),
  knowledge:new Set([...sharedFields,"cutoff","final","brand","rules","markets","workflow","brands","reform","browserGsc","browserGa4","browserGscPages","clusterColdStart"]),
  retirements:new Set([...sharedFields,"window","rows","sourceHash","checks","candidates","batchPlan","batchPlans","modelPhases","observationDays","mergeObservations","protected","productionChecks","externalCoverage"]),
};
const prefix = "seo-panels-v3:";
const head = prefix + "active";
const hash = z.string().regex(/^[a-f0-9]{64}$/);
const expected = z.number().int().nonnegative().max(2147483646);
const descriptor = z.object({
  version: z.string().trim().min(1).max(100), status: z.enum(["partial","complete"]),
  checkedAt: z.string().min(10).max(48), sourceDay: z.string().length(10), hash,
}).strict();
const index = z.object({competitors:descriptor, knowledge:descriptor, retirements:descriptor}).strict();
const schema = z.object({
  version:z.literal("platform-v3"), day:z.string().length(10),
  generatedAt:z.string().min(10).max(48), panels:index, failures:z.array(z.unknown()).max(0),
  releaseAllowed:z.literal(false),
}).strict();
const commandSchema = z.discriminatedUnion("action", [
  z.object({ action:z.literal("import"), operationId:z.string().uuid(), expected, archive:z.string().min(1).max(3800000).regex(/^[a-zA-Z0-9+/]+={0,2}$/) }).strict(),
  z.object({ action:z.literal("rollback"), operationId:z.string().uuid(), expected, target:hash }).strict(),
]);
type Manifest = z.infer<typeof schema>;
type Packet = { manifest:Manifest; panels:Record<PlatformKind,PlatformPanel> };
type Pointer = { operationId:string; digest:string; previous:string|null; action:"import"|"rollback"; day:string };
type Database = Pick<PrismaClient,"displaySnapshot"|"$transaction">;
const sha = (data:unknown) => createHash("sha256").update(JSON.stringify(data)).digest("hex");
const id = (m:Manifest) => sha([m.day,...kinds.map(k=>m.panels[k].hash)]);
function reject(code:string, status=400):never { throw new WorkflowError(code,code,status); }

function ensureSafe(value:unknown, depth=0):void {
  if (depth>36) reject("nested_data");
  if (typeof value === "string") {
    if (/\/Users\/|\/home\/[^/ ]+\/|\.local\/|[\w.+-]+@[\w.-]+\.[a-z]{2,}|(?:https?:\/\/)[^/\s]+@|(?:[?&](?:token|signature|secret|key|access_token|api_key)=)|Bearer\s+\S{8,}/i.test(value)) reject("private_field");
  } else if (value && typeof value === "object") {
    for (const [key,child] of Object.entries(value)) {
      if (/^(?:password|secret|private|draft|rawBody|rawData|credentials?|messages?|notes?|session|accessToken|api[-_]?key|authorization|cookie|access[-_]?token|email|user[-_]?id|session[-_]?id|visitor[-_]?id|__proto__|prototype|constructor)$/i.test(key)) reject("private_field");
      if (/^(?:releaseAllowed|publishAllowed|sendAllowed|claimAllowed|writeAllowed|autoImportAllowed)$/i.test(key) && child !== false) reject("permission_change");
      ensureSafe(child,depth+1);
    }
  }
}

// The archive contains the three exact serialized projections, never source files or credentials.
export function decodePanels(bytes:Uint8Array, now=new Date()):Packet {
  let body:unknown;
  try { body=JSON.parse(gunzipSync(bytes,{maxOutputLength:16*1024*1024}).toString("utf8")); }
  catch { return reject("invalid_archive"); }
  const raw=z.object({ manifest:schema, panels:z.object({
    competitors:z.unknown(),knowledge:z.unknown(),retirements:z.unknown(),
  }).strict() }).strict().parse(body);
  const m=raw.manifest;
  const generated=Date.parse(m.generatedAt);
  if (!validRange({start:m.day,end:seoToday(now)}) || !Number.isFinite(generated) ||
      generated>now.getTime()+60000 || seoToday(new Date(generated))<m.day) reject("invalid_day");
  ensureSafe(raw);
  const panels={} as Packet["panels"];
  for (const kind of kinds) {
    const p=parsePlatformPanel(raw.panels[kind],kind,Math.min(generated,now.getTime())), d=m.panels[kind];
    const checked=Date.parse(d.checkedAt);
    if (!p || Object.keys(p).some(key=>!fields[kind].has(key)) || p.version!==d.version || p.status!==d.status || p.sourceDay!==d.sourceDay ||
        p.checkedAt!==d.checkedAt || !Number.isFinite(checked) || checked>generated+60000 ||
        !validRange({start:d.sourceDay,end:m.day}) || (d.status==="complete" && d.sourceDay!==m.day) ||
        !p.stats || typeof p.stats!=="object" || Array.isArray(p.stats) ||
        (kind==="retirements" && !Array.isArray(p.rows)) ||
        (kind==="knowledge" && !Array.isArray(p.markets)) ||
        (kind==="competitors" && (!Array.isArray(p.sources)||!Array.isArray(p.opportunities))) ||
        sha(p)!==d.hash) reject("snapshot_mismatch");
    panels[kind]=p;
  }
  return {manifest:m,panels};
}

async function readPacket(db:Pick<Database,"displaySnapshot">,digest:string) {
  const row=await db.displaySnapshot.findUnique({where:{key:prefix+digest},select:{body:true}});
  if(!row?.body) return reject("snapshot_missing",503);
  const packet=decodePanels(row.body);
  if(id(packet.manifest)!==digest) return reject("snapshot_integrity",503);
  return packet;
}

export async function snapshotPointer(db:Pick<Database,"displaySnapshot">) {
  const row=await db.displaySnapshot.findUnique({where:{key:head},select:{revision:true,body:true}});
  if(!row) return null;
  if(!row.body) return reject("pointer_invalid",503);
  const pointer=z.object({operationId:z.string().uuid(),digest:hash,previous:hash.nullable(),action:z.enum(["import","rollback"]),day:z.string()})
    .strict().parse(JSON.parse(Buffer.from(row.body).toString("utf8")));
  return {revision:row.revision,...pointer};
}

export async function currentPanels(db:Pick<Database,"displaySnapshot">) {
  const pointer=await snapshotPointer(db);
  if(!pointer)return null;
  const packet=await readPacket(db,pointer.digest);
  if(pointer.day!==packet.manifest.day) return reject("pointer_invalid",503);
  return {...pointer,...packet};
}

export async function snapshotReceipt(db:Pick<Database,"displaySnapshot">) {
  const current=await currentPanels(db);
  if (!current) return {revision:0,digest:null,previous:null,releaseAllowed:false};
  const {revision,digest,previous,action,operationId,manifest}=current;
  return {revision,digest,previous,action,operationId,day:manifest.day,panels:manifest.panels,releaseAllowed:false};
}

// Immutable versions + a single compare-and-swap pointer. No scheduler and no public route mutations.
export async function changeSnapshot(db:Database, input:unknown) {
  const cmd=commandSchema.parse(input);
  // Rollback can still recover from damage to the active payload. Never trust an unverified target.
  const current=cmd.action==="rollback" ? await snapshotPointer(db) : await currentPanels(db);
  const packet=cmd.action==="import" ? decodePanels(Buffer.from(cmd.archive,"base64")) :
    (current?.previous===cmd.target ? await readPacket(db,cmd.target) : reject("not_previous",409));
  const m=packet.manifest, digest=id(m);
  if(current?.digest===digest) return snapshotReceipt(db);
  if((current?.revision??0)!==cmd.expected) reject("version_conflict",409);
  if(cmd.action==="import") {
    if (m.day!==seoToday()) reject("stale_import",409);
    if(current && "manifest" in current) for(const kind of kinds){
      const a=(current.manifest as Manifest).panels[kind], b=m.panels[kind];
      if(b.sourceDay<a.sourceDay || Date.parse(b.checkedAt)<Date.parse(a.checkedAt) ||
          (a.status==="complete" && b.status!=="complete" && a.sourceDay===b.sourceDay)) reject("source_regression",409);
    }
  }
  const pointer:Pointer={operationId:cmd.operationId,digest,previous:current?.digest??null,day:m.day,action:cmd.action};
  const revision=cmd.expected+1, body=Buffer.from(JSON.stringify(pointer));
  const record={revision,body,builtAt:new Date(),builtRevision:revision};
  const compressed=gzipSync(JSON.stringify(packet));
  if(id(decodePanels(compressed).manifest)!==digest) reject("snapshot_mismatch");
  try {
    await db.$transaction(async tx=>{
      await tx.displaySnapshot.upsert({where:{key:prefix+digest},update:{},
        create:{key:prefix+digest,body:compressed,builtAt:record.builtAt,builtRevision:1}});
      await readPacket(tx,digest);
      if(!current) await tx.displaySnapshot.create({data:{key:head,...record}});
      else {
        const updated=await tx.displaySnapshot.updateMany({where:{key:head,revision:cmd.expected},data:record});
        if(updated.count!==1) reject("version_conflict",409);
      }
    });
  } catch(error) {
    if((error as {code?:string}).code==="P2002") reject("version_conflict",409);
    throw error;
  }
  const receipt=await snapshotReceipt(db);
  if(receipt.digest!==digest || receipt.revision!==revision || receipt.operationId!==cmd.operationId) reject("verify_conflict",409);
  return receipt;
}
