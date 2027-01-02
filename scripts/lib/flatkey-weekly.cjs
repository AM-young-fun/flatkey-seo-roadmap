"use strict";
const { isSeoWorkday }=require("./seo-workday.cjs");
const { FROM:toolFrom, toolUnit, toolNeedsResearch }=require("./flatkey-tool-day.cjs");
const {approvedExtra,approvedJapan,burstSlots,current,validateStory,JP_FROM,locale:locales,fixedSlots,historicalSlots}=require("./flatkey-signals.cjs");
const {hasBlogYear}=require("./flatkey-blog-url.cjs");
const {classify}=require("./flatkey-editorial-mix.cjs");
const START="2026-12-18";
const POLICY="locale-workdays-v1";
const EDITORIAL="flatkey-editorial-v2",CUTOVER="2026-12-21";
const stamp=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Shanghai"});
const day=t=>Number.isFinite(Date.parse(t))?stamp.format(new Date(t)):"";
const shift=(d,i)=>new Date(Date.parse(d)+86400000*i).toISOString().slice(0,10);
const friday=d=>shift(d,-((new Date(d).getUTCDay()+2)%7));
const released=new Set(["published","verified","observing"]);
const started=new Set(["drafting","review_pending","approved"]);
const claimed=t=>started.has(t.status)||Boolean(day(t.draftStartedAt));
const reservedId="seo-20261221-flatkey-us-uncensored-llm-api-pricing-comparison";
const approvedTool="https://flatkey.ai/compute/gpu-training-cost-calculator";
function category(t) {
  if(t?.siteDomain!=="flatkey.ai" || t.channel==="product" || t.channel==="github" || t.loopWork ||
      t.workClass==="internal_linking")return;
  if(t.kind==="blog")return "new";
  if(t.kind==="optimization" && (t.pageType==="blog" || /\/blogs?\//i.test(t.pageUrl||"")))return "refresh";
  if(t.kind==="landing" || t.kind==="cluster")return "tool";
}
function managed(t) {
  return !!category(t) && day(t.dueAt)>=START;
}
function canonical(raw) {
  try {
    const u=new URL(raw);
    if(u.origin==="https://flatkey.ai"&&raw===u.origin+u.pathname&&!u.pathname.includes("//")&&u.pathname!=="/")return u.pathname;
  }catch{return "";}
  return "";
}
function localeFor(t) {
  if(!Object.hasOwn(locales,t.country))return "";
  if(t.country==="JP"&&(day(t.dueAt)<JP_FROM||t.wordLanguage!=="ja"||
    t.queryLanguage!==undefined&&t.queryLanguage!=="ja"))return "";
  const locale=locales[t.country], prefix=locale.slice(0,2);
  const match=x=>typeof x==="string" && [prefix,locale?.toLowerCase()].includes(x.replace("_","-").toLowerCase());
  return locale&&match(t.language)&&(!t.wordLanguage||match(t.wordLanguage))?locale:"";
}
function qualification(t,existing=new Set()) {
  const issue=scopeIssue(t,existing);
  return issue||(category(t)==="new"&&hasBlogYear(t.pageUrl)?"unconfirmed":"");
}
// An existing publication consumes its original capacity even when its URL
// can no longer be proposed for a new article.
function scopeIssue(t,existing=new Set()) {
  const kind=category(t),path=canonical(t.pageUrl);
  if(!kind || !path || !t.keyword?.trim() || !t.id || !day(t.dueAt) || !isSeoWorkday(new Date(t.dueAt)))return "unconfirmed";
  if(kind==="tool"){
    if(existing.has(t.pageUrl)||t.pageFollowUp||/locali[sz]ation|translation/i.test(t.id)||
       /^\/[a-z]{2}(?:-[a-z]{2})?\//i.test(path))return "existing";
    // A path containing 'tools' can also be a marketing article. Require an
    // explicit tool record, or the pinned, already researched calculator.
    if(t.kind!=="landing" || (t.pageType!=="tool" && !(t.id==="seo-20261225-flatkey-us-gpu-training-cost-calculator"&&
       t.pageUrl===approvedTool&&t.country==="US"&&t.language==="en")) || /^\/(?:blog|models|prompts)(?:\/|$)/.test(path))return "not_tool";
    return "";
  }
  const locale=localeFor(t);
  if(!locale)return "market";
  const base=locale==="en-US"?"":"/"+locale.slice(0,2);
  if(!path.startsWith(base+"/blog/")||!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(path.slice(base.length+6)))return "unconfirmed";
  if(kind==="new"&&existing.has(t.pageUrl))return "existing";
  return "";
}
function workdays(start) {
  return Array.from({length:7},(_,i)=>shift(start,i)).filter(d=>isSeoWorkday(new Date(d+"T12:00:00+08:00")));
}
function weekTemplate(start) {
  const dates=workdays(start);
  const slots=start>=JP_FROM?dates.flatMap(fixedSlots):dates.flatMap(date=>Object.entries(locales).flatMap(([country,language])=>
    country==="JP"?[]:["new","refresh"].map(kind=>({date,kind,country,language,taskId:null}))));
  return {start,end:shift(start,6),dates,slots,toolCap:dates.length?2:0};
}
function priority(t) {
  if(claimed(t))return 0;
  // Keep the explicitly dated pilot. Its price check is still required and
  // the reserved slot gives it no extra capacity or publication permission.
  if(t.id===reservedId&&t.dueAt==="2026-12-22T14:15:00+08:00"&&t.capacityClass==="authorized_uncensored_extra")return 1;
  if(t.capacityClass==="authorized_hotspot_extra")return 2;
  return 3;
}
const compare=(a,b)=>priority(a)-priority(b)||Date.parse(a.dueAt)-Date.parse(b.dueAt)||a.id.localeCompare(b.id);
function latestPlans(plans) {
  const latest=new Map();
  for(const p of plans) {
    const prior=latest.get(p.weekStart);
    if(!prior||(p.updatedAt||"")>(prior.updatedAt||"")||p.updatedAt===prior.updatedAt&&p.version>prior.version)latest.set(p.weekStart,p);
  }
  const scheduled=new Map();
  for(const p of latest.values()) {
    const r=p.targets?.executionRange;
    if(!r||!day(r.start)||r.start<START||friday(r.start)!==r.start||shift(r.start,6)!==r.end||
       ![shift(r.start,-4),shift(r.start,3)].includes(p.weekStart)||!["scheduled","reviewed"].includes(p.status)||
       !Array.isArray(p.taskIds)||p.targets.cadence!=="growth")continue;
    // Two stores cannot each award a full set of slots.
    if(!scheduled.has(r.start))scheduled.set(r.start,[]);
    scheduled.get(r.start).push(p);
  }
  return scheduled;
}
function editorialSlots(start) {
  return workdays(start).filter(d=>d>=CUTOVER).flatMap(fixedSlots);
}
function agendaSlots(start,orders,archived=false) {
  const legacy=archived&&start===JP_FROM;
  const slots=legacy?workdays(start).flatMap(historicalSlots):editorialSlots(start);
  for(const o of orders){
    if(!approvedJapan(o))continue;
    // The original reviewed JP order already occupies the native JP slot.
    // Replaying a sealed three-market calendar still needs the ES→JP transfer.
    if(!legacy&&o.date>=JP_FROM){
      if(!slots.some(x=>x.date===o.date&&x.country==="JP"&&x.index===o.index&&x.lane==="extra")||
         orders.some(other=>other!==o&&other.date===o.date&&other.country==="JP"&&other.index===o.index))
        throw Error("japanese_slot_conflict");
      continue;
    }
    const s=slots.find(x=>x.date===o.date&&x.country===o.japanApproval.originalCountry&&
      x.index===o.index&&x.lane==="extra");
    if(!s||orders.some(other=>other!==o&&other.date===s.date&&other.country===s.country&&other.index===s.index)||
      slots.some(x=>x.date===s.date&&x.country==="JP"))throw Error("japanese_slot_conflict");
    s.country="JP";
    s.language=locales.JP;
  }
  return slots;
}
function matchesTask(slot,task) {
  return !slot.lane||slot.kind==="refresh"||slot.lane===(task.capacityClass?.startsWith("authorized_")?"extra":"regular");
}
// The source query has to be on the order before a claim. A title or claim-time guess cannot bind it.
function hasEditorialEvidence(order, now) {
  const evidence = order.intake;
  const locale = locales[order.country];
  if (!locale || !evidence || !order.keyword?.trim() || order.keyword !== order.keyword.trim() ||
      order.keyword === order.title || order.country === "JP" && order.date < JP_FROM && !approvedJapan(order) ||
      ![locale,locale.slice(0,2)].includes(order.queryLanguage) ||
      evidence.country !== order.country || evidence.raw !== order.keyword ||
      evidence.language !== order.queryLanguage || evidence.target !== order.pageUrl ||
      !evidence.intent?.trim() || !evidence.source?.trim() || !evidence.observed ||
      ![order.sourceHash,evidence.sourceReceipt,evidence.duplicateCheckHash].every(v=>/^[a-f0-9]{64}$/.test(v)) ||
      evidence.duplicateCheckHash === evidence.sourceReceipt || evidence.duplicateCheckHash === order.sourceHash ||
      evidence.pending !== 0 || evidence.redirected !== false) return false;
  const observed = Date.parse(evidence.observed);
  if (!Number.isFinite(observed) || observed > +now || +now-observed > 28*86400000) return false;
  const path = canonical(order.pageUrl);
  const prefix = (order.country === "US" ? "" : "/" + locale.slice(0,2)) + "/blog/";
  if (!path || !path.startsWith(prefix) || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(path.slice(prefix.length))) return false;
  if (order.lane === "refresh") return evidence.cmsMatches === 1 && evidence.inSitemap === true &&
    !!evidence.originalCmsId?.trim() && /^[a-f0-9]{64}$/.test(evidence.currentVersion);
  return !hasBlogYear(order.pageUrl) && evidence.cmsMatches === 0 && evidence.inSitemap === false &&
    !evidence.originalCmsId && !evidence.currentVersion &&
    (!order.story || order.story.marketHash === evidence.sourceReceipt) &&
    (!order.flexApproval || approvedExtra(order) && evidence.sourceReceipt === order.flexApproval.marketHash &&
      evidence.observed === order.flexApproval.observedAt && evidence.intent === order.flexApproval.intent);
}

// An advance review reserves an original day. The writer still needs a fresh
// intake and a separate claim on that day, before any drafting can start.
function prewritingApproved(order, now) {
  if(require("./editorial-advance-qualification.cjs").futureQualified(order,now))
    return hasEditorialEvidence(order,now);
  if (order.state !== "research" || order.taskId || order.runId || order.intake || order.story ||
      order.carriedFrom || order.reason || order.draftHash || order.evidenceHash || order.manualRecovery ||
      !order.keyword?.trim() || order.keyword === order.title || !order.pageUrl ||
      !/^[a-f0-9]{64}$/.test(order.sourceHash) || order.date < stamp.format(now)) return false;
  const approval = order.glossaryApproval ?? order.japanApproval ?? order.flexApproval;
  if (!approval || !day(order.date) || !(Date.parse(approval.checkedAt) <= +now) ||
      friday(day(approval.checkedAt)) !== friday(order.date)) return false;
  const locale = locales[order.country];
  if (!locale || ![locale,locale.slice(0,2)].includes(order.queryLanguage)) return false;
  const prefix = (order.country === "US" ? "" : "/" + locale.slice(0,2)) + "/blog/";
  const path = canonical(order.pageUrl);
  if (!path || !path.startsWith(prefix) || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(path.slice(prefix.length))) return false;
  if (order.japanApproval || order.flexApproval) {
    return !order.glossaryApproval && approvedExtra(order) && !hasBlogYear(order.pageUrl);
  }
  const pins = [approval.sourceReceipt, approval.reviewHash, approval.evidenceHash,
    approval.duplicateCheckHash, approval.currentVersion, approval.marketHash, approval.nativeHash];
  return order.lane === "refresh" && order.type === "glossary" && !order.model &&
    order.date > day(approval.checkedAt) && approval.sourceReceipt === order.sourceHash &&
    !!approval.originalCmsId?.trim() && !!approval.reviewer?.trim() && approval.verdict === "pass" &&
    approval.independent === true && approval.localIntentVerified === true && approval.uniqueIntent === true &&
    approval.factsVerified === true && approval.targetVerified === true &&
    pins.every(pin=>/^[a-f0-9]{64}$/.test(pin)) && new Set(pins).size === pins.length;
}

// An agenda slot retains its identity even when it has no executable assignment.
function editorialReady(slot, task, now) {
  const o = slot.order;
  if (!o || o.manualRecovery || slot.gpuDeferred || o.researchOnly || slot.researchOnly ||
      slot.date !== o.date || slot.country !== o.country || slot.language !== locales[o.country] ||
      slot.lane !== o.lane || slot.index !== o.index || (slot.taskId ?? null) !== (o.taskId ?? null) ||
      slot.kind !== (o.lane === "refresh" ? "refresh" : "new")) return false;
  if (o.state === "research") return prewritingApproved(o, now);
  if (!hasEditorialEvidence(o, now)) return false;
  if (["extra","rapid"].includes(o.lane) && !approvedExtra(o) && !validateStory(o,now)) return false;
  if (o.taskId) {
    return o.state === "assigned" && task?.id === o.taskId && !task.deletedAt && !task.researchOnly &&
      ["ready","drafting","review_pending","approved"].includes(task.status) &&
      category(task) === slot.kind && task.country === o.country && localeFor(task) === slot.language &&
      day(task.dueAt) <= o.date && !qualification(task) &&
      task.keyword === o.keyword && task.wordLanguage === o.queryLanguage && task.pageUrl === o.pageUrl &&
      (o.lane !== "regular" || Boolean(task.keywordId && task.topicId));
  }
  return ["drafting","review","held"].includes(o.state) && Boolean(o.runId) &&
    /^[a-f0-9]{64}$/.test(o.evidenceHash) && o.evidenceHash !== o.sourceHash;
}

function editorialProjection(week,agenda,entries,existing,now) {
  const records=agenda?.orders||[];
  const slots=agendaSlots(week.start,records);
  const selected=new Map(records.filter(o=>o.taskId).map(o=>[o.taskId,o]));
  const ids=new Set(),pages=new Set(),terms=new Set();
  const items=week.items.filter(i=>i.week===week.start && i.original>=week.start);
  const toolDays=new Set();
  const reservedDays=new Set(items.filter(i=>i.kind==="tool"&&i.date&&(i.started||i.reason==="complete")).map(i=>i.date));
  let tools=0;
  for(const item of items) {
    if(item.reason==="complete"||item.started)continue;
    item.date=null;
    item.reason="superseded";
  }
  for(const item of items) {
    const t=entries.get(item.taskId);
    const order=selected.get(item.taskId);
    if(item.started || item.reason==="complete"){
      if(!item.date || item.date<CUTOVER){
        if(item.started&&item.reason!=="complete"){item.date=null;item.reason="in_progress";}
        continue;
      }
    } else {
      if(!order||!t)continue;
      if(t.keyword!==order.keyword||t.pageUrl!==order.pageUrl||item.country!==order.country||
        item.kind!=="tool" && (order.state!=="assigned" || !hasEditorialEvidence(order,now) ||
          t.wordLanguage!==order.queryLanguage || order.lane==="regular" && (!t.keywordId || !t.topicId))||
        item.country==="JP"&&item.kind!=="tool"&&order.queryLanguage!=="ja"||
        order.date<item.original||!week.dates.includes(order.date)||order.date<CUTOVER||
        t.status!=="ready"||qualification(t,existing)){item.reason="not_ready";continue;}
      item.date=order.date;item.reason="";
    }
    if(!t)continue;
    const fail=()=>{item.date=null;item.reason=item.started?"in_progress":"not_ready";};
    const query=JSON.stringify([item.country,t.keyword]);
    if(pages.has(t.pageUrl)||terms.has(query)){fail();continue;}
    if(item.kind==="tool"){
      if(item.date>=toolFrom && !item.started && item.reason!=="complete" &&
         (reservedDays.has(item.date)||toolDays.has(item.date))){
        item.date=null;item.reason="daily_tool_limit";continue;
      }
      if(tools>=week.toolCap || item.date>=toolFrom&&!item.started&&item.reason!=="complete"&&
         (order?.lane!=="tool"||!toolUnit(t))){fail();continue;}
      tools++;
      toolDays.add(item.date);
    }else{
      const slot=slots.find(s=>s.date===item.date&&s.country===item.country&&s.kind===item.kind&&!s.taskId&&
        (s.date<JP_FROM||matchesTask(s,t))&&(!order||order.index===s.index&&
          (s.date<JP_FROM||s.lane===order.lane&&s.date===order.date&&s.country===order.country)));
      if(!slot){fail();continue;}
      slot.taskId=t.id;
      if(order)slot.order=order;
      // Keep the exact agenda slot for audit and duplicate protection. Only
      // the execution projection loses its date when evidence expires.
      if(order?.story&&!current(order,now)&&item.reason!=="complete"){
        item.date=null;
        item.reason="expired";
      }
    }
    ids.add(item.taskId);pages.add(t.pageUrl);terms.add(query);
  }
  for(const order of records){
    if(order.lane==="tool"||order.taskId&&slots.some(s=>s.taskId===order.taskId))continue;
    const slot=slots.find(s=>s.date===order.date&&s.country===order.country&&s.index===order.index&&s.lane===order.lane);
    if(!slot||slot.taskId||slot.order)continue;
    slot.order=order;
    if(order.taskId){
      slot.taskId=order.taskId;
      slot.researchOnly=true;
    }
  }
  // Only create a burst row after a successfully admitted event. Regular
  // projections and the fixed daily target never gain a phantom vacancy.
  for(const s of burstSlots(records,week.dates)){
    s.order=records.find(o=>o.lane==="rapid"&&o.date===s.date&&o.country===s.country&&o.index===s.index);
    slots.push(s);
  }
  // A claimed draft from the old plan still uses capacity. Do not release
  // that slot or rewrite the authoritative record when reading an old agenda.
  const occupied=slots.flatMap(s=>{
    const t=s.taskId && entries.get(s.taskId), o=s.order;
    if(!t)return o?[o]:[];
    return [{...t,...o,date:s.date,index:s.index,title:[o?.title,t.title].filter(Boolean).join(" ")}];
  });
  const topics={Token:0,API:0,GPU:0,Other:0};
  for(const row of occupied)topics[classify(row)]++;
  const rapid=slots.flatMap(s=>s.order?.story?.kind==="rapid_hotspot"?[s.order]:[]);
  const count=kind=>slots.filter(s=>s.kind===kind&&(s.order||s.taskId)).length;
  const ready=kind=>slots.filter(s=>s.kind===kind && editorialReady(s,entries.get(s.taskId),now)).length;
  week.items=items;
  week.policy=EDITORIAL;
  week.agendaVersion=agenda?.version||0;
  week.slots=slots;
  week.dates=week.dates.filter(d=>d>=CUTOVER);
  week.summary={...week.summary,new:count("new"),refresh:count("refresh"),tool:items.filter(i=>i.kind==="tool"&&ids.has(i.taskId)).length,
    perKind:0,topics,gpuDeferred:0,newTarget:slots.filter(s=>s.kind==="new"&&s.lane!=="rapid").length,refreshTarget:slots.filter(s=>s.kind==="refresh").length,
    rapidEvents:new Set(rapid.map(o=>o.story.eventId)).size,rapid:rapid.length,
    burst:rapid.filter(o=>o.lane==="rapid").length,fixedNew:count("new")-rapid.filter(o=>o.lane==="rapid").length,
    regular:slots.filter(s=>s.lane==="regular"&&(s.taskId||s.order)).length,
    extra:slots.filter(s=>s.lane==="extra"&&(s.taskId||s.order)).length,
    readyNew:ready("new"),readyRefresh:ready("refresh"),
    research:slots.filter(s=>s.order?.state==="research"&&(!s.order.story||current(s.order,now))&&
      !editorialReady(s,entries.get(s.taskId),now)).length,
    superseded:items.filter(i=>i.reason==="superseded").length,reserve:0};
}
function buildWeeks({plans=[],tasks=[],publications=[],now=new Date(),agendas}={}) {
  const today=stamp.format(now);
  const scheduled=latestPlans(plans),weeks=[],existing=new Set(),byTask=new Map();
  for(const p of publications) {
    if(p.siteDomain!=="flatkey.ai"||!["published","verified"].includes(p.status)||!p.pageUrl||
       !day(p.publishedAt)||Date.parse(p.publishedAt)>now.getTime())continue;
    existing.add(p.pageUrl);
    if(!["translation","backfill_translation"].includes(p.kind))byTask.set(JSON.stringify([p.taskId,p.pageUrl,p.contentVersion]),p);
  }
  const entries=new Map();
  for(const t of tasks) {
    if(!managed(t)||t.deletedAt||!t.id)continue;
    const old=entries.get(t.id);
    if(!old||(old.version||0)<(t.version||0))entries.set(t.id,t);
  }
  const backlog=[];
  for(const [start,group] of [...scheduled].sort(([a],[b])=>a.localeCompare(b))){
    const week={policy:POLICY,...weekTemplate(start),releaseAllowed:false,planIds:group.map(p=>p.id),items:[]};
    weeks.push(week);
    const ids=new Set(group.flatMap(p=>p.taskIds));
    const jobs=[];
    for(const t of [...entries.values()].sort((a,b)=>a.id.localeCompare(b.id))){
      const original=day(t.dueAt);
      if(original<start||original>week.end)continue;
      const human=t.source==="human"&&(!t.capacityClass||t.capacityClass==="routine")&&category(t)!=="tool"&&!t.id.startsWith("seo-hotspot:");
      if(!ids.has(t.id)&&!human)continue;
      const kind=category(t), language=kind==="tool"?t.language:localeFor(t);
      const publication=byTask.get(JSON.stringify([t.id,t.pageUrl,t.contentVersion]));
      const delivered=!!publication||released.has(t.status);
      const completed=day(publication?.publishedAt)||day(t.updatedAt);
      const issue=qualification(t,existing);
      const entry={taskId:t.id,kind,country:t.country||"",language:language||"",original,week:start,date:null,reason:"",started:claimed(t)};
      week.items.push(entry);
      if(delivered) {
        entry.completed=completed;
        entry.reason="complete";
        // Only an exact, in-window delivery occupies a slot. In particular,
        // verified updates from Dec 11 never consume a future refresh.
        if(publication && completed>=start&&week.dates.includes(completed)&&!scopeIssue(t)){
          const slot=week.slots.find(s=>s.date===completed&&s.country===entry.country&&s.kind===kind&&!s.taskId&&matchesTask(s,t));
          if(slot||kind==="tool"){
            entry.date=completed;
            if(slot)slot.taskId=t.id;
          }
        }
      }else if(issue)entry.reason=issue;
      else if(!entry.started&&t.status!=="ready")entry.reason="not_ready";
      else if(kind==="tool" && !group.some(p=>p.targets.landing>0&&p.taskIds.includes(t.id)))entry.reason="not_tool";
      else if(entry.started&&day(t.draftStartedAt)>week.end){
        entry.reason="carried";backlog.push({t,entry});
      }else jobs.push({t,entry});
    }
    // Unstarted overflow rolls forward without moving dueAt or creating a
    // second task. Never consume a future slot twice for the same original.
    const carriedOver=backlog.filter(({entry})=>entry.week!==start);
    backlog.splice(0,backlog.length,...backlog.filter(({entry})=>entry.week===start));
    // The four-market week must not be populated from an older research queue.
    jobs.push(...carriedOver.filter(({entry})=>start<JP_FROM||entry.started||entry.kind==="tool"));
    jobs.sort((a,b)=>compare(a.t,b.t));
    const urls=new Set(),queries=new Set();
    const used=week.items.filter(row=>row.date);
    const toolDays=new Set(used.filter(row=>row.kind==="tool").map(row=>row.date));
    let tools=used.filter(row=>row.kind==="tool").length;
    const query=t=>JSON.stringify([t.country,t.keyword]);
    for(const item of used) {
      const task=entries.get(item.taskId);
      urls.add(task.pageUrl);queries.add(query(task));
    }
    for(const {t,entry:originalEntry} of jobs){
      const carried=originalEntry.week!==start;
      const entry=carried?{...originalEntry,week:start,reason:""}:originalEntry;
      if(urls.has(t.pageUrl)||queries.has(query(t))) {if(!carried)entry.reason="duplicate";continue;}
      const earliest=entry.started?day(t.draftStartedAt)||entry.original:entry.original;
      const available=date=>date>=entry.original && (entry.started?date===earliest:date>=today);
      const slot=week.slots.find(s=>s.country===entry.country&&s.kind===entry.kind&&!s.taskId&&matchesTask(s,t)&&available(s.date));
      const date=entry.kind==="tool"&&tools<week.toolCap?
        week.dates.find(d=>available(d)&&(d<toolFrom||entry.started||!toolDays.has(d))):slot?.date;
      if(!date) {
        const expires=["authorized_hotspot_extra","authorized_weekly_growth_extra"].includes(t.capacityClass);
        entry.reason=entry.started?"in_progress":expires?"expired":"reserve";
        if(entry.started?earliest>week.end:!expires)backlog.push({t,entry:originalEntry});
        continue;
      }
      if(carried)week.items.push(entry);
      entry.date=date;
      if(slot)slot.taskId=t.id;
      if(entry.kind==="tool"){tools++;toolDays.add(date);}
      urls.add(t.pageUrl);queries.add(query(t));
    }
    const count=kind=>week.items.filter(i=>i.kind===kind&&i.date).length;
    week.summary={new:count("new"),refresh:count("refresh"),tool:count("tool"),perKind:start<JP_FROM?week.dates.length*3:0,
      ...(start<JP_FROM?{}:{newTarget:week.slots.filter(s=>s.kind==="new").length,refreshTarget:week.slots.filter(s=>s.kind==="refresh").length}),
      reserve:week.items.filter(i=>i.reason==="reserve").length,started:week.items.filter(i=>i.started).length,
      earlier:week.items.filter(i=>i.reason==="complete"&&i.completed&&i.completed<start).length};
  }
  if(Array.isArray(agendas))for(const week of weeks) {
    editorialProjection(week,agendas.find(a=>a.start===week.start),entries,existing,now);
  }
  return weeks;
}
function executionMap(weeks) {
  const result=new Map();
  for(const w of weeks)for(const row of w.items)if(!result.has(row.taskId)||row.date)result.set(row.taskId,row);
  return result;
}
function allowedToday(t,weeks,now=new Date()) {
  if(!managed(t))return true;
  const source=(weeks||[]).filter(w=>[POLICY,EDITORIAL].includes(w.policy)&&w.releaseAllowed===false&&
    w.start===friday(stamp.format(now))&&w.end===shift(w.start,6));
  if(source.length!==1||!Array.isArray(source[0].items))return false;
  const slot=source[0].slots?.find(s=>s.taskId===t.id);
  if(slot?.gpuDeferred)return false;
  const order=slot?.order;
  if(order?.story&&!current(order,now))return false;
  if(source[0].policy===EDITORIAL && category(t)!=="tool" && (!slot || !editorialReady(slot,t,now)))return false;
  if(t.country==="JP"&&category(t)!=="tool"&&(!slot||order&&order.queryLanguage!=="ja"))return false;
  const row=executionMap(source).get(t.id);
  if(row?.kind==="tool" && stamp.format(now)>=toolFrom &&
     (!toolUnit(t)||toolNeedsResearch(t,row,stamp.format(now))||
      source[0].items.filter(i=>i.kind==="tool"&&i.date===row.date).length!==1))return false;
  return !!row&&!row.reason&&row.date===stamp.format(now)&&Date.parse(t.dueAt)<=now.getTime()&&
    row.kind===category(t)&&row.country===t.country&&row.original===day(t.dueAt)&&!qualification(t)&&
    row.language===(row.kind==="tool"?t.language:localeFor(t))&&isSeoWorkday(now)&&
    now.getTime()>=Date.parse(row.date+"T10:15:00+08:00");
}
module.exports={hasEditorialEvidence,prewritingApproved,editorialReady,START,POLICY,EDITORIAL,CUTOVER,JP_FROM,editorialSlots,agendaSlots,category,managed,localeFor,qualification,weekTemplate,buildWeeks,executionMap,allowedToday};
