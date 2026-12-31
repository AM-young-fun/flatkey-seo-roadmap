import { isDeepStrictEqual } from "node:util";
import { mergeWindows } from "../merge-observations";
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
  knowledge:new Set([...sharedFields,"cutoff","final","brand","rules","markets","workflow","brands","reform","browserGsc","browserGa4","browserGscPages","clusterColdStart","sourceCoverage","performance","siteSpeed","toolLanguages","ctr","blogReadback"]),
  retirements:new Set([...sharedFields,"window","rows","sourceHash","checks","candidates","batchPlan","batchPlans","modelPhases","observationDays","mergeObservations","protected","productionChecks","externalCoverage"]),
};
const prefix = "seo-panels-v3:";
// A read-only dashboard refresh is subordinate to one exact workflow revision.
// New workflow revisions (including rollbacks) invalidate the old view.
export const observationBinding = z.string().regex(/^[1-9][0-9]{0,9}-[0-9a-f]{64}$/);
const storage = (base?:string) => base===undefined ? prefix : "seo-observations-v1:" + observationBinding.parse(base) + ":";
const identity = (row:{revision:number; digest:string}) => row.revision + "-" + row.digest;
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

async function readPacket(db:Pick<Database,"displaySnapshot">,digest:string,base?:string) {
  const row=await db.displaySnapshot.findUnique({where:{key:storage(base)+digest},select:{body:true}});
  if(!row?.body) return reject("snapshot_missing",503);
  const packet=decodePanels(row.body);
  if(id(packet.manifest)!==digest) return reject("snapshot_integrity",503);
  return packet;
}

export async function snapshotPointer(db:Pick<Database,"displaySnapshot">,base?:string) {
  const row=await db.displaySnapshot.findUnique({where:{key:storage(base)+"active"},select:{revision:true,body:true}});
  if(!row) return null;
  return parsePointer(row);
}

function parsePointer(row:{revision:number;body:Uint8Array|null}) {
  if(!row.body) return reject("pointer_invalid",503);
  const pointer=z.object({operationId:z.string().uuid(),digest:hash,previous:hash.nullable(),action:z.enum(["import","rollback"]),day:z.string()})
    .strict().parse(JSON.parse(Buffer.from(row.body).toString("utf8")));
  return {revision:row.revision,...pointer};
}

// Read both pointer/packet pairs in one PostgreSQL snapshot. The ordinary
// reader remains the fallback for incomplete, corrupt or changing views.
export async function keywordDisplayPanels(db:Pick<PrismaClient,"displaySnapshot"|"$queryRaw">) {
  type Row = {revision:number;body:Uint8Array;packet:Uint8Array|null;
    observedRevision:number|null;observedBody:Uint8Array|null;observedPacket:Uint8Array|null};
  try {
    const [row]=await db.$queryRaw<Row[]>`
      WITH parent AS (
        SELECT revision,body,convert_from(body,'UTF8')::jsonb->>'digest' AS digest
        FROM "DisplaySnapshot" WHERE key = ${storage()+"active"}
      ), view_pointer AS (
        SELECT v.revision,v.body,convert_from(v.body,'UTF8')::jsonb->>'digest' AS digest,
          'seo-observations-v1:' || p.revision::text || '-' || p.digest || ':' AS prefix
        FROM parent p JOIN "DisplaySnapshot" v
          ON v.key = 'seo-observations-v1:' || p.revision::text || '-' || p.digest || ':active'
      )
      SELECT p.revision,p.body,b.body AS packet,
        v.revision AS "observedRevision",v.body AS "observedBody",o.body AS "observedPacket"
      FROM parent p
      LEFT JOIN "DisplaySnapshot" b ON b.key = ${storage()} || p.digest
      LEFT JOIN view_pointer v ON true
      LEFT JOIN "DisplaySnapshot" o ON o.key = v.prefix || v.digest
    `;
    if(!row)return null;
    const unpack=(pointer:ReturnType<typeof parsePointer>,bytes:Uint8Array|null)=>{
      if(!bytes)return reject("snapshot_missing",503);
      const packet=decodePanels(bytes);
      if(id(packet.manifest)!==pointer.digest || pointer.day!==packet.manifest.day)return reject("snapshot_integrity",503);
      return {...pointer,...packet};
    };
    const parent=unpack(parsePointer(row),row.packet);
    if(row.observedRevision===null)return parent;
    const observed=unpack(parsePointer({revision:row.observedRevision,body:row.observedBody}),row.observedPacket);
    checkObservedSources(parent,observed);
    return observed;
  } catch {
    return displayPanels(db);
  }
}

