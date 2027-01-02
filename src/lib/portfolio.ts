import { createHash } from "node:crypto";
import { z } from "zod";
import { sitePolicies, exactPage } from "../../scripts/seo-loop/cluster-workflow.cjs";
import { isSeoWorkday } from "../../scripts/lib/seo-workday.cjs";
import {siteSourceReadiness} from "./seo-cluster-sites";
import { ahrefsProjects } from "./seo-signals";
import roster from "../../scripts/seo-loop/cold-directory-pool.json";

// JSONB can reorder object keys. Hash the same material before and after the transaction.
export const hash = (data: unknown) => createHash("sha256").update(JSON.stringify(data,(_key,value)=>
  value && typeof value==="object" && !Array.isArray(value)
    ?Object.fromEntries(Object.entries(value).sort(([a],[b])=>a<b?-1:a>b?1:0)):value)).digest("hex");
export class PortfolioError extends Error {
  constructor(public code: string, public status = 422) { super(code); }
}
export function ensure(condition: unknown, code = "invalid", status = 422): asserts condition {
  if (!condition) throw new PortfolioError(code, status);
}
const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/);
const proof = z.string().regex(/^[0-9a-f]{64}$/);
const day = z.iso.date();
const instant = z.iso.datetime({ offset: true });
const text = z.string().trim().min(1).max(250).regex(/^[^\p{Cc}<>]+$/u);
const market = z.string().regex(/^[A-Z]{2}$/);
const language = z.string().regex(/^[a-z]{2,3}(?:-[A-Z]{2})?$/);
const app = z.string().max(180).regex(/^(?:\.|[\w-]+(?:\/[\w-]+)*)$/);
const money = z.strictObject({ currency: z.string().regex(/^[A-Z]{3}$/), minor: z.int().nonnegative() });
const url = z.string().max(1000).regex(/^https:\/\/[a-z0-9.-]+(?:\/[\w.~/%-]*)?$/i).refine(value => {
  const u = new URL(value);
  return u.hostname.includes(".") && !/^(?:[0-9.]+)$|\.(?:localhost|local|internal|arpa|lan|home|onion)$/.test(u.hostname)
    && !u.pathname.includes("//") && !/%(?:2f|5c|2e|00)/i.test(u.pathname) && !value.split("/").includes("..");
});
export function domainOf(value: string) {
  const u = new URL(url.parse(value));
  ensure(u.pathname === "/");
  return u.hostname.replace(/^www\./, "");
}
export function repository(value: string) {
  const u = new URL(url.parse(value));
  const path = u.pathname.replace(/\/$/, "").replace(/\.git$/i, "");
  ensure(/^\/[\w.-]+(?:\/[\w.-]+)+$/.test(path));
  return u.origin + path.toLowerCase();
}
export const siteId = (domain: string) => "site-" + createHash("sha256").update("seo-site-v1:" + domain).digest("hex").slice(0,24);
const role = z.enum(["main","child"]);
const provider = z.enum(["gsc","ga4","ahrefs"]);
const access = z.strictObject({
  domain: id, owner: id, homepage: url, repository: url, app, role, parent: id.nullable(),
  ownership: proof, repositoryProof: proof, commit: z.string().regex(/^[0-9a-f]{40}$/),
  observedAt: instant, expiresAt: instant, markets: z.array(market).min(1).max(30),
  languages: z.array(language).min(1).max(30), daily: z.int().min(0).max(100),
  permissions: z.array(z.enum(["observe","research","plan","draft","cold","links","review","delivery","prompt","launch"])),
  routes: z.array(text).max(40), sitemap: url.nullable(), deployment: text.nullable(), preview: url.nullable(),
  assets: z.strictObject({version:id, logo:proof, cover:proof, copy:proof, rights:proof, homepage:url}).optional(),
  resources: z.strictObject({gsc:text.optional(),ga4:id.optional(),ahrefs:id.optional()}),
  ga4:z.strictObject({stream:id,account:id,timeZone:text,crossDomain:z.boolean()}).optional(),
  destination: id.optional(),
  approvedOrders:z.array(proof).max(100).optional(),
  approvedVersions:z.array(proof).max(100).optional(),
});
export type Grant = z.infer<typeof access>;
export const grants = z.array(access).max(200);
const profile = {position: text, audience: text, market, language};
const registration = z.strictObject({type:z.literal("register"), role, homepage:url, repository:url,
  app:app.optional(),parent:id.nullable(), ...profile});
