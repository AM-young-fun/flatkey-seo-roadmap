"use strict";
// One allocation policy for editorial writes, scan hand-offs, and the read models.
const {isSeoWorkday}=require("./seo-workday.cjs");
const {hasBlogYear}=require("./flatkey-blog-url.cjs");
const JP_FROM="2026-12-25";
// The start of the four-market week and the existing civil-day rotation
// anchor are independent. Moving the anchor would reassign later orders.
const ROTATION_ANCHOR="2027-01-01";
const locale=Object.freeze({US:"en-US",ES:"es-ES",BR:"pt-BR",JP:"ja-JP"});
// Preserve the (date, country, index) identity. Rotate by civil day, not
// elapsed workdays, so the same date always owns the same six shared pairs.
function template(date,fourMarkets){
  const start=Date.parse(date+"T00:00:00+08:00");
  if(!Number.isFinite(start)||day(new Date(start))!==date||!isSeoWorkday(new Date(start)))return [];
  const offset=((Date.parse(date)-Date.parse(ROTATION_ANCHOR))/86400000%4+4)%4;
  return Object.entries(locale).flatMap(([country,language],market)=>{
    if(!fourMarkets&&country==="JP")return [];
    const extraPair=(market-offset+4)%4<2;
    return ["regular","extra","extra","refresh","refresh"].flatMap((lane,index)=>{
      if(fourMarkets&&index===(extraPair?4:2))return [];
      return [{date,kind:lane==="refresh"?"refresh":"new",country,language,lane,index,taskId:null}];
    });
  });
}
const fixedSlots=date=>template(date,date>=JP_FROM);
// For comparison with the archived December three-market calendar only.
const historicalSlots=date=>template(date,false);
const stamp=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Shanghai"});
const day=d=>stamp.format(d);
const hours=3600000;
const timestamp=value=>typeof value==="string"&&/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)$/.test(value)&&Number.isFinite(Date.parse(value));
const rapidPolicy=Object.freeze({maxAgeHours:72,eventsPerDay:null,eventsPerWeek:null,burstIndex:7});
function channel(order){
  if(order.story)return order.story.kind;
  if(order.lane==="extra")return order.model?"planned_model_series":"planned_hotspot";
  return order.lane==="rapid"?"unverified":order.lane;
}
function sourceUrl(value){
  try{
    const u=new URL(value);
    // Google Cloud declares localized public canonicals with this exact language parameter.
    const publicLocale=u.hostname==="cloud.google.com"&&/^\?hl=(?:en|es|pt|ja)$/.test(u.search);
    return u.protocol==="https:"&&u.hostname.includes(".")&&!u.username&&!u.password&&!u.port&&(!u.search||publicLocale)&&!u.hash&&
      !/^(?:\d+\.)+\d+$|(?:\.local|\.internal)$/.test(u.hostname)&&value===u.href&&u.pathname!=="/";
  }catch{return false;}
}
function current(order,now){
  const s=order.story;
  if(!s)return !["extra","rapid"].includes(order.lane);
  if(!timestamp(s.observedAt)||!timestamp(s.expiresAt))return false;
  if(!(Date.parse(s.observedAt)<=+now&&Date.parse(s.expiresAt)>+now))return false;
  if(s.kind==="rapid_hotspot"&&order.date!==day(now))return false;
  if(s.eventAt&&!(Date.parse(s.eventAt)<=Date.parse(s.observedAt)&&
    Date.parse(s.expiresAt)<=Date.parse(s.eventAt)+rapidPolicy.maxAgeHours*hours))return false;
  return true;
}
// Only canonical public source hosts, no lookalikes, alternate origins or unverified link shorteners.
const vendors=new Set(["openai.com","platform.openai.com","developers.openai.com","help.openai.com","www.anthropic.com","anthropic.com","docs.anthropic.com",
 "platform.claude.com","ai.google.dev","blog.google","deepmind.google","cloud.google.com","developers.googleblog.com","x.ai","docs.x.ai","api-docs.deepseek.com",
 "www.minimax.io","platform.minimax.io","www.minimaxi.com","huggingface.co","qwen.ai","qwenlm.github.io","mistral.ai","docs.mistral.ai","z.ai","docs.z.ai",
 "ai.meta.com","www.llama.com","kimi.com","platform.moonshot.ai","www.kimi.com","docs.moonshot.cn","docs.bigmodel.cn","blackforestlabs.ai","stability.ai"]);