export async function currentPanels(db:Pick<Database,"displaySnapshot">,base?:string) {
  const pointer=await snapshotPointer(db,base);
  if(!pointer)return null;
  const packet=await readPacket(db,pointer.digest,base);
  if(pointer.day!==packet.manifest.day) return reject("pointer_invalid",503);
  return {...pointer,...packet};
}

export async function snapshotReceipt(db:Pick<Database,"displaySnapshot">,base?:string) {
  const current=await currentPanels(db,base);
  if (!current) return {revision:0,digest:null,previous:null,releaseAllowed:false};
  const {revision,digest,previous,action,operationId,manifest}=current;
  return {revision,digest,previous,action,operationId,day:manifest.day,panels:manifest.panels,releaseAllowed:false};
}

function preservesCtr(before:PlatformPanel["ctr"], after:PlatformPanel["ctr"]):boolean {
  if(!before)return true;
  if(!after || after.day<before.day)return false;
  if(after.day>before.day)return true;
  if(after.delivered<before.delivered)return false;
  const rows=new Map(after.reviews?.map(v=>[v.id,v]));
  return (before.reviews||[]).every(old=>{
    const current=rows.get(old.id);
    if(!current || current.url!==old.url || current.country!==old.country)return false;
    if(Date.parse(current.checkedAt)>Date.parse(old.checkedAt))return true;
    // Publishing a new explanation must not alter the original measurement.
    if(old.finding&&!current.finding)return false;
    return isDeepStrictEqual({...old,finding:current.finding,next:current.next},
      {...current,finding:current.finding,next:current.next});
  });
}