const bound = {site:id};
const observation = { ...bound, source:proof, observedAt:instant };
const connection = z.strictObject({type:z.literal("connection"),...observation, provider, property:text,
  account:id, scope:url, timeZone:text, stream:id.optional(), crossDomain:z.boolean().optional(),
  firstEvent:instant.nullable().optional(),firstCompleteDay:day.nullable().optional(),
  coverage:z.int().nonnegative(), market, start:day,end:day, filter:text,
  quality:z.enum(["complete","partial","empty","conflict"]),
  sessions:z.int().nonnegative().nullable().optional(), conversions:z.int().nonnegative().nullable().optional(),
  clicks:z.int().nonnegative().nullable().optional(), impressions:z.int().nonnegative().nullable().optional(),
  pages:z.array(url).max(1000).optional(),queries:z.array(text).max(1000).optional(),
  rank:z.number().positive().nullable().optional(), referringDomains:z.int().nonnegative().nullable().optional(),
  allowance:z.int().nonnegative().nullable().optional(), cost:money.optional()});
const keywordSource = {
  tag:id, ref:z.union([id,url]),
  secondary:z.array(z.strictObject({keyword:text,intent:text,evidence:proof})).max(30)
};
const order = z.strictObject({type:z.literal("order"),...observation, id, kind:z.enum(["original","refresh"]),
  keyword:text, keywordId:id, topicId:id, market, language, page:url, intent:text, owner:id,
  intake:z.strictObject({...keywordSource,queryLanguage:language,originalDate:day,carryReason:text.optional()}).optional(),
  baseline:proof.optional(), cmsId:id.optional(), destination:id, day, slot:z.int().min(1), calendar:proof,
  review:proof, reviewer:id, score:z.int().min(90).max(100), inventory:proof, localResults:proof});
const orderSource = z.strictObject({type:z.literal("orderSource"),...observation,...keywordSource,
  order:id,orderHash:proof});
const stage = z.strictObject({type:z.literal("stage"), ...observation, order:id,
  step:z.enum(["draft","review","verified"]), version:proof, reviewer:id.optional(),score:z.int().min(90).max(100).optional(),
  page:url, language, destination:id, cmsId:id.optional(), canonical:url.optional(), liveVersion:proof.optional(),
  http:z.literal(200).optional(), readback:proof.optional(), cost:money.optional()});
const competitor = z.strictObject({type:z.literal("competitor"),...bound, url, market,language,paused:z.boolean()});
const technical = z.strictObject({type:z.literal("technical"),...observation,page:url,canonical:url.nullable(),
  http:z.int().min(100).max(599),indexed:z.boolean().nullable(),sitemap:z.boolean().nullable(),issues:z.array(text).max(20)});
const candidate = z.strictObject({type:z.literal("candidate"),...observation, keyword:text,keywordId:id,
  topicId:id,market,language,page:url,intent:text,kind:z.enum(["original","refresh"]),reason:text});
const change = z.strictObject({type:z.literal("change"),...observation, competitor:id, page:url,
  category:z.enum(["ranking","content","product","event","link"]), before:proof, after:proof,
  target:url, topicId:id, suggestion:text});
const placement = z.strictObject({type:z.literal("placement"),...observation, channel:z.enum(["directory","link"]),
  publisher:url, target:url, state:z.enum(["review","submitted","uncertain","accepted","live","rejected","expired"]),
  price:money.nullable(), assets:proof.optional(), dr:z.number().min(0).max(100).optional(),
  traffic:z.int().nonnegative().optional(), relevance:text.optional(), score:z.int().min(0).max(100).optional(),
  attributes:text.optional(), reply:proof.optional(), sessions:z.int().nonnegative().nullable().optional()});
const referral = z.strictObject({type:z.literal("referral"),...observation, parent:id, from:url,to:url,
  session:proof, arrival:proof, conversions:z.int().nonnegative().nullable()});
