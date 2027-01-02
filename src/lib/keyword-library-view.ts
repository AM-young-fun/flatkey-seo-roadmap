import { backlinkIndex, exactTarget, backlinkStages, linkKey, linkStage, linkSummary } from "./directory-view";
import type { DirectoryRow } from "./work-directory";
import { countryLabel } from "./keyword-topics";
import { activeTerm, baseUrl, primaryUrls, dimensionKeys, hasHeat, sum, termLabel, trend, type Dimension, type Library, type Stage, type Term } from "./keyword-library";
import type { ContentIntake } from "./content-work-intake";
import { seoToday, shiftDay, validRange, workWeekDateRange } from "./seo-date-range";

function progress(t:Term): "blocked" | "working" | "planned" {
  const assignments=t.source?.evidence.filter(e=>e.week || e.basis==="intake") || [];
  const states=assignments.map(e=>e.status);
  if (states.some(s=>s==="blocked" || s==="failed")) return "blocked";
  if (assignments.some(e=>e.intake?.claimed) || states.some(s=>s==="drafting" || s==="claimed" || s==="writing" || s==="optimizing")) return "working";
  return "planned";
}

const markets = ["US","ES","BR","JP"];
const size = 25;
const fixed = (s:string | null, options:string[]) => s && options.includes(s) ? s : options[0];
function flags(t:Term) {
  const state=t.stage==="pending"?progress(t):null;
  return {
    priority:!!t.priority,
    working:state==="working",
    blocked:state==="blocked",
    ...t.signals, heat:hasHeat(t), multi:t.pages.size>1, mismatch:t.mismatch,
    missing:!t.stats && !t.weeks.some(Boolean), pending:!t.language, open:t.intent==="意图待核",
    linked:!!(t.source?.delivered.size || t.source?.planned.size), recorded:t.recorded, discovered:!t.recorded,
  };
}
const statusKeys = ["priority","working","blocked","heat","growth","hot","steady","opportunity","multi","mismatch","missing","pending","open","linked","recorded","discovered"] as const;
type Filter = typeof statusKeys[number];
type Path = Partial<Record<Dimension,string>>;
export function readFilters(params: URLSearchParams) {
  const path: Path = {};
  const stage=params.get("filter")==="review"?"pending":params.get("stage");
  for (const key of dimensionKeys) {
    const value = params.get(key);
    if (value) path[key]=value.slice(0,500);
  }
  return {
    path, exact:params.get("exact")==="1", scope:fixed(params.get("scope"),["priority","all","history"]), search:(params.get("q")||"").slice(0,500),
    status:fixed(params.get("filter"),["all",...statusKeys]) as "all" | Filter, language:params.get("lang")?.slice(0,24)||"",
    stage:fixed(stage==="research" || stage==="review"?"pending":stage,["all","recorded","pending","made","discovered"]) as "all" | "recorded" | Stage,
    page:Math.max(1, Math.floor(Number(params.get("page"))) || 1),
    view:fixed(params.get("group"),["terms",...dimensionKeys]) as "terms" | Dimension,
    sort:fixed(params.get("sort"),["","impressions","clicks","position","growth","heat","ctr","priority"]),
    entry:params.get("entry")||"",
  };
}
function matches(row: Term, text:string) {
  const has=(x:string) => x.toLocaleLowerCase().includes(text);
  return [row.text,row.language,row.topic,row.intent,row.category,row.country,countryLabel(row.country)].some(has)
    || [...row.pages.keys()].some(u=>has(u.split("?",1)[0]))
    || Boolean(row.source && ([...row.source.planned,...row.source.delivered].some(u=>has(urlInfo(u).url)) || [...row.source.termIds].some(has)
      || row.source.evidence.some(e=>e.intake?.secondary.some(has) || e.intake?.aliases?.some(has) ||
        e.intake?.originalTaskId && has(e.intake.originalTaskId) ||
        e.selection && (has(e.selection.topic) || e.selection.secondary.some(has)))));
}
export function groupRows(terms: Term[], field: Dimension) {
  const groups = new Map<string,Term[]>();
  for (const t of terms) {
    const k = t[field];
    const group = groups.get(k) || [];
    group.push(t); groups.set(k,group);
  }
  return Array.from(groups, ([key,rows])=>{
    const stats = sum(rows.map(r=>r.stats));
    const compare = rows.filter(r=>r.weeks[2] && r.weeks[3]);
    const before = sum(compare.map(r=>r.weeks[2])), after = sum(compare.map(r=>r.weeks[3]));
    const comparable = compare.length * 5 >= rows.length * 4;
    const changes = trend([null,null,before,after],null);
    return { key,label:termLabel(rows[0],field),total:rows.length,measured:rows.filter(t=>t.stats).length,
      hot:rows.filter(hasHeat).length,prioritized:rows.filter(r=>r.priority).length,unknown:rows.filter(r=>!r.language).length,stats,before,after,
      compared:compare.length,comparable,signals:{hot:comparable&&changes.hot,growth:comparable&&changes.growth} };
  });
}
const samples = new WeakMap<Term,Term["stats"]>();
function displayMeasure(t: Term) {
  if(t.stats)return t.stats;
  if(!samples.has(t)){
    let best: Term["stats"]=null;
    for(const group of t.pages.values()) for(const m of group.values())
      if(!best||m.clicks>best.clicks||m.clicks===best.clicks&&m.impressions>best.impressions)best=m;
    samples.set(t,best);
  }
  return samples.get(t);
}
function visibleSeries(t: Term) {
  const {id,text,country,category,topic,intent,language,conflict,savedTopic,savedCategory,stats,weeks,signals,recorded,mismatch}=t;
  // The leading page is a separate byPage observation, never a property total.
  const leadingPage=displayMeasure(t)??undefined;
  return {pageSample:stats?undefined:leadingPage,id,text,country,name:countryLabel(country),category,topic,intent,language,conflict,savedTopic,savedCategory,
    stats,weeks,signals,recorded,mismatch,researchCount:t.research?.length||0,priority:t.priority,progress:progress(t),marker:t.marker,stage:t.stage,delivery:t.delivery,plannedWeek:t.plannedWeek,plannedDate:t.plannedDate,
    shown:t.pages.size,bound:primaryUrls(t.source).size};
}
type Group = ReturnType<typeof groupRows>[number];
function sortValue(r:Term | Group, sort:string) {
  if (sort==="priority") return "prioritized" in r?r.prioritized:r.priority?.rank||0;
  if (sort==="heat") return "hot" in r?r.hot:Number(hasHeat(r));
  if (sort==="growth") {
    const before = "weeks" in r ? r.weeks[2] : r.comparable ? r.before : null;
    const after = "weeks" in r ? r.weeks[3] : r.after;
    return before && after ? after.impressions - before.impressions : -Infinity;
  }
  const m="pages" in r?displayMeasure(r):r.stats;
  if (!m) return -Infinity;
  if (sort==="position") return -m.position;
  if (sort==="ctr") return m.clicks / m.impressions;
  return sort==="clicks"?m.clicks:m.impressions;
}
const order = (sort:string) => (a:Term|Group,b:Term|Group) => sortValue(b,sort)-sortValue(a,sort) ||
  (b.stats?.impressions||0)-(a.stats?.impressions||0) || ("id" in a ? a.id : a.key).localeCompare("id" in b?b.id:b.key);