function checkObservedSources(previous:Packet, next:Packet) {
  const latest = new Map(mergeWindows(next.panels.retirements).map(r => [r.receipt,r]));
  for (const old of mergeWindows(previous.panels.retirements)) {
    const observation = latest.get(old.receipt);
    // A route may change later. Every historical value remains immutable.
    if (!observation || !isDeepStrictEqual({...old,routeIssue:observation.routeIssue},observation)) {
      reject("observation_source_regression",409);
    }
  }
  const before=previous.panels.knowledge, after=next.panels.knowledge;
  if(before.toolLanguages && (!after.toolLanguages || before.toolLanguages.day>after.toolLanguages.day ||
      (before.toolLanguages.day===after.toolLanguages.day&&!isDeepStrictEqual(before.toolLanguages,after.toolLanguages))))
    reject("observation_source_regression",409);
  if(before.siteSpeed && (!after.siteSpeed || before.siteSpeed.day>after.siteSpeed.day ||
      (before.siteSpeed.day===after.siteSpeed.day&&!isDeepStrictEqual(before.siteSpeed,after.siteSpeed))))
    reject("observation_source_regression",409);
  if(!preservesCtr(before.ctr,after.ctr))reject("observation_source_regression",409);
  if(before.blogReadback && (!after.blogReadback ||
    Date.parse(before.blogReadback.checkedAt)>Date.parse(after.blogReadback.checkedAt) ||
    before.blogReadback.rows.some(row=>!after.blogReadback?.rows.some(next=>
      next.orderId===row.orderId && next.sourceHash===row.sourceHash && next.url===row.url &&
      next.query===row.query && next.locale===row.locale && next.planned===row.planned &&
      next.firstPublished===row.firstPublished && next.kind===row.kind &&
      (Date.parse(next.version)>Date.parse(row.version) ||
        (next.version===row.version && next.contentHash===row.contentHash && next.score===row.score))))))
    reject("observation_source_regression",409);
  for(const key of ["cutoff","final"]) {
    if(typeof before[key]==="string" && (typeof after[key]!=="string" ||
      !validRange({start:before[key],end:after[key]}))) reject("observation_source_regression",409);
  }
  for(const key of ["browserGa4","browserGscPages"]){
    const a=before[key] as {end:string;days:unknown[]} | undefined;
    const b=after[key] as typeof a;
    if(a && (!b || a.end>b.end || (a.end===b.end && a.days.length>b.days.length)))
      reject("observation_source_regression",409);
  }
  if(before.ctr && (!after.ctr || before.ctr.day>after.ctr.day || before.ctr.end>after.ctr.end ||
       (before.ctr.day===after.ctr.day && before.ctr.delivered>after.ctr.delivered)))
    reject("observation_source_regression",409);
  if(before.performance && (!after.performance || before.performance.day>after.performance.day ||
    (before.performance.day===after.performance.day && (before.performance.checkedAt>after.performance.checkedAt ||
      before.performance.rows.some(old=>!after.performance?.rows.some(r=>old.site===r.site && old.device===r.device &&
        (!old.lab || r.lab) && (!old.field || r.field))))))) reject("observation_source_regression",409);
  if(before.sourceCoverage && (!after.sourceCoverage || before.sourceCoverage.end>after.sourceCoverage.end ||
    (before.sourceCoverage.end===after.sourceCoverage.end && (before.sourceCoverage.observedAt>after.sourceCoverage.observedAt ||
      (before.sourceCoverage.totals && !after.sourceCoverage.totals) ||
      (before.sourceCoverage.revisions?.some(old=>!after.sourceCoverage?.revisions?.some(r=>
        r.market===old.market && r.date===old.date && old.archived===r.archived)))))))
    reject("observation_source_regression",409);
  const search=z.object({finalizedThrough:z.string(),observations:z.array(z.unknown())});
  if(before.browserGsc) {
    const a=search.parse(before.browserGsc), b=search.safeParse(after.browserGsc);
    if(!b.success || !validRange({start:a.finalizedThrough,end:b.data.finalizedThrough}) ||
      (a.finalizedThrough===b.data.finalizedThrough && b.data.observations.length<a.observations.length))
      reject("observation_source_regression",409);
  }
  if(before.clusterColdStart && (!after.clusterColdStart ||
    Date.parse(before.clusterColdStart.checkedAt)>Date.parse(after.clusterColdStart.checkedAt)))
    reject("observation_source_regression",409);
  const parseChecks=z.array(z.strictObject({
    path:z.string().regex(/^\/(?:[a-z]{2}\/)?(?:blog|tools)\/[a-z0-9_-]+(?:\/[a-z0-9_-]+)*$/i),
    checkedAt:z.string().refine(t=>Number.isFinite(Date.parse(t))),http:z.number().int().min(200).max(599),
  })).default([]);
  const oldRows=parseChecks.parse(previous.panels.retirements.productionChecks);
  const newRows=parseChecks.parse(next.panels.retirements.productionChecks);
  const byPath=new Map(newRows.map(row=>[row.path,row]));
  if(byPath.size!==newRows.length || newRows.some(row=>Date.parse(row.checkedAt)>Date.parse(next.manifest.generatedAt)) ||
      oldRows.some(a=>{
        const b=byPath.get(a.path);
        return !b || Date.parse(b.checkedAt)<Date.parse(a.checkedAt) ||
          (Date.parse(b.checkedAt)===Date.parse(a.checkedAt) && b.http!==a.http);
      })) reject("observation_source_regression",409);
}