const impact = z.strictObject({type:z.literal("impact"),...observation,order:id,days:z.union([z.literal(7),z.literal(14),z.literal(28)]),
  before:proof, after:proof, control:proof.optional(), decision:z.enum(["scale","retest","stop","investigate"]),reason:text});
export const command = z.discriminatedUnion("type",[registration,connection,order,orderSource,stage,competitor,technical,candidate,change,placement,referral,impact,
  z.strictObject({type:z.literal("profile"),...bound,...profile}),
  z.strictObject({type:z.literal("transfer"),...bound,parent:id}),
  z.strictObject({type:z.enum(["pause","resume","rollback"]),...bound})]);
export type Command = z.infer<typeof command>;
type Event<T extends Command["type"]> = Extract<Command,{type:T}>;
type Order = Event<"order"> & {stages:Event<"stage">[]};
export type Site = {
  id:string; domain:string; homepage:string; name:string; role:"main"|"child"|"monitor"; parent:string|null;
  repository:string|null; app:string|null; revision:number; state:"active"|"paused"|"rolledBack"|"pending";
  owner:string|null; profile:Pick<Event<"profile">,"position"|"audience"|"market"|"language">|null;
  grant:string|null; relations:{parent:string|null;since:string|null}[];
  competitors:(Event<"competitor">&{id:string})[]; changes:Event<"change">[];
  observations:Event<"connection">[]; orders:Order[]; placements:Event<"placement">[];
  checks:Event<"technical">[]; candidates:Event<"candidate">[];
  referrals:Event<"referral">[]; impacts:(Event<"impact">&{delta:number;residual:number;estimate:number|null})[];
};
export function legacy():Site[] {
  return Object.entries(sitePolicies).map(([domain,p])=>{
    const role = p.mode==="primary" ? "main" : p.mode==="monitor" ? "monitor" : "child";
    const parent = role==="child" ? siteId("flatkey.ai") : null;
    return {id:siteId(domain),domain,homepage:"https://"+domain+"/",name:domain,role,parent,
      repository:null,app:null,revision:0,state:"active",owner:null,profile:null,grant:null,
      relations:[{parent,since:null}],competitors:[],changes:[],checks:[],candidates:[],observations:[],orders:[],placements:[],referrals:[],impacts:[]};
  });
}
export function pool(site:Site) {
  if (site.role==="monitor") return [];
  const template = site.revision===0 ? site.domain : site.role==="main" ? "flatkey.ai" : "rackrate.org";
  return roster.entries.filter(e=>e.sites.includes(template)).map(e=>({
    publisher:new URL(e.entry).hostname.replace(/^www\./,""),entry:e.entry
  })).filter(e=>e.publisher!==site.domain).map(e=>({...e,restricted:roster.automationProhibited.includes(e.publisher) ||
    site.domain==="rougecue.org" && roster.adultContentExcluded.includes(e.publisher)}));
}
export function grantFor(site:Site, grants:Grant[], now:Date) {
  const g = grants.find(g=>g.domain===site.domain && g.owner===site.owner &&
    g.homepage===site.homepage && repository(g.repository)===site.repository && g.app===site.app &&
    g.role===site.role && g.parent===site.parent);
  if (!g || Date.parse(g.observedAt)>+now || Date.parse(g.expiresAt)<=+now ||
      domainOf(g.homepage)!==site.domain || g.assets && g.assets.homepage!==site.homepage ||
      g.sitemap && !exactPage(g.sitemap,new URL(g.homepage).hostname)) return null;
  return g;
}
export const active = (site:Site,grants:Grant[],now:Date) =>
  site.state==="active" && site.revision>0 && grantFor(site,grants,now)!==null;

export const flatkeyAhrefsProject = "9956940";
const existingProjects = new Set<string>([flatkeyAhrefsProject, ...Object.values(ahrefsProjects)]);

