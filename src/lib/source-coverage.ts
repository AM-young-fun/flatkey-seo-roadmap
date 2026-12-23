import { z } from "zod";
import { CLUSTER_SITES } from "./seo-cluster-sites";
import { shiftDay } from "./seo-date-range";

const count=z.number().int().nonnegative().safe();
const market=z.enum(["US","ES","BR","JP"]);
const signup={market:z.union([market,z.literal("all")]),date:z.iso.date(),users:count,events:count};
const path=z.string().regex(/^\/(?!\/)[a-z0-9/-]{0,255}$/).refine(p=>!/[0-9]{8,}|[a-f0-9]{24,}/.test(p));
const sites=new Set(["flatkey.ai",...CLUSTER_SITES.map(s=>s.domain)]);
export const sourceCoverageSchema=z.strictObject({
  start:z.iso.date(),end:z.iso.date(),observedAt:z.iso.datetime(),
  revisions:z.array(z.strictObject({market:z.union([market,z.literal("all")]),date:z.iso.date(),archived:count,current:count})).max(140).optional(),
  totals:z.array(z.strictObject({market:z.union([market,z.literal("all")]),users:count,events:count})).length(5).optional(),
  registrations:z.array(z.strictObject({...signup,scalar:z.boolean()})).length(35),
  paths:z.array(z.strictObject({...signup,path:path.nullable()})).max(25000),
  pages:z.array(z.strictObject({site:z.string().refine(s=>sites.has(s)),market,date:z.iso.date(),
    clicks:count,impressions:count,visibleClicks:count,visibleImpressions:count,visibleRows:count})).length(sites.size*4*28),
}).refine(r=>{
  if (r.start!==shiftDay(r.end,-27)) return false;
  const pageKeys=new Set<string>();
  for(const row of r.pages){
    const key=[row.site,row.market,row.date].join("/");
    if(row.date<r.start || row.date>r.end || pageKeys.has(key) ||
       row.visibleClicks>row.clicks || row.visibleImpressions>row.impressions) return false;
    pageKeys.add(key);
  }
  const revisions=r.revisions??[];
  if (new Set(revisions.map(x=>x.date+x.market)).size!==revisions.length ||
    revisions.some(x=>x.date<r.start || x.date>r.end || x.current===x.archived))return false;
  if (r.totals && (new Set(r.totals.map(x=>x.market)).size!==5 || r.totals.some(x=>{
    const days=r.registrations.filter(d=>d.market===x.market);
    return x.events!==days.reduce((a,d)=>a+d.events,0) || x.users>days.reduce((a,d)=>a+d.users,0) ||
      days.some(d=>x.users<d.users);
  })))return false;
  const daily=new Map<string,number>(), seen=new Set<string>();
  for(const row of r.registrations){
    const key=row.market+row.date;
    if(row.date<shiftDay(r.end,-6) || row.date>r.end || daily.has(key) || row.events<row.users) return false;
    daily.set(key,row.events);
  }
  for(const row of r.paths){
    const key=row.market+row.date, left=daily.get(key);
    if(left===undefined || row.events>left || row.users>row.events || row.path && seen.has(key+row.path))return false;
    if(row.path)seen.add(key+row.path);
    daily.set(key,left-row.events);
  }
  return [...daily.values()].every(n=>n===0);
});
export type SourceCoverage=z.infer<typeof sourceCoverageSchema>;