// Only human-facing readers consult this pointer. Workflow receipts and all
// retirement checks continue to read currentPanels without a view binding.
export async function displayPanels(db:Pick<Database,"displaySnapshot">) {
  const current=await currentPanels(db);
  if(!current) return null;
  const base=identity(current);
  let observed;
  try {
    observed=await currentPanels(db,base);
    if(observed) checkObservedSources(current,observed);
  } catch (error) {
    // A bad optional view cannot take down a verified workflow snapshot.
    // Receipt endpoints still surface the error for reconciliation.
    if(!(error instanceof WorkflowError || error instanceof SyntaxError || error instanceof z.ZodError)) throw error;
    const fallback=await currentPanels(db);
    if(!fallback) return null;
    return {...fallback,observationUnavailable:true};
  }
  if(!observed) return current;
  const latest=await snapshotPointer(db);
  return latest && identity(latest)===base ? observed : currentPanels(db);
}

// Immutable versions + a single compare-and-swap pointer. No scheduler and no public route mutations.
export async function changeSnapshot(db:Database, input:unknown, base?:string) {
  const original=base===undefined ? null : await currentPanels(db);
  if(base!==undefined && (!original || identity(original)!==observationBinding.parse(base))) reject("observation_base_changed",409);
  const cmd=commandSchema.parse(input);
  // Rollback can still recover from damage to the active payload. Never trust an unverified target.
  const loaded=cmd.action==="import" ? await currentPanels(db,base) : null;
  const current=cmd.action==="rollback" ? await snapshotPointer(db,base) : loaded;
  const packet=cmd.action==="import" ? decodePanels(Buffer.from(cmd.archive,"base64")) :
    (current?.previous===cmd.target ? await readPacket(db,cmd.target,base) : reject("not_previous",409));
  const m=packet.manifest, digest=id(m);
  if(current?.digest===digest) return snapshotReceipt(db,base);
  if((current?.revision??0)!==cmd.expected) reject("version_conflict",409);
  if(cmd.action==="import") {
    if (m.day!==seoToday()) reject("stale_import",409);
    for (const previous of [original,loaded]) {
      if(!previous) continue;
      for(const kind of kinds){
        const a=previous.manifest.panels[kind], b=m.panels[kind];
        if(b.sourceDay<a.sourceDay || Date.parse(b.checkedAt)<Date.parse(a.checkedAt) ||
            (a.status==="complete" && b.status!=="complete" && a.sourceDay===b.sourceDay)) reject("source_regression",409);
      }
      if(base!==undefined) checkObservedSources(previous,packet);
    }
  }
  const pointer:Pointer={operationId:cmd.operationId,digest,previous:current?.digest??null,day:m.day,action:cmd.action};
  const revision=cmd.expected+1, body=Buffer.from(JSON.stringify(pointer));
  const record={revision,body,builtAt:new Date(),builtRevision:revision};
  const compressed=gzipSync(JSON.stringify(packet));
  if(id(decodePanels(compressed).manifest)!==digest) reject("snapshot_mismatch");
  try {
    await db.$transaction(async tx=>{
      if(base!==undefined){
        const active=await snapshotPointer(tx);
        if(!active || identity(active)!==base) reject("observation_base_changed",409);
      }
      await tx.displaySnapshot.upsert({where:{key:storage(base)+digest},update:{},
        create:{key:storage(base)+digest,body:compressed,builtAt:record.builtAt,builtRevision:1}});
      await readPacket(tx,digest,base);
      if(!current) await tx.displaySnapshot.create({data:{key:storage(base)+"active",...record}});
      else {
        const updated=await tx.displaySnapshot.updateMany({where:{key:storage(base)+"active",revision:cmd.expected},data:record});
        if(updated.count!==1) reject("version_conflict",409);
      }
    });
  } catch(error) {
    if((error as {code?:string}).code==="P2002") reject("version_conflict",409);
    throw error;
  }
  const receipt=await snapshotReceipt(db,base);
  if(receipt.digest!==digest || receipt.revision!==revision || receipt.operationId!==cmd.operationId) reject("verify_conflict",409);
  return receipt;
}