function carried(t:Term) {
  const day=t.plannedDate;
  return !!day && !!t.source?.evidence.some(e=>e.date===day && (e.week || e.basis==="intake") &&
    (e.carryReason || e.intake?.carriedFrom || e.intake?.carryReason ||
      e.originalDate && e.originalDate<day || e.intake?.originalDate && e.intake.originalDate<day));
}
function pendingOrder(a:Term,b:Term) {
  if (!!a.plannedDate!==!!b.plannedDate) return a.plannedDate?-1:1;
  const date=(a.plannedDate || "").localeCompare(b.plannedDate || "");
  return date || Number(carried(b))-Number(carried(a)) || a.id.localeCompare(b.id);
}
function tree(terms:Term[],path:Path) {
  const levels: { field: Dimension; rows: Pick<Group,"key"|"label"|"total"|"hot">[] }[] = [];
  let current = terms;
  for (const field of dimensionKeys) {
    const counts=new Map<string,{key:string;label:string;total:number;hot:number}>();
    for(const t of current){
      const key=t[field];
      const item=counts.get(key)??{key,label:termLabel(t,field),total:0,hot:0};
      item.total++;
      if(hasHeat(t))item.hot++;
      counts.set(key,item);
    }
    const list = [...counts.values()].sort((a,b)=>{
      const priority = (k:string) => field==="country" && markets.includes(k)?markets.indexOf(k):markets.length;
      return priority(a.key)-priority(b.key) || b.hot-a.hot || b.total-a.total || a.label.localeCompare(b.label);
    });
    const rows=list.map(({key,label,total,hot})=>({key,label,total,hot}));
    const active=path[field];
    if (active && !rows.some(r=>r.key===active)) {
      rows.unshift({key:active,label:field==="country"?countryLabel(active):active,total:0,hot:0});
    }
    levels.push({field,rows});
    const expanded=path[field];
    if (!expanded) break;
    current = current.filter(t=>t[field]===expanded);
  }
  return levels;
}
function urlInfo(url:string) {
  // Raw URLs stay in the private archive. Keep distinct parameterised pages
  // distinct but never reflect query strings or text fragments in the browser.
  const u=new URL(url);
  const hidden=!!u.search || u.hash.includes(":~:") || /@|%40/i.test(u.hash);
  u.search="";if(hidden)u.hash="";
  return {url:u.href, hidden};
}
function intakeDetails(row:ContentIntake){
  const {originalId,originalTaskId,originalDate,dueDate,carryReason,carriedFrom,secondary,missing,claimed}=row;
  return {originalId,originalTaskId,originalDate,dueDate,carryReason,carriedFrom,secondary,missing,claimed,
    sources:row.sources.map(({tag,label,ref,eventAt,eventKind,intakeAt})=>({
      tag,label,ref:ref.split("?",1)[0],eventAt:eventKind==="reconciliation"?null:eventAt,intakeAt,
    }))};
}
function detail(t: Term,active:boolean) {
  const source=t.source, bound=primaryUrls(source);
  const targetInfo=(url:string)=>({...urlInfo(url),planned:!!source?.pendingPages.has(baseUrl(url))});
  const pages = Array.from(t.pages,([url,rows])=>({
    ...urlInfo(url),target:bound.has(url),stats:rows.get(url) || null,
    fragments:[...rows].filter(([v])=>v!==url).map(([v,stats])=>({...urlInfo(v),stats})),
  })).sort((a,b)=>Number(b.target)-Number(a.target)||(b.stats?.impressions||0)-(a.stats?.impressions||0));
  const ranks = [...source?.ranks||[]].sort((a,b)=>Date.parse(b.checkedAt)-Date.parse(a.checkedAt));
  const related=new Set([...(source?.planned||[]),...(source?.delivered||[])]);
  for (const url of bound) related.delete(url);
  return { ...visibleSeries(t), planRecord:t.planRecord, pages, boundPages:[...bound].map(targetInfo), related:[...related].map(targetInfo),
    research:t.research?.map(({pageUrl,relatedPages,...item})=>({...item,
      page:pageUrl?urlInfo(pageUrl):null,related:relatedPages.map(urlInfo)}))||[],
    evidence:active?(source?.evidence||[]).map(({intake,...p})=>({...p,url:p.url?urlInfo(p.url).url:"",
      intake:intake?intakeDetails(intake):undefined})):[],
    ranks:ranks.map(r=>({...r,url:r.url?urlInfo(r.url).url:""})),
    languages:[...source?.languages||[]], languagesFrom:[...source?.languagesFrom||[]],
    configured:[...source?.catalogLanguages||[]], topics:Array.from(source?.topicNames||[],([id,name])=>({id,name})),
    bindings:Array.from(source?.bindings.values()||[],b=>({...b,...(b.url?targetInfo(b.url):{url:"",hidden:false,planned:false})})),
    taskIds:[...source?.termIds||[]] };
}
// Keep outreach history attached to its actual destination. A matching query
// alone says nothing about a planned article, even within the same market.
function destinations(t: Term, rows: DirectoryRow[]) {
  const groups=new Map<string,DirectoryRow[]>();
  const own=new Set([...primaryUrls(t.source)].map(url=>exactTarget({url})).filter(Boolean));
  for(const url of own)groups.set(url,[]);
  for(const row of rows) {
    const url=exactTarget(row);
    if (!groups.has(url))groups.set(url,[]);
    groups.get(url)!.push(row);
  }
  return [...groups].map(([url,items])=>({
    url, bound:own.has(url),planned:!!t.source?.pendingPages.has(url),
    statuses:linkSummary(items),total:items.length,live:items.filter(row=>linkStage(row)==="live").length,
  }));
}
// A suggestion is backed by an observed query in the same site, market,
// topic and intent. Never copy its metrics into the candidate or assign a slot.
function researchCandidates(data:Library, now:Date) {
  const candidates=data.terms.filter(t=>t.stage!=="cancelled" && t.source?.catalog && !t.source.evidence.length);
  const today=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Los_Angeles"}).format(now);
  if (!data.end || data.end<shiftDay(today,-3) || data.end>=today || data.missing.length) return candidates;
  const strongest=new Map<string,NonNullable<Term["priority"]>>();
  const key=(t:Term)=>JSON.stringify([t.country,t.topic,t.intent]);
  for (const t of data.terms) {
    const before=t.weeks[2], after=t.weeks[3];
    if (!hasHeat(t) || !before || !after || !t.stats || t.conflict || t.mismatch ||
        !/^[A-Z]{2}$/.test(t.country) || t.topic.endsWith("待核") || t.intent==="意图待核") continue;
    const rank=t.signals.growth?3:t.signals.hot?2:1;
    const prior=strongest.get(key(t));
    if (!prior || rank>prior.rank || rank===prior.rank && (after.clicks>prior.after.clicks ||
        after.clicks===prior.after.clicks && after.impressions>prior.after.impressions))
      strongest.set(key(t),{id:t.id,text:t.text,before,after,rank});
  }
  return candidates.map(t=>({...t,priority:t.conflict?undefined:strongest.get(key(t))}));
}