const peers=new Set(["openrouter.ai","www.together.ai","fal.ai","www.runpod.io"]);

// The two December flex reviews may bind only to the original unclaimed
// extra position. Keep the original source and market for replay.
function approvedJapan(o) {
  const j=o?.japanResearch, a=o?.japanApproval;
  return !!j&&!!a&&["2026-12-30","2026-12-31"].includes(o.date)&&o.date===j.date&&
    o.country==="JP"&&o.lane==="extra"&&[1,2].includes(o.index)&&!o.model&&!o.story&&!o.taskId&&
    ["ES","BR","US"].includes(a.originalCountry)&&a.originalSourceHash===o.sourceHash&&
    j.country==="JP"&&j.keyword===o.keyword&&j.queryLanguage==="ja"&&o.queryLanguage==="ja"&&
    j.pageUrl===o.pageUrl&&o.pageUrl.startsWith("https://flatkey.ai/ja/blog/")&&
    [a.marketHash,a.reviewHash,a.evidenceHash,a.duplicateCheckHash,j.sourceReceipt,j.queueHash]
      .every(v=>/^[a-f0-9]{64}$/.test(v))&&
    new Set([a.marketHash,a.reviewHash,a.evidenceHash,a.duplicateCheckHash,j.sourceReceipt,j.queueHash]).size===6&&
    a.verdict==="pass"&&a.independent===true&&a.factsVerified===true&&a.localIntentVerified===true&&
    a.targetVerified===true&&a.uniqueIntent===true&&a.bodyCount===5&&a.resultCount===10&&
    Date.parse(j.checkedAt)<=Date.parse(a.checkedAt)&&Date.parse(a.checkedAt)<Date.parse(o.date+"T18:30:00+08:00")&&
    o.type===a.type&&o.title===a.title&&a.originalTitle&&a.originalType&&a.reviewer&&
    o.keyword!==o.title;
}

// An empty extra position may use a reviewed local topic on its original
// market and workday. The original unbound model/title remain audit data.
function approvedFlex(o) {
  const a=o?.flexApproval;
  if(!a || o.japanResearch || o.japanApproval || o.glossaryApproval || o.topicBinding ||
     o.carriedFrom || o.taskId || o.model || o.story || o.comparison || o.lane!=="extra" ||
     !["ES","BR","US"].includes(o.country) || !fixedSlots(o.date).some(s=>
       s.country===o.country && s.index===o.index && s.lane===o.lane)) return false;
  const prefix="https://flatkey.ai"+(o.country==="US"?"":"/"+locale[o.country].slice(0,2))+"/blog/";
  const pins=[o.sourceHash,a.marketHash,a.reviewHash,a.evidenceHash,a.duplicateCheckHash,
    a.proposalHash,a.catalogHash,a.independentHash,a.lookupHash,a.orderEvidenceHash];
  if(a.earlierStopHash!==undefined)pins.push(a.earlierStopHash);
  return a.originalCountry===o.country && a.originalSourceHash===o.sourceHash &&
    a.date===o.date && a.index===o.index && a.keyword===o.keyword && a.pageUrl===o.pageUrl &&
    a.queryLanguage===o.queryLanguage && o.queryLanguage===locale[o.country].slice(0,2) &&
    !!a.intent?.trim() && !!a.keywordId && !!a.topicId && !!a.originalTitle && !!a.originalType && !!a.reviewer &&
    !!o.keyword?.trim() && o.keyword!==o.title && o.title===a.title && o.type===a.type &&
    ["tutorial","troubleshooting"].includes(o.type) && !!o.pageUrl?.startsWith(prefix) &&
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(o.pageUrl.slice(prefix.length)) && !hasBlogYear(o.pageUrl) &&
    timestamp(a.observedAt) && timestamp(a.checkedAt) && Date.parse(a.observedAt)<=Date.parse(a.checkedAt) &&
    (a.earlierStopHash ? day(new Date(a.checkedAt))===o.date &&
      Date.parse(a.checkedAt)>=Date.parse(o.date+"T10:15:00+08:00") &&
      Date.parse(a.checkedAt)<Date.parse(o.date+"T14:15:00+08:00") : day(new Date(a.checkedAt))<o.date) &&
    Date.parse(o.date+"T18:30:00+08:00")-Date.parse(a.observedAt)<=28*86400000 &&
    a.verdict==="pass" && a.independent===true && a.factsVerified===true &&
    a.localIntentVerified===true && a.targetVerified===true && a.uniqueIntent===true &&
    a.bodyCount===5 && a.resultCount===10 && pins.every(v=>/^[a-f0-9]{64}$/.test(v)) &&
    new Set(pins).size===pins.length;
}

