"use strict";
// Only original, receipt-bound research enters the view. Private excerpts, working
// notes, raw results and drafts stay outside the platform archive.
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const {isDeepStrictEqual:same}=require("node:util"),{createHash}=require("node:crypto");
const hash=b=>createHash("sha256").update(b).digest("hex");
const hex=/^[a-f0-9]{64}$/;
const states=new Set(["optimize_original","preserve","linked_different_intent","new_intent_task"]);
const followUp=new Set(["revise","passed","ready_for_original_release","verified","observing","observed"]);
const stamp=t=>typeof t==="string"&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(t)&&Number.isFinite(Date.parse(t));
function read(file,expected){
  const stat=fs.lstatSync(file);
  assert(stat.isFile()&&stat.size>0&&stat.size<=16000000&&fs.realpathSync(file)===file,"unsafe_ctr_case");
  const raw=fs.readFileSync(file);
  if(expected)assert(hex.test(expected)&&hash(raw)===expected,"ctr_source_changed");
  return raw;
}
function validateResults(serp,checkedAt){
  const seen=Date.parse(serp.observedAt),until=Date.parse(serp.validThrough),at=Date.parse(checkedAt);
  assert(stamp(serp.observedAt)&&stamp(serp.validThrough)&&stamp(checkedAt)&&seen<=at&&at<=until&&
    until-seen<=14*86400000&&serp.exact===true&&serp.engine==="Google"&&["browser","verified-archive"].includes(serp.source)&&
    ["mobile","desktop"].includes(serp.device),"invalid_ctr_search");
  const ranks=serp.results;
  assert(ranks.length===10&&new Set(ranks.map(r=>r.bodyHash)).size===10&&new Set(ranks.map(r=>r.url)).size===10,"incomplete_ctr_search");
  return ranks.map((r,i)=>{
    const u=new URL(r.url);
    assert(r.rank===i+1&&r.organic===true&&r.opened===true&&stamp(r.openedAt)&&seen<=Date.parse(r.openedAt)&&
      Date.parse(r.openedAt)<=at&&u.protocol==="https:"&&!u.username&&!u.password&&!u.hash&&
      r.excerpt.trim().length>=35&&r.bodyHash===hash(r.excerpt),"invalid_ctr_rank");
    // Retain the public host only. URLs can contain query strings or account paths.
    return u.hostname;
  });
}
function reviewedCases(root,report,originals,state){
  root=path.resolve(root);
  const reviews=[];
  const base=path.join(root,"cases"),day=report.day;
  for(const row of [...report.queue,...report.blocked]){
    const head=state.heads[row.id];
    if(!head||!states.has(head.state)&&!followUp.has(head.state))continue;
    const item=originals.get(row.id);
    assert(row.id==="ctr-"+hash(JSON.stringify(["flatkey.ai",item.url])).slice(0,28));
    const dir=path.join(base,row.id,"research-"+day.replaceAll("-",""));
    const requestFile=path.join(dir,"research.json");
    // An older head can survive in the shared queue. Never date it as today's review.
    if(!fs.existsSync(requestFile))continue;
    const request=read(requestFile),doc=JSON.parse(request),requestId=hash(request);
    const receipt=JSON.parse(read(path.join(root,"receipts",row.id,requestId+".json")));
    const prior=receipt.result;
    assert(doc.id===row.id&&hex.test(doc.itemHash)&&doc.itemHash===row.evidence&&receipt.request===requestId&&
      typeof receipt.manual==="boolean"&&head.releaseAllowed===false&&prior.releaseAllowed===false&&prior.parentId===row.id&&
      (same(prior,head)||followUp.has(head.state)&&prior.state==="optimize_original"&&prior.id===head.id&&
        prior.sourceHash===head.sourceHash&&prior.evidenceHash===head.evidenceHash&&prior.url===head.url)&&
      head.url===row.url&&row.url===item.url&&head.sourceHash===doc.original.sha256&&head.evidenceHash===doc.research.sha256&&
      hex.test(head.sourceHash)&&hex.test(head.evidenceHash)&&doc.original.path==="original.md"&&doc.research.path==="evidence.json",
      "unverified_ctr_case");
    const checked=Date.parse(receipt.checkedAt);
    assert(stamp(receipt.checkedAt)&&new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Shanghai"}).format(checked)===day,
      "wrong_ctr_case_day");
    read(path.join(dir,"original.md"),head.sourceHash);
    const e=JSON.parse(read(path.join(dir,"evidence.json"),head.evidenceHash));
    const hits=item.localQueries.filter(q=>q.rawQuery===e.rawQuery&&q.country===item.country&&q.landing===item.url);
    assert(hits.length===1&&same(hits[0],e.segment)&&e.id===item.id&&e.url===item.url&&e.sourceHash===head.sourceHash&&
      e.canonical===item.url&&e.status===200&&e.targetIndexable===true&&e.duplicateChecked===true&&e.incomingChecked===true&&
      e.country===item.country&&e.language===item.language&&e.queryLanguage===item.language&&
      e.serp.rawQuery===e.rawQuery&&e.serp.language===e.language&&e.serp.country===item.country,"ctr_segment_changed");
    const p=e.segment;
    assert(p.end===report.final&&p.start===item.primary.start&&p.source==="byPage.country.query"&&
      (p.queryLanguage==="unknown"||p.queryLanguage.split("-")[0]===e.language),"ctr_unverified_market");
    const decision=e.decision==="different"?(e.existingTask?"linked_different_intent":"new_intent_task"):
      e.decision==="protect"?"preserve":e.decision==="same"?"optimize_original":null;
    assert(prior.state===decision,"ctr_route_changed");
    if(e.decision==="different"){
      const intent=state.intents[head.id];
      assert(head.rawQuery===p.rawQuery&&head.id===(e.existingTask||head.id)&&intent?.releaseAllowed===false&&
        intent.origins.some(o=>o.parent===row.id&&o.url===row.url&&o.rawQuery===p.rawQuery&&o.country===e.country&&
          o.language===e.language&&o.queryLanguage===e.queryLanguage),"unverified_ctr_intent");
    }else assert(head.id===row.id);
    const domains=validateResults(e.serp,receipt.checkedAt);
    const out={id:item.id,url:item.url,country:e.country,language:e.language,queryLanguage:p.queryLanguage,
      query:p.rawQuery,leadingQuery:item.primary.rawQuery,impressions:p.impressions,clicks:p.clicks,
      position:p.position,days:p.observedDays,decision,relatedId:e.decision==="different"?head.id:null,
      mode:receipt.manual?"manual":"daily",checkedAt:new Date(checked).toISOString(),
      searchedAt:new Date(e.serp.observedAt).toISOString(),device:e.serp.device,domains};
    // Only a separately checked, version-bound public summary is eligible.
    const file=path.join(root,"summaries",day,row.id+".json");
    if(fs.existsSync(file)){
      const summary=JSON.parse(read(file));
      assert(summary.id===row.id&&summary.request===requestId&&summary.evidence===head.evidenceHash&&
        summary.releaseAllowed===false&&summary.locale==="zh-CN"&&summary.decision===decision&&
        summary.copyHash===hash(JSON.stringify([summary.finding,summary.next])),"ctr_summary_changed");
      out.finding=summary.finding;out.next=summary.next;
    }
    reviews.push(out);
  }
  return reviews.sort((a,b)=>a.id.localeCompare(b.id));
}
module.exports={reviewedCases};
