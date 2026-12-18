"use strict";
const {isSeoWorkday}=require("./seo-workday.cjs");
const rules=require("../seo-loop/editorial-rules.json");
const dateFormat=new Intl.DateTimeFormat("en-CA",{timeZone:rules.timeZone});
const tags={en:"en-US",es:"es-ES",pt:"pt-BR"};
const dateKey=instant=>dateFormat.format(instant);
function blog(task,url=task?.pageUrl) {
  if(task?.kind==="blog" || task?.pageType==="blog") return true;
  if(!url)return false;
  try {return /(?:^|\/)blogs?(?:\/|$)/i.test(decodeURIComponent(new URL(url).pathname))}
  catch {return true}
}
function permitRelease(task,candidate){
  if(!task || !candidate || (rules.blogHold && (blog(task)||blog(task,candidate.pageUrl))))return false;
  if(task.siteDomain!=="flatkey.ai")return true;
  try{
    const stage=new URL(candidate.previewUrl),live=new URL(candidate.pageUrl);
    return live.origin==="https://flatkey.ai" && stage.origin==="https://staging-website.flatkey.ai"
      && !live.username && !live.password && !live.search && !live.hash && task.pageUrl===candidate.pageUrl &&
      !stage.username && !stage.password && !stage.search && !stage.hash && stage.pathname===live.pathname
      && (candidate.contentVersion??candidate.codeSource?.commitSha)===task.contentVersion && Boolean(candidate.approvalId && task.contentVersion);
  }catch{return false;}
}
function businessWeek(instant){
  const date=new Date(dateKey(instant)+"T12:00:00+08:00");
  date.setUTCDate(date.getUTCDate()-(date.getUTCDay()+2)%7);
  return Array.from({length:7},(_,i)=>new Date(date.getTime()+86400000*i));
}
// One independent original versus one refresh per language on each eligible project day.
// A hotspot substitutes for a new draft. Prior-week work keeps its source ID and due date.
function capacity(instant){
  return businessWeek(instant).filter(isSeoWorkday).flatMap(d=>Object.keys(rules.markets).flatMap(language=>
    Object.entries(rules.slotsPerWorkdayPerLocale).flatMap(([kind,count])=>Array.from({length:count},(_,i)=>({
      date:dateKey(d),language:tags[language],country:rules.markets[language],kind,slot:i+1
    })))));
}
function editorialSlot(t){
  if(!t || t.siteDomain!=="flatkey.ai" || !blog(t) || !["blog","optimization"].includes(t.kind))return null;
  const lang=t.language?.toLowerCase().replace("_","-"),base=lang?.split("-")[0];
  if(!Object.hasOwn(tags,base)||![base,tags[base].toLowerCase()].includes(lang)||rules.markets[base]!==t.country)return null;
  if(t.pageUrl){
    try {
      const u=new URL(t.pageUrl);
      if(u.origin!=="https://flatkey.ai"||u.username||u.password||u.search||u.hash||!u.pathname.startsWith((base==="en"?"":"/"+base)+"/blog/"))return null;
    }catch{return null;}
  }
  return {language:tags[base],kind:t.kind==="blog"?"new":"refresh"};
}
function selectDrafts(tasks,now,existing=[]){
  const day=dateKey(now);
  const slots=capacity(now).filter(s=>s.date===day);
  const used=new Set(existing.filter(e=>e.date===day).map(e=>e.language+"|"+e.kind));
  const seen=new Set(existing.flatMap(e=>[e.taskId,e.pageUrl].filter(Boolean)));
  const picks=[], deferred=[];
  for(const task of tasks){
    const slot=editorialSlot(task);
    if(!slot||!task.id||!task.keyword?.trim()||!Number.isFinite(Date.parse(task.dueAt))||Date.parse(task.dueAt)>now.getTime()
      ||task.deletedAt||!["ready","drafting","researching"].includes(task.status)||seen.has(task.id)||seen.has(task.pageUrl))continue;
    const key=slot.language+"|"+slot.kind;
    const open=slots.find(s=>s.kind===slot.kind&&s.language===slot.language);
    if(!open||used.has(key)){deferred.push(task.id);continue;}
    used.add(key);seen.add(task.id);if(task.pageUrl)seen.add(task.pageUrl);
    picks.push({...open,taskId:task.id,dueAt:task.dueAt,pageUrl:task.pageUrl??null,keyword:task.keyword,queryLanguage:task.wordLanguage??null});
  }
  return {day,picks,deferred,releaseAllowed:false};
}
module.exports={permitRelease,capacity,businessWeek,selectDrafts,editorialSlot};
if(require.main===module){
  const now=new Date(process.argv[2] || Date.now());
  console.log(JSON.stringify(capacity(now)));
}