function approvedExtra(order) {
  return order?.flexApproval ? approvedFlex(order) : approvedJapan(order);
}

function validateStory(o,now){
  const s=o.story;
  if(!s||!["extra","rapid"].includes(o.lane)||!current(o,now)||o.lane==="rapid"&&s.kind!=="rapid_hotspot")return false;
  if(!Object.hasOwn(locale,o.country)||!o.keyword?.trim()||!o.pageUrl||![locale[o.country],locale[o.country].slice(0,2)].includes(o.queryLanguage))return false;
  if(o.country==="JP"&&(!(o.date>=JP_FROM)||o.queryLanguage!=="ja"))return false;
  if(o.date>=JP_FROM){
    if(s.kind==="rapid_hotspot"||s.kind==="planned_hotspot"||s.originCountry!==undefined){
      if(s.originCountry!=="global"&&s.originCountry!==o.country)return false;
    }
    if(o.lane==="rapid"){
      if(!Number.isSafeInteger(o.index)||o.index<rapidPolicy.burstIndex)return false;
    }else if(!fixedSlots(o.date).some(slot=>slot.country===o.country&&slot.lane==="extra"&&
      (o.index===undefined||slot.index===o.index)))return false;
  }
  const prefix="https://flatkey.ai"+(o.country==="US"?"":"/"+locale[o.country].slice(0,2))+"/blog/";
  if(!o.pageUrl.startsWith(prefix)||!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(o.pageUrl.slice(prefix.length))||hasBlogYear(o.pageUrl))return false;
  if([s.localIntentVerified,s.uniqueIntent,s.factsVerified,s.targetVerified].some(f=>f!==true)||
    ![s.marketHash,s.researchHash].every(v=>/^[a-f0-9]{64}$/.test(v))||
    s.marketHash===s.researchHash||!sourceUrl(s.sourceUrl))return false;
  const source=new URL(s.sourceUrl), own=source.hostname==="flatkey.ai";
  if(source.search&&source.searchParams.get("hl")!==locale[o.country].slice(0,2))return false;
  if(s.origin==="catalog"&&(!own||!o.model||!s.catalogHash||
    !["/models/"+encodeURIComponent(o.model).replaceAll("%2F","~2F")].includes(source.pathname)))return false;
  if(s.origin!=="catalog"&&s.catalogHash)return false;
  if(s.origin==="vendor"&&(!vendors.has(source.hostname)||source.hostname==="huggingface.co"&&
     !/^\/(?:deepseek-ai|MiniMaxAI|Qwen|meta-llama|mistralai|openai|google|zai-org|moonshotai)\/[^/]+/.test(source.pathname)))return false;
  if(s.origin==="competitor"&&!peers.has(source.hostname))return false;
  if(!["vendor","catalog","competitor","gsc","history"].includes(s.origin))return false;
  if(s.origin==="catalog"&&(!/^[a-f0-9]{64}$/.test(s.catalogHash)))return false;
  if(["history","gsc"].includes(s.origin)&&!own)return false;
  if(s.kind==="planned_model_series"&&!o.model)return false;
  if(s.kind==="rapid_hotspot"){
    if(!timestamp(s.eventAt))return false;
    if(!s.eventId||!s.eventAt||!["vendor","catalog"].includes(s.origin))return false;
    return o.date===day(now)&&isSeoWorkday(now)&&+now>=Date.parse(o.date+"T10:15:00+08:00");
  }
  // A durable research topic carries a dated demand signal and must not pose
  // as a still-live release event. Verify availability again at claim time.
  return o.lane==="extra"&&["planned_hotspot","planned_model_series"].includes(s.kind)&&!s.eventAt&&!s.eventId&&
    Date.parse(s.expiresAt)>Date.parse(o.date+"T10:15:00+08:00")&&
    Date.parse(s.expiresAt)<=Date.parse(s.observedAt)+14*24*hours;
}
function rapidSlot(o,orders,otherWeeks,now,occupied=[]){
  if(o.story?.kind!=="rapid_hotspot"||!validateStory(o,now))return {reason:"invalid_evidence"};
  const {story:s,country,date}=o;
  const sameEvent=r=>r.story.eventId===s.eventId||r.story.sourceUrl===s.sourceUrl||r.model&&r.model===o.model&&Date.parse(r.story.eventAt)===Date.parse(s.eventAt);
  const all=orders.filter(r=>r.story?.kind==="rapid_hotspot");
  const event=all.filter(sameEvent);
  if(otherWeeks.some(a=>a.orders.some(r=>r.story?.kind==="rapid_hotspot"&&sameEvent(r)))||
    event.some(r=>r.date!==date||r.country===country||r.story.eventId!==s.eventId||
      r.story.sourceUrl!==s.sourceUrl||r.story.eventAt!==s.eventAt||r.story.origin!==s.origin||r.model!==o.model||
      (date>=JP_FROM&&r.story.originCountry!==s.originCountry)||r.story.marketHash===s.marketHash||r.story.expiresAt!==s.expiresAt))return {reason:"event_duplicate"};
  if(date>=JP_FROM){
    // Fixed positions remain available even if the first story arrives early.
    const used=new Set([...orders,...occupied].filter(r=>r.country===country&&r.date===date).map(r=>r.index));
    let index=rapidPolicy.burstIndex;
    while(used.has(index))index++;
    return {index,lane:"rapid"};
  }
  // Preserve pre-cutover decisions for historical replay.
  if(all.some(r=>r.date===date&&!sameEvent(r)))return {reason:"day_limit"};
  if(!event.length&&new Set(all.map(r=>r.story.eventId)).size>=3)return {reason:"week_limit"};
  const used=index=>[...orders,...occupied].some(r=>r.country===country&&r.date===date&&r.index===index);
  const free=fixedSlots(date).find(s=>s.country===country&&s.lane==="extra"&&!used(s.index));
  const index=free?.index??rapidPolicy.burstIndex;
  if(used(index))return {reason:"slot_taken"};
  return {index,lane:index===rapidPolicy.burstIndex?"rapid":"extra"};
}
function burstSlots(orders,dates){
  return orders.filter(o=>o.lane==="rapid"&&Number.isSafeInteger(o.index)&&o.index>=rapidPolicy.burstIndex&&o.story?.kind==="rapid_hotspot"&&
    (o.date>=JP_FROM||o.index===rapidPolicy.burstIndex&&o.country!=="JP")&&Object.hasOwn(locale,o.country)&&dates.includes(o.date)).map(o=>({date:o.date,kind:"new",country:o.country,
      language:locale[o.country],lane:"rapid",index:o.index,taskId:null}));
}
function displayOrder(o,now){
  return {channel:channel(o),story:o.story,sourceHash:o.sourceHash,orderId:o.id,
    proofMissing:!o.story&&["extra","rapid"].includes(o.lane)&&!approvedExtra(o),
    expired:!!o.story&&!current(o,now),burst:o.lane==="rapid"};
}
module.exports={approvedFlex,approvedExtra,approvedJapan,JP_FROM,locale,fixedSlots,historicalSlots,rapidPolicy,sourceUrl,current,validateStory,rapidSlot,burstSlots,channel,displayOrder};