// Built-in projects keep their signals outside the new sites' observation history.
export function resourceFor(grant: Grant, provider: keyof Grant["resources"]) {
  const property = grant.resources[provider];
  if (provider === "ahrefs" && property && existingProjects.has(property)) return undefined;
  return property;
}
function profileOf(c:Event<"profile"|"register">,g:Grant) {
  ensure(g.markets.includes(c.market) && g.languages.includes(c.language),"scope",403);
  return {position:c.position,audience:c.audience,market:c.market,language:c.language};
}
const shifted = (d:string,n:number)=>new Date(Date.parse(d)+n*86400000).toISOString().slice(0,10);
const localDay = (d:Date,zone:string)=>new Intl.DateTimeFormat("en-CA",{timeZone:zone}).format(d);
const la = "America/Los_Angeles";
function checkObservation(s:Site,c:Event<"connection">,g:Grant,sites:Site[]) {
  ensure(c.scope===s.homepage && resourceFor(g,c.provider)===c.property &&
    g.markets.includes(c.market) && c.start<=c.end && c.end<localDay(new Date(c.observedAt),la),"scope",403);
  ensure(!sites.some(other=>other.id!==s.id && !other.revision && c.provider!=="ahrefs" &&
    (c.provider==="ga4"?siteSourceReadiness(other.domain,null).sourcePropertyId:siteSourceReadiness(other.domain,null).gscProperty)===c.property),"conflict",409);
  ensure(!sites.some(other=>other.id!==s.id && other.observations.some(o=>o.provider===c.provider && o.property===c.property)),"conflict",409);
  ensure(Intl.supportedValuesOf("timeZone").includes(c.timeZone));
  const domain=new URL(s.homepage).hostname;
  const fields = {
    gsc:["pages","queries","clicks","impressions"], ga4:["stream","crossDomain","sessions","conversions","firstEvent","firstCompleteDay"],
    ahrefs:["rank","referringDomains","allowance","cost"]
  };
  ensure(Object.entries(fields).every(([provider,keys])=>provider===c.provider || keys.every(k=>!(k in c))));
  if(c.provider==="gsc") {
    ensure([s.homepage,"sc-domain:"+s.domain].includes(c.property) && c.timeZone===la && c.pages?.every(p=>exactPage(p,domain)));
  } else if(c.provider==="ga4") {
    ensure(/^\d+$/.test(c.property) && c.stream && c.stream===g.ga4?.stream && c.account===g.ga4.account &&
      c.timeZone===g.ga4.timeZone && c.crossDomain===g.ga4.crossDomain &&
      (!c.firstEvent || c.firstEvent<=c.observedAt) && (!c.firstCompleteDay || c.firstCompleteDay<=c.end));
    if(c.timeZone!==la && c.quality==="complete") {
      const midnight=(date:string)=>{
        const hour=new Intl.DateTimeFormat("en-GB",{timeZone:la,hour:"2-digit",hourCycle:"h23"});
        const utc=Date.parse(date+"T00:00:00Z");
        const offset=[7,8].find(h=>hour.format(new Date(utc+h*3600000))==="00");
        ensure(offset);
        return utc+offset*3600000;
      };
      const start=midnight(c.start),end=midnight(shifted(c.end,1));
      ensure(c.filter.includes("dateHour") && c.coverage===(end-start)/3600000,"hold");
    }
  } else ensure(c.cost?.minor===0 && c.allowance!==undefined);
  if(c.quality==="empty") ensure(c.coverage===0 && [c.sessions,c.conversions,c.clicks,c.impressions,c.rank,c.referringDomains].every(n=>n==null));
  if(c.quality==="complete") ensure(c.coverage>0 && (c.provider==="gsc"?c.clicks!=null && c.impressions!=null:
    c.provider==="ga4"?c.sessions!=null && !!c.firstCompleteDay:c.rank!=null && c.referringDomains!=null));
  ensure(!s.observations.some(o=>o.provider===c.provider && o.start===c.start && o.end===c.end &&
    o.filter===c.filter && o.market===c.market && Date.parse(o.observedAt)>=Date.parse(c.observedAt)),"conflict",409);
  s.observations.push(c);
}
function checkTerms(primary:Event<"order">,source:z.infer<typeof orderSource> | NonNullable<Order["intake"]>) {
  const normalize=(term:string)=>term.normalize("NFKC").toLowerCase().replace(/\s+/gu," ");
  const seen=new Set([normalize(primary.keyword)]);
  for(const term of source.secondary) {
    const key=normalize(term.keyword);
    ensure(term.intent===primary.intent && !seen.has(key),"conflict",409);
    seen.add(key);
  }
}
function admit(s:Site,c:Event<"order">,g:Grant,now:Date) {
  ensure(g.approvedOrders?.includes(hash(c)) && g.permissions.includes("draft") && g.destination,"hold");
  ensure(c.owner===s.owner && c.reviewer!==c.owner && c.destination===g.destination &&
    g.markets.includes(c.market) && g.languages.includes(c.language) &&
    c.day>=localDay(now,"Asia/Shanghai") && isSeoWorkday(new Date(c.day+"T04:00:00Z")) && c.slot<=g.daily,"hold");
  ensure(c.kind==="refresh" ? c.baseline && c.cmsId : !c.baseline && !c.cmsId && !/20\d{2}/.test(c.page));
  if(c.intake) {
    const {originalDate,carryReason}=c.intake;
    ensure(originalDate<=c.day && (originalDate<c.day)===!!carryReason,"hold");
    checkTerms(c,c.intake);
  }
  ensure(!s.orders.some(o=>o.id===c.id || o.day===c.day && o.slot===c.slot ||
    o.page===c.page && (c.kind==="original" || o.stages.at(-1)?.step!=="verified") ||
    o.market===c.market && o.language===c.language && (o.intent===c.intent || o.keywordId===c.keywordId) && o.page!==c.page),"conflict",409);
  s.orders.push({...c,stages:[]});
}
export function draftDue(order:Order,g:Grant,now:Date) {
  const {stages,...signed}=order;
  return !stages.length && order.day===localDay(now,"Asia/Shanghai") && isSeoWorkday(now) &&
    order.slot<=g.daily && g.permissions.includes("draft") && order.destination===g.destination &&
    !!g.approvedOrders?.includes(hash(signed));
}
function advance(s:Site,c:Event<"stage">,g:Grant,now:Date) {
  const order=s.orders.find(o=>o.id===c.order);
  ensure(order && c.page===order.page && c.language===order.language && c.destination===g.destination &&
    c.destination===order.destination && c.observedAt>(order.stages.at(-1)?.observedAt??order.observedAt));
  const previous=order.stages.at(-1);
  ensure(c.step===["draft","review","verified"][order.stages.length] && (!previous || previous.version===c.version),"conflict",409);
  if(c.step==="draft") ensure(draftDue(order,g,now) && c.version!==order.baseline,"hold");
  if(c.step==="review") ensure(c.reviewer && c.reviewer!==order.owner && c.score && c.readback);
  if(c.step==="verified") ensure(g.approvedVersions?.includes(hash([order.id,order.page,c.version,c.destination])) &&
    c.http===200 && c.canonical===order.page && c.liveVersion===c.version &&
    c.cmsId && (!order.cmsId || order.cmsId===c.cmsId) && c.readback && c.source!==previous?.source,"hold");
  order.stages.push(c);
}
function compare(s:Site,c:Event<"impact">) {
  const order=s.orders.find(o=>o.id===c.order);
  const live=order?.stages.at(-1);
  ensure(order && live?.step==="verified" && !s.impacts.some(x=>x.order===c.order && x.days===c.days));
  const d=localDay(new Date(live.observedAt),la);
  const period=(source:string,offset:number)=>{
    const o=s.observations.find(o=>o.source===source && o.provider==="ga4" && o.quality==="complete" &&
      o.market===order.market && o.filter===order.page && o.start===shifted(d,offset) && o.end===shifted(d,offset+c.days-1));
    ensure(o && o.sessions!=null && o.end<localDay(new Date(c.observedAt),la),"hold");
    return o.sessions;
  };
  const delta=period(c.after,1)-period(c.before,-c.days);
  // No control can be inferred from a page-level observation.
  ensure(c.decision!=="scale" && !c.control,"hold");
  s.impacts.push({...c,delta,residual:delta,estimate:null});
}
const privileges = {connection:"observe",order:"plan",orderSource:"plan",competitor:"research",change:"research",technical:"observe",candidate:"research",
  placement:"links",referral:"observe",impact:"observe",stage:"draft"} as const;
