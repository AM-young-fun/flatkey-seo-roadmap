import { isSeoWorkday } from "../../scripts/lib/seo-workday.cjs";
import { active, ensure, grantFor, hash, resourceFor, type Grant, type Site } from "./portfolio";

// A projection of an already opened run. The journal owns the clock, lock and
// terminal receipt. This function never opens a run or authorizes a write.
export const jobs = {
  day:["observe","cold"], write:["draft"], launch:["launch"], prompt:["prompt"],
  links:["links"],reply:["links"],check:["delivery"],research:["research"],
  weekly:["observe"],plan:["plan"],month:["observe"]
} as const;
export type Job = keyof typeof jobs;
// Validate the original slot, never choose the next run time.
const slots:Record<Job,string[]>={
  day:["11:00"],write:["10:15","14:15"],launch:["10:15","12:15","16:15","20:15"],
  links:["10:35"],reply:["10:50"],check:["19:30"],research:["15:00"],plan:["16:30","17:30"],
  month:["10:45"],weekly:["14:20"],prompt:["10:30"]
};
export function validateOpening(job:Job,day:string,slot:string,now:Date) {
  const today=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Shanghai"}).format(now);
  const daily=job==="day" || job==="prompt" && day>="2027-01-01";
  const weekday=new Date(day+"T00:00:00Z").getUTCDay();
  ensure(today===day && (daily || isSeoWorkday(now)) && slots[job].includes(slot) &&
    +now>=Date.parse(day+"T"+slot+":00+08:00"),"hold");
  if(job==="research") ensure(weekday===3,"hold");
  if(job==="plan" || job==="weekly") ensure(weekday===4,"hold");
  if(job==="month") {
    const count=Number(day.slice(-2));
    for(let i=1;i<count;i++){
      const date=new Date(day.slice(0,8)+String(i).padStart(2,"0")+"T00:00:00Z");
      ensure(date.getUTCDay()===0 || date.getUTCDay()===6,"hold");
    }
  }
}
export function work(site:Site,grants:Grant[],now:Date,job:Job,day:string,slot:string,opening:string) {
  const grant=grantFor(site,grants,now);
  const required=jobs[job];
  const permits=required.filter(scope=>grant?.permissions.includes(scope));
  const enabled=active(site,grants,now);
  validateOpening(job,day,slot,now);
  const orders=site.orders.filter(({stages,...o})=>grant?.approvedOrders?.includes(hash(o)) &&
    (job==="write" ? o.day===day && o.slot<=grant.daily && !stages.length :
      job==="check" && stages.at(-1)?.step==="review"));
  const latest=new Map(site.placements.map(p=>[p.channel+":"+new URL(p.publisher).hostname.replace(/^www\./,""),p]));
  const pending=Array.from(latest.values()).filter(p=>["submitted","accepted","uncertain","live"].includes(p.state) &&
    (job==="day"?p.channel==="directory" && permits.includes("cold"):p.channel==="link" && permits.includes("links")));
  const scope=enabled ? permits : [];
  const issues:string[]=[];
  if(!enabled) issues.push("inactive");
  if(!permits.length) issues.push("scope");
  if(job==="day" && permits.includes("cold") && !grant?.assets) issues.push("assets");
  if(job==="day" && permits.includes("observe")) for(const key of ["gsc","ga4","ahrefs"] as const) {
    if(!grant || !resourceFor(grant,key) || key==="ga4" && !grant.ga4) issues.push(key);
  }
  if(job==="write" && !grant?.destination) issues.push("destination");
  const ready=scope.length>0 && (job!=="write" && job!=="check" || orders.length>0 && !!grant?.destination);
  const status=!enabled?"paused":!permits.length?"notApplicable":!ready?"noWork":issues.length?"partial":"ready";
  return {site:site.id,domain:site.domain,revision:site.revision,owner:site.owner,job,day,slot,status,issues,scope,
    input:hash([opening,site.id,site.revision,grant,job,day,slot]),
    orders:ready?orders.map(o=>({id:o.id,source:o.source,page:o.page,slot:o.slot})):[],
    followup:ready && ["day","reply"].includes(job)?pending.map(p=>p.source):[],
    claimAllowed:false,releaseAllowed:false,sendAllowed:false,paidAllowed:false};
}