function overdue(terms:Term[],currentWeek:string,planWeek:string) {
  return terms.flatMap((term):Term[]=>{
    const src=term.source;
    const held=src?.evidence.filter(p=>p.originalWeek===planWeek&&p.deferred&&!p.marker?.expired);
    if(src&&held?.length){
      const first=held[0],termIds=new Set(held.map(p=>p.taskId));
      const bindings=new Map([...src.bindings].filter(([,b])=>held.some(p=>p.taskId===b.taskId&&p.url===b.url)));
      return [{...term,stage:"deferred",delivery:held.some(p=>p.basis==="publication")?"published":"none",
        plannedDate:first.scheduledDate||first.date,marker:first.marker,planRecord:{week:planWeek,id:first.taskId},
        source:{...src,termIds,bindings,evidence:held,planned:new Set(),pendingPages:new Set(),
          delivered:new Set(held.filter(p=>p.basis==="publication").map(p=>p.url))}}];
    }
    const last=term.source?.evidence.flatMap(e=>e.week?[e.week]:[]).sort().at(-1);
    if (!last || last>=currentWeek) return [];
    const original=activeTerm(term,last);
    return original?.stage==="pending"?[original]:[];
  });
}

export function libraryPage(data: Library, params: URLSearchParams, now=new Date(), linkRows?:DirectoryRow[]) {
  const f=readFilters(params);
  const links=data.site==="flatkey.ai" && linkRows ? backlinkIndex(linkRows) : null;
  const matchesFor=(r:Term)=>links?.get(linkKey(r.country,r.text))||[];
  const collection=fixed(params.get("collection"),["assigned","candidates","overdue","history","observed","global"]);
  const active=params.get("mode")==="active" && collection==="assigned";
  const attributed=(r:Term,rows:DirectoryRow[])=>{
    if(!rows.length)return rows;
    const urls=primaryUrls(r.source);
    // Search-only terms without a page retain keyword-level history.
    if(!active && !urls.size)return rows;
    return rows.filter(row=>urls.has(exactTarget(row)));
  };
  const statusFields=(r:Term)=>{
    const all=matchesFor(r),own=attributed(r,all);
    return {links:links?linkSummary(own):null,otherLinks:all.length-own.length,
      linkPages:links&&all.length?destinations(r,all):[]};
  };
  const linkFilter=links?fixed(params.get("links"),[...Object.keys(backlinkStages),"any","none","other"]):"all";
  const linkCounts=Object.fromEntries([...Object.keys(backlinkStages),"any","none","other"].map(key=>[key,0]));
  const query=f.search.trim().toLocaleLowerCase();
  const currentWeek=workWeekDateRange(seoToday(now)).start;
  const requested=params.get("planWeek")||"";
  const planWeek=validRange({start:requested,end:requested}) && new Date(requested).getUTCDay()===5 &&
    requested>="2000-01-01" && requested<=shiftDay(currentWeek,730) ? requested : currentWeek;
  const choices=new Map([...data.planWeeks,currentWeek,planWeek].map(d=>[d,0]));
  const inScope=(r:Term)=>data.site!=="flatkey.ai" || f.scope==="all" || markets.includes(r.country)===(f.scope==="priority");
  const channel=active && data.site==="flatkey.ai" && params.get("channel");
  const origin=active && params.get("source");
  const day=active && params.get("day");
  const sourceTags=new Set<string>();
  if(origin)sourceTags.add(origin);
  const inChannel=(t:Term)=>!channel&&!origin&&!day || t.source?.evidence.some(e=>
    (t.stage!=="pending" || e.week || e.basis==="intake") &&
    (!channel || e.marker?.channel===channel || !e.marker && (e.selection?.channel===channel ||
      channel==="refresh" && e.rewrite || e.intake?.sources.some(s=>s.tag===channel))) &&
    (!origin || e.selection?.origin===origin || e.intake?.sources.some(s=>s.tag===origin)) &&
    (!day || (e.scheduledDate||e.date)===day));
  const inSearch=(t:Term)=>f.exact && f.search ? t.text===f.search : !query || matches(t,query);
  const inPath=(t:Term)=>dimensionKeys.every(key=>!f.path[key] || f.path[key]===t[key]);
  const statesFor=(t:Term)=>{
    const all=matchesFor(t), rows=attributed(t,all);
    const states=new Set<string>(["all",rows.length?"any":"none",...rows.map(linkStage)]);
    if(rows.length<all.length)states.add("other");
    return states;
  };
  const included=(t:Term)=>inScope(t)&&inChannel(t)&&inSearch(t)&&inPath(t)&&
    (!f.language || f.language===(t.language||"?"))&&(f.status==="all" || flags(t)[f.status])&&
    (linkFilter==="all" || statesFor(t).has(linkFilter));
  const activeRows:Term[]=[];
  // A pending rewrite supersedes the earlier delivery for this week only.
  // Every tab, count and filter uses that same market/query projection.
  if(active)for(const term of data.terms) {
    if(!term.source?.evidence.length)continue;
    const projected=activeTerm(term,planWeek,currentWeek);
    if(projected){
      activeRows.push(projected);
      for(const item of projected.source!.evidence){
        if(item.selection)sourceTags.add(item.selection.origin);
        for(const s of item.intake?.sources??[])sourceTags.add(s.tag);
      }
    }
    const planned=new Set(term.source.evidence.flatMap(p=>p.week?[p.week]:[]));
    if(term.source.evidence.some(e=>e.intake && (e.basis==="intake" || e.week)))planned.add(currentWeek);
    for(const week of planned){
      const other=week===planWeek?projected:activeTerm(term,week,currentWeek);
      if(other?.stage==="pending"&&included(other))choices.set(week,(choices.get(week)||0)+1);
    }
  }
  const weeks=active || collection==="overdue"?[...choices.keys()].sort().map(start=>({start,end:shiftDay(start,6),pending:choices.get(start)!})):[];
  // Research-only catalog entries and raw search evidence remain available
  // without making either a weekly assignment. Preserve exact research links.
  const universe=active ? activeRows : collection==="observed" || collection==="global"
    ? data.terms.filter(t=>t.pages.size || t.stats || t.weeks.some(Boolean))
    : collection==="candidates"
    ? researchCandidates(data,now)
    : collection==="overdue" ? overdue(data.terms,currentWeek,planWeek)
    : collection==="history"
      ? data.terms.filter(t=>!t.recorded || t.source?.evidence.some(e=>e.basis==="history" || e.week && e.week<currentWeek)
        || t.source?.bindings.size && !t.source.evidence.length)
      : data.terms;
  const scoped=universe.filter(t=>inScope(t)&&inChannel(t));
  const langCounts = new Map<string,number>();
  const searched = scoped.filter(r=>{
    if (!inSearch(r)) return false;
    const lang=r.language||"?";
    langCounts.set(lang,(langCounts.get(lang)||0)+1);
    return !f.language || f.language===lang;
  });
  const atStage=(t:Term)=>f.stage==="all" || (f.stage==="recorded" ? t.recorded : t.stage===f.stage);
  // Count unique terms, not placements. A term may have more than one status.
  const terms=links?searched.filter(t=>{
    const states=statesFor(t);
    if(inPath(t)&&atStage(t)&&(f.status==="all"||flags(t)[f.status]))
      for(const state of states)linkCounts[state]++;
    return states.has(linkFilter);
  }):searched;
  const stageCounts:{all:number;pending:number;made:number;discovered:number;cancelled?:number;deferred?:number}={all:0,pending:0,made:0,discovered:0};
  const counts = Object.fromEntries(statusKeys.map(k=>[k,0])) as Record<Filter,number>;
  let selected=0;
  const filtered=terms.filter(t=>{
    if (!inPath(t)) return false;
    const fs=flags(t);
    const match=f.status==="all" || fs[f.status];
    if (match) { stageCounts.all++; stageCounts[t.stage]=(stageCounts[t.stage]||0)+1; }
    if (!atStage(t)) return false;
    selected++;
    for (const key of statusKeys) if (fs[key]) counts[key]++;
    return match;
  });
  const hot = filtered.filter(hasHeat).sort((a,b)=>Number(b.signals.growth)-Number(a.signals.growth)
    || Number(b.signals.hot)-Number(a.signals.hot) || order("growth")(a,b));
  const preview=hot.length ? [hot[0], hot.find(t=>t.text!==hot[0].text) || hot[1]].filter(Boolean) : [];
  const byMetric=order(f.sort || "impressions");
  const group=f.view==="terms"?null:groupRows(filtered,f.view).sort(byMetric);
  const total=group?group.length:filtered.length, maxPage=Math.max(1,Math.ceil(total/size));
  const page=Math.min(f.page,maxPage), from=(page-1)*size;
  const chosen=f.entry?filtered.find(r=>r.id===f.entry):undefined;
  const byDate=active && f.stage==="pending" && !f.sort;
  const visible=group ? [] : filtered.sort(byDate?pendingOrder:byMetric).slice(from,from+size);
  const entryDetail=(chosen:Term)=>({...detail(chosen,active || collection!=="assigned"),...statusFields(chosen),linkPages:links?destinations(chosen,matchesFor(chosen)):[],
      placements:matchesFor(chosen).map(row=>{
        const {id,name,status,reply,replyDate,replySummary}=row;
        return {id,name,status,reply,replyDate,replySummary,url:exactTarget(row)};
      }),
    });
  // Keep the list request bounded. Direct links and oversized records can
  // still use the ordinary filtered, single-entry lookup.
  const details:Record<string,ReturnType<typeof entryDetail>>={};
  if(!params.has("entry") && params.get("details")==="page"){
    let remaining=256*1024;
    for(const term of visible){
      const item=entryDetail(term);
      const bytes=Buffer.byteLength(JSON.stringify(item))+term.id.length+4;
      if(bytes>remaining)continue;
      details[term.id]=item;
      remaining-=bytes;
    }
  }
  const {end,start,dates,missing,observed,catalogAt,warnings,local}=data;
  return {
    ...(data.historyDeferred?{historyDeferred:true}:{}),
    site:data.site,traffic:data.traffic,collection,end,start,dates,missing,observed,catalogAt,warnings,local,plan:scoped.filter(t=>t.recorded&&(!active||atStage(t))).length,
    universe:active?universe.filter(atStage).length:universe.length,scopeTotal:active?scoped.filter(atStage).length:scoped.length,selected,matched:filtered.length,counts,stage:f.stage,stageCounts,
    currentWeek,planWeek,weeks,sourceTags:[...sourceTags].sort(),linkFilter,linkCounts,linksAvailable:!!links,
    languages:[...langCounts.entries()].sort((a,b)=>b[1]-a[1]),
    tree:tree(terms.filter(atStage),f.path),hot:preview.map(visibleSeries),hotCount:hot.length,
    totals:sum(filtered.map(t=>t.stats)),measured:filtered.filter(t=>t.stats).length,comparable:filtered.filter(t=>t.weeks[2] && t.weeks[3]).length,
    rows:visible.map(t=>({...visibleSeries(t),...statusFields(t)})),
    groups:group?.slice(from,from+size)||[],page,maxPage,total,size,
    details, detail:chosen ? entryDetail(chosen) : null,view:f.view,
  };
}
export type LibraryPage = ReturnType<typeof libraryPage>;