export function apply(sites:Site[],c:Command,grants:Grant[],now:Date,allowPending=false) {
  const current=sites.find(s=>s.id===("site" in c?c.site:siteId(domainOf(c.homepage))));
  if(c.type==="register" && current) {
    ensure(current.revision && (grantFor(current,grants,now) || allowPending && !current.grant),"scope",403);
    ensure(current.repository===repository(c.repository) && current.role===c.role &&
      current.parent===c.parent && (!c.app || current.app===c.app),"conflict",409);
    return current;
  }
  const s:Site = current ? structuredClone(current) : {
    ...legacy()[0],id:"",name:"",domain:"",homepage:"",role:"main",parent:null,relations:[]
  };
  const parent = (id:string|null)=>{
    const p=sites.find(p=>p.id===id);
    ensure(p?.role==="main" && p.state==="active" && (!p.revision || active(p,grants,now)),"scope",403);
    return p;
  };
  if(c.type==="register") {
    const domain=domainOf(c.homepage);
    ensure(!sites.some(x=>x.domain.endsWith("."+domain) || domain.endsWith("."+x.domain)),"conflict",409);
    if(c.role==="child") parent(c.parent);
    else ensure(c.parent===null);
    const repo=repository(c.repository);
    const matches=grants.filter(g=>g.domain===domain && repository(g.repository)===repo && (!c.app || g.app===c.app));
    const pending=allowPending && !grants.some(g=>g.domain===domain);
    ensure(matches.length===1 || pending,"noProof",403);
    const g=matches[0];
    const application=g?.app??c.app??null;
    Object.assign(s,{id:siteId(domain),domain,name:domain,homepage:g?.homepage??new URL(c.homepage).href,repository:repo,
      app:application,owner:g?.owner??null,role:c.role,parent:c.parent,relations:[{parent:c.parent,since:now.toISOString()}]});
    ensure(!sites.some(x=>x.repository===repo && (!application || !x.app || x.app==="." || application==="." ||
      x.app===application || x.app.startsWith(application+"/") || application.startsWith(x.app+"/"))),"conflict",409);
    if(pending) {
      s.state="pending";
      s.profile={market:c.market,language:c.language,position:c.position,audience:c.audience};
    } else {
      ensure(grantFor(s,grants,now) && g.permissions.includes("observe"),"noProof",403);
      s.profile=profileOf(c,g);
      s.grant=hash(g);
    }
  } else {
    ensure(current && current.revision>0,"scope",403);
    if(c.type==="pause" || c.type==="rollback") {
      ensure(s.state!=="rolledBack" && !(s.state==="paused" && c.type==="pause") &&
        !sites.some(p=>p.parent===s.id && p.state==="active"),"conflict",409);
      s.state=c.type==="pause"?"paused":"rolledBack";
    } else {
      if(c.type==="transfer") {
        ensure(s.role==="child" && s.state==="paused" && s.parent!==c.parent,"conflict",409);
        parent(c.parent);
        s.parent=c.parent;
        s.relations.push({parent:c.parent,since:now.toISOString()});
      }
      if(!s.grant && c.type==="resume") {
        const matches=grants.filter(g=>g.domain===s.domain && repository(g.repository)===s.repository &&
          (!s.app || s.app===g.app) && g.role===s.role && g.parent===s.parent);
        ensure(matches.length===1 && matches[0].permissions.includes("observe"),"noProof",403);
        const g=matches[0];
        s.owner=g.owner;
        s.app=g.app;
        s.homepage=g.homepage;
        ensure(s.profile && g.markets.includes(s.profile.market) && g.languages.includes(s.profile.language),"scope",403);
      }
      const g=grantFor(s,grants,now);
      ensure(g,"noProof",403);
      if(s.parent) parent(s.parent);
      s.grant=hash(g);
      if(c.type==="resume") {
        ensure(s.state!=="active","conflict",409);
        s.state="active";
      } else if(c.type==="profile") s.profile=profileOf(c,g);
      else if(c.type!=="transfer") {
        ensure(s.state==="active","hold");
        const scope=c.type==="placement" && c.channel==="directory"?"cold":
          c.type==="stage" && c.step!=="draft"?c.step==="review"?"review":"delivery":privileges[c.type];
        ensure(g.permissions.includes(scope),"scope",403);
        if("observedAt" in c) ensure(Date.parse(c.observedAt)<=+now && Date.parse(c.observedAt)>=Date.parse(g.observedAt),"hold");
        const own=(page:string)=>exactPage(page,new URL(s.homepage).hostname);
        if(c.type==="connection") checkObservation(s,c,g,sites);
        if(c.type==="technical") {
          ensure(own(c.page) && (!c.canonical || own(c.canonical)) && !s.checks.some(x=>x.page===c.page && x.observedAt>=c.observedAt));
          s.checks.push(c);
        }
        if(c.type==="candidate") {
          ensure(own(c.page) && g.languages.includes(c.language) && g.markets.includes(c.market) &&
            !s.candidates.some(x=>x.keywordId===c.keywordId && x.market===c.market && x.language===c.language && x.observedAt>=c.observedAt));
          s.candidates.push(c);
        }
        if(c.type==="order") {ensure(own(c.page));admit(s,c,g,now);}
        if(c.type==="orderSource") {
          const original=s.orders.find(o=>o.id===c.order);
          ensure(original && original.site===s.id && own(original.page),"scope",403);
          const signed=order.parse(Object.fromEntries(Object.entries(original).filter(([key])=>key!=="stages")));
          ensure(hash(signed)===c.orderHash && g.approvedOrders?.includes(hash(c)),"hold");
          checkTerms(signed,c);
        }
        if(c.type==="stage") advance(s,c,g,now);
        if(c.type==="impact") compare(s,c);
        if(c.type==="competitor") {
          ensure(!sites.some(p=>p.domain===domainOf(new URL(c.url).origin)) && g.markets.includes(c.market) && g.languages.includes(c.language));
          const id=hash([s.id,c.url,c.market,c.language]);
          s.competitors=s.competitors.filter(p=>p.id!==id);
          s.competitors.push({...c,id});
        }
        if(c.type==="change") {
          const rival=s.competitors.find(x=>x.id===c.competitor && !x.paused);
          ensure(rival && new URL(c.page).origin===new URL(rival.url).origin &&
            (new URL(rival.url).pathname==="/" || c.page===rival.url) && own(c.target) && c.before!==c.after);
          s.changes.push(c);
        }
        if(c.type==="placement") {
          const publisher=domainOf(new URL(c.publisher).origin);
          ensure(own(c.target) && !sites.some(x=>x.domain===publisher));
          if(c.channel==="directory") ensure(c.target===s.homepage && pool(s).some(e=>e.publisher===publisher && !e.restricted) &&
            (c.state==="review" || g.assets && c.assets===hash(g.assets)));
          else ensure(c.dr!=null && c.traffic!=null && c.relevance && (c.state==="review" || c.score && c.score>=80));
          if(c.state==="live") ensure(c.attributes && new URL(c.publisher).pathname!=="/");
          const prior=s.placements.filter(p=>p.channel===c.channel && domainOf(new URL(p.publisher).origin)===publisher).at(-1);
          ensure(!prior || prior.observedAt<c.observedAt && prior.target===c.target &&
            (c.state!=="submitted" || prior.state==="review") && prior.state!==c.state,"conflict",409);
          if(c.state==="submitted") ensure(c.price?.minor===0 && !prior?.price?.minor,"hold");
          if(prior?.state==="uncertain") ensure(c.state!=="submitted","hold");
          s.placements.push(c);
        }
        if(c.type==="referral") {
          const p=parent(c.parent);
          const at=s.relations.filter(r=>!r.since || Date.parse(r.since)<=Date.parse(c.observedAt)).at(-1);
          ensure(at?.parent===p.id && own(c.from) && exactPage(c.to,new URL(p.homepage).hostname) &&
            !sites.some(x=>x.referrals.some(r=>r.session===c.session)),"conflict",409);
          s.referrals.push(c);
        }
      }
    }
  }
  s.revision++;
  return s;
}
