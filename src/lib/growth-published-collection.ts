import { assignedGrowthMarkets,growthPublicUrl,growthTargetId,growthWordKey,type GrowthWorkspaceInput,type GrowthRankEvidence } from "./growth-workspace";
import keywordAudit from "./data/keyword-okr-audit.json";
import type { GrowthTarget,GrowthWorkspace } from "./growth-types";
const record=(x:unknown):Record<string,unknown>=>x&&typeof x==="object"&&!Array.isArray(x)?x as Record<string,unknown>:{};
const list=(x:unknown)=>Array.isArray(x)?x.map(record):[];
const languageFor=(country:string|null,language:string|null)=>{const expected:Record<string,string>={US:"en",JP:"ja",BR:"pt-BR",SG:"zh-CN",ES:"es-ES",FR:"fr",DE:"de",VN:"vi",ID:"id",CN:"zh-CN"};return country&&language&&expected[country]?.split("-")[0]===language.split("-")[0]?expected[country]:language;};
// Recover only from the recorded language of the original target, never
// a page locale, an observed country or a translated query. Chinese needs an
// already explicit CN/SG choice.
export const originalManifestHash="453dafced8c62de5b385c8786a43a959e5f0a0237b041c97196fd7e6b72421eb";
export const originalSupplementHash="19ba13faa3e7054589980cbc9fc775f24da496ecb78a0be2bb959453653ecddb";
const trustedReviewedHashes=new Set([originalManifestHash, originalSupplementHash]);

// Use only retained terms from the independent, reviewed task. A legacy
// /cloud/blog plan and the actual published blog share a slug, not a redirect.
// The exact public URL and original market must also occur in the reviewed
// worksheet and the URL in first-party inventory before this can be used.
const blogTasks=new Map(keywordAudit.tasks.flatMap(task=>{
 const path=/^https:\/\/flatkey\.ai\/(?:cloud\/)?blog\/([a-z0-9-]+)$/.exec(task.plannedUrl??"");
 if(!path)return [];
 return task.keywords.map(word=>[JSON.stringify(["https://flatkey.ai/blog/"+path[1],word]),task.number] as const);
}));
export function originalBlogAssignment(row:PublishedCollectionEvidence) {
 if(row.site!=="flatkey.ai"||row.language!=="en"||row.country!=="US"||!row.source.startsWith("verified-serp:"))return null;
 const task=blogTasks.get(JSON.stringify([row.url,row.keyword]));
 return task ? "published:original-blog-task:"+task : null;
}
const countryByLanguage:ReadonlyMap<string,string>=new Map(Object.entries({
 en:"US",ja:"JP",pt:"BR",es:"ES",fr:"FR",de:"DE",vi:"VN",id:"ID"
}));
function originalMarket(country?:string|null, language?:string|null){
 const c=country||countryByLanguage.get(language?.split("-")[0]??"");
 if(!c||!language)return null;
 return {country:c,language:languageFor(c,language)!};
}
type SourceRow={siteDomain:string;sourceId:string;rowKey:string;snapshot:unknown};
export type PublishedCollectionEvidence={targetId:string;keywordId:string|null;site:string;keyword:string;country:string|null;language:string|null;url:string;source:string;checkedAt?:string|null;primaryConflict?:true;reviewedPrimaryHash?:string;primarySource?:"assignment"|"publication"|"task"|"reviewed"};
/** Ranking coverage is independent of quarter membership, content-production
 * eligibility, search volume and the age of an existing page's QA receipt. */
export function publishedCollectionTargets(input:GrowthWorkspaceInput,workspace:GrowthWorkspace,audits:SourceRow[],sources:SourceRow[]){
 const now=Date.parse(input.generatedAt),inventory=new Set(input.inventory.map(x=>x.url)),targets=new Map<string,GrowthTarget>(),evidence:PublishedCollectionEvidence[]=[],unassignedPages:{site:string;url:string;source:string;reason:string}[]=[];let noPageEvidence=0;
 const positiveAudits=new Map<string,{url:string;source:string}[]>(),sourcePages=new Map<string,{url:string;source:string}[]>();
 for(const row of audits){const s=record(row.snapshot);if(!["VERIFIED","CONTENT_GAP"].includes(String(s.verdict)))continue;const pages=[s.pageUrl,...list(s.additionalPages).map(x=>x.pageUrl),...((record(s.workPlan).action==="EXPAND"&&Array.isArray(record(s.workPlan).pageUrls))?record(s.workPlan).pageUrls as unknown[]:[])];for(const value of pages){const url=typeof value==="string"?growthPublicUrl(value,row.siteDomain):null;if(url){const key=`${row.siteDomain}:${row.rowKey}`;positiveAudits.set(key,[...(positiveAudits.get(key)??[]),{url,source:`page-audit:${row.siteDomain}:${row.rowKey}`}]);}}}
 for(const row of sources){const s=record(row.snapshot),p=record(s.publication);if(s.completion!=="COMPLETED"||p.pageVerified!==true||typeof p.verificationReason!=="string"||p.verificationReason.trim().length<12||typeof s.pageUrl!=="string")continue;const url=growthPublicUrl(s.pageUrl,row.siteDomain);if(!url)continue;for(const word of list(s.keywords)){const valid=word.pageIntentMatched===true&&(word.relevance==="RELEVANT"||word.newModel===true&&word.relevance!=="UNRELATED"&&typeof word.reason==="string"&&word.reason.trim().length>=20);if(valid&&typeof word.keyword==="string"){const key=`${row.siteDomain}:${growthWordKey(word.keyword)}`;sourcePages.set(key,[...(sourcePages.get(key)??[]),{url,source:`source-sync:${row.sourceId}:${row.rowKey}`}]);}}}
 const siteWord=(site:string,word:string)=>JSON.stringify([site,growthWordKey(word)]);
 const identity=(site:string,id:string|null|undefined,word:string)=>JSON.stringify([site,id??null,growthWordKey(word)]);
 const exactScope=(site:string,word:string,country:string|null,language:string|null)=>JSON.stringify([site,growthWordKey(word),country,language]);
 const taskById=new Map(input.tasks.map(x=>[x.id,x]));
 const originalPublications=new Map<string,{url:string;source:string;country:string;language:string}[]>();
 const provenLanguages=new Map<string,Set<string>>();
 for(const proof of input.wordLanguageEvidence??[]){
  const key=identity(proof.site,proof.keywordId,proof.keyword),langs=provenLanguages.get(key)??new Set<string>();
  langs.add(proof.language.split("-")[0]);provenLanguages.set(key,langs);
 }
 const tasksByWord=new Map<string,GrowthWorkspaceInput["tasks"]>(),ranksByWord=new Map<string,GrowthWorkspaceInput["ranks"]>(),latestSerp=new Map<string,GrowthRankEvidence>(),oldTargets=new Map(workspace.targets.map(t=>[t.id,t]));
 for(const t of input.tasks){if(!t.keyword)continue;const key=siteWord(t.siteDomain,t.keyword),bucket=tasksByWord.get(key);if(bucket)bucket.push(t);else tasksByWord.set(key,[t]);}
 for(const r of input.ranks){const key=siteWord(r.site,r.keyword),bucket=ranksByWord.get(key);if(bucket)bucket.push(r);else ranksByWord.set(key,[r]);if(r.source==="serp"&&r.exact&&r.complete){const scope=exactScope(r.site,r.keyword,r.country,r.language),previous=latestSerp.get(scope);if(!previous||String(r.checkedAt).localeCompare(String(previous.checkedAt))>0)latestSerp.set(scope,r);}}

 for(const p of input.publications){if(!["published","verified"].includes(String(p.status))||!Number.isFinite(Date.parse(p.publishedAt??""))||Date.parse(p.publishedAt??"")>now)continue;const t=taskById.get(p.taskId);if(!t)continue;const url=growthPublicUrl(p.pageUrl,t.siteDomain);if(!url)continue;
  const market=originalMarket(p.country||t.country,p.language);
  const matches=p.id && !t.deletedAt && (!p.siteDomain||p.siteDomain===t.siteDomain) &&
    p.kind!=="translation" && t.kind!=="translation" &&
    p.keyword && (!t.keyword||growthWordKey(t.keyword)===growthWordKey(p.keyword)) && market &&
    (!t.country||t.country===market.country) && (!t.language||languageFor(market.country,t.language)===market.language);
  if(matches&&p.keyword&&market.language){
   const key=identity(t.siteDomain,t.keywordId,p.keyword),bucket=originalPublications.get(key)??[];
   bucket.push({url,source:"publication:"+p.id,country:market.country,language:market.language});
   originalPublications.set(key,bucket);
  }
  else unassignedPages.push({site:t.siteDomain,url,source:"publication:"+p.id,reason:"publication_scope_unverified"});
 }
 const members:Array<Omit<GrowthWorkspaceInput["memberships"][number],"keywordId">&{keywordId:string|null}>=[...input.memberships];let recoveredPublicationIdentities=0,recoveredRankIdentities=0;
 const memberWords=new Set(members.map(m=>siteWord(m.site,m.keyword))),memberIdentities=new Set(members.map(m=>identity(m.site,m.keywordId,m.keyword)));
 for(const r of input.ranks){if(r.source==="gsc"||!r.url||!growthPublicUrl(r.url,r.site)||!r.country||!r.language||!r.exact||!r.rank||r.rank<1||r.rank>100)continue;if(!memberWords.has(siteWord(r.site,r.keyword))){members.push({site:r.site,keywordId:r.keywordId??null,keyword:r.keyword,active:false,keywordActive:false,topicId:null,pool:"HISTORICAL_RANK",origin:"historical_rank",targetUrls:[],marketAssignment:null});memberWords.add(siteWord(r.site,r.keyword));memberIdentities.add(identity(r.site,r.keywordId,r.keyword));recoveredRankIdentities++;}}
 for(const p of input.publications){const t=taskById.get(p.taskId);if(!t||!p.keyword||!originalPublications.has(identity(t.siteDomain,t.keywordId,p.keyword))||!["published","verified"].includes(String(p.status))||!Number.isFinite(Date.parse(p.publishedAt??""))||Date.parse(p.publishedAt??"")>now)continue;const url=growthPublicUrl(p.pageUrl,t.siteDomain);if(!url)continue;
  
  if(!memberIdentities.has(identity(t.siteDomain,t.keywordId,p.keyword))){members.push({site:t.siteDomain,keywordId:t.keywordId??null,keyword:p.keyword,active:false,keywordActive:false,topicId:(t as unknown as {topicId?:string|null}).topicId??null,pool:"HISTORICAL_PUBLICATION",origin:"original_publication",targetUrls:[],marketAssignment:null});memberWords.add(siteWord(t.siteDomain,p.keyword));memberIdentities.add(identity(t.siteDomain,t.keywordId,p.keyword));recoveredPublicationIdentities++;}
 }
 // A retained task may outlive its keyword membership. Keep its original
 // identity only when the actual first-party URL still exists.
 for(const t of input.tasks){
  if(!t.keyword||!t.pageUrl||t.deletedAt||t.kind==="translation"||!["published","verified","observing"].includes(t.status))continue;
  const url=growthPublicUrl(t.pageUrl,t.siteDomain),key=identity(t.siteDomain,t.keywordId,t.keyword);
  if(!url||!inventory.has(url)||memberIdentities.has(key))continue;
  members.push({site:t.siteDomain,keywordId:t.keywordId??null,keyword:t.keyword,active:false,keywordActive:false,
   topicId:null,pool:"PUBLISHED_TASK",origin:"original_task",targetUrls:[],marketAssignment:null});
  memberIdentities.add(key);
 }
 const originalMembersByWord=new Map<string,GrowthWorkspaceInput["memberships"]>();for(const m of input.memberships){const key=siteWord(m.site,m.keyword),bucket=originalMembersByWord.get(key);if(bucket)bucket.push(m);else originalMembersByWord.set(key,[m]);}
 const gscRanks=Array.from(input.ranks).filter(r=>r.source==="gsc");
 const observedQueries=gscRanks.map(r=>({site:r.site,keywordId:r.keywordId??null,keyword:r.keyword,country:r.country,language:r.language,url:r.url,rank:r.rank,checkedAt:r.checkedAt,source:r.source,eligible:false,reason:"GSC检索串没有独立原目标词到同页的关联，不自动升级为收费关键词",originalMembers:(originalMembersByWord.get(siteWord(r.site,r.keyword))??[]).map(m=>({keywordId:m.keywordId,pool:m.pool,origin:m.origin,targetUrls:m.targetUrls,sourceUrl:m.sourceUrl??null,mappingStatus:m.mappingStatus??null})),originalTaskIds:(tasksByWord.get(siteWord(r.site,r.keyword))??[]).map(t=>t.id)}));
 const observedByRank=new Map(gscRanks.map((r,index)=>[r,observedQueries[index]]));
 for(const member of members){if(!["flatkey.ai","modelfit.cc","rackrate.org"].includes(member.site))continue;
  const own=(url:string)=>growthPublicUrl(url,member.site),generic=[...member.targetUrls,...(member.sourceUrl?[member.sourceUrl]:[])].flatMap(value=>{const url=own(value);return url&&inventory.has(url)?[{url,source:`member-inventory:${member.site}:${member.keywordId}`}]:[];});
  generic.push(...(positiveAudits.get(`${member.site}:keyword:${member.keywordId}`)??[]),...(sourcePages.get(`${member.site}:${growthWordKey(member.keyword)}`)??[]));
  const tasks=(tasksByWord.get(siteWord(member.site,member.keyword))??[]).filter(t=>(!t.keywordId||t.keywordId===member.keywordId)&&t.keyword&&growthWordKey(t.keyword)===growthWordKey(member.keyword));
  const published=originalPublications.get(identity(member.site,member.keywordId,member.keyword))??[];
  // A stored Keyword ID may itself have been created from an incidental GSC
  // query. Only an independent original target-to-page and market edge can
  // qualify it; GSC must not invent either a commissioned word or a country.
  const stored=record(member.marketAssignment);
  const known=!stored.primaryCountry && typeof stored.language==="string" && typeof stored.evidence==="string" && stored.evidence.trim()
    ?originalMarket(null,stored.language):null;
  const assigned=assignedGrowthMarkets(known?{...stored,primaryCountry:known.country,language:known.language}:member.marketAssignment);
  const owner=assigned[0];
  if(owner)owner.language=languageFor(owner.country,owner.language)!;
  const mappedPages=new Set([...member.targetUrls,...(member.sourceUrl?[member.sourceUrl]:[]),...generic.map(p=>p.url)].flatMap(value=>{const url=own(value);return url?[url]:[];}));
  const ranked=(ranksByWord.get(siteWord(member.site,member.keyword))??[]).filter(r=>r.url&&r.country&&r.language&&r.exact&&r.rank!==null&&r.rank>=1&&r.rank<=100).flatMap(r=>{const url=own(r.url!),language=languageFor(r.country,r.language)!;if(r.source==="gsc"){const observation=observedByRank.get(r),sameMarket=(country:string|null|undefined,lang:string|null|undefined)=>country===r.country&&languageFor(country??null,lang??null)===language,linked=url&&(assigned.some(s=>sameMarket(s.country,s.language))&&mappedPages.has(url)||published.some(p=>p.url===url&&sameMarket(p.country,p.language))||tasks.some(t=>t.pageUrl&&own(t.pageUrl)===url&&sameMarket(t.country,t.language)));if(!linked)return[];if(observation){observation.eligible=true;observation.reason="GSC实际页与独立原目标映射/任务/发布页及原市场一致，仅作为原关键词页面佐证";}}return url?[{url,country:r.country!,language,source:`historical-${r.source}:${r.evidenceId??r.period?.id??"original-observation"}`,checkedAt:r.checkedAt}]:[];});
  const original=owner;
  const confirmedTasks=tasks.flatMap(t=>{
   const url=t.pageUrl&&own(t.pageUrl);
   const market=originalMarket(t.country,t.language);
   if(!url||!inventory.has(url)||t.deletedAt||t.kind==="translation"||!market||!["published","verified","observing"].includes(t.status??""))return [];
   return [{url,...market,source:"task:"+t.id}];
  });
  const scopes=[...assigned];for(const r of ranked)if(!scopes.some(s=>s.country===r.country&&s.language===r.language))scopes.push({country:r.country,language:r.language});for(const p of published)if(!scopes.some(s=>s.country===p.country&&s.language===p.language))scopes.push({country:p.country,language:p.language});
  for(const t of confirmedTasks)if(!scopes.some(s=>s.country===t.country&&s.language===t.language))scopes.push({country:t.country,language:t.language});
  if(!generic.length&&!published.length&&!ranked.length&&!confirmedTasks.length){noPageEvidence++;continue;}
  const selected=scopes.length?scopes:[{country:null,language:null}];
  for(const scope of selected){const pages=[...generic.filter(page=>(!assigned.length&&!scope.country||assigned.some(s=>s.country===scope.country&&s.language===scope.language))&&(!published.some(p=>p.url===page.url)||published.some(p=>p.url===page.url&&p.country===scope.country&&p.language===scope.language))),...confirmedTasks.filter(p=>p.country===scope.country&&p.language===scope.language),...published.filter(p=>p.country===scope.country&&p.language===scope.language),...ranked.filter(r=>r.country===scope.country&&r.language===scope.language)];if(!pages.length)continue;const id=growthTargetId(member.site,member.keyword,scope.country,scope.language),old=oldTargets.get(id),prior=targets.get(id);
   const fact=latestSerp.get(exactScope(member.site,member.keyword,scope.country,scope.language));
   const target:GrowthTarget={id,keywordId:prior?.keywordId??member.keywordId,site:member.site,topicId:member.topicId??null,topicName:old?.topicName??null,keyword:member.keyword,...scope,membership:old?.membership??"review",pageState:"published",publishedUrls:[...new Set([...(prior?.publishedUrls??[]),...pages.map(x=>x.url)])].sort(),plannedUrls:old?.plannedUrls??[],workState:old?.workState??"unknown",rank:fact?.rank??null,rankUrl:fact?.url??null,rankSource:fact?"serp":null,checkedAt:fact?.checkedAt??null,captureState:fact?.captureState??"unqueried",captureScope:fact?.period?.scope??null,capturePeriodKey:fact?.period?.periodKey??null,captureRunId:fact?.period?.id??null,languageStatus:old?.languageStatus??"unknown",languageReason:old?.languageReason??"原页面与明确市场身份保留；词库语言审核不改写排名范围",rankEligible:false,observationEligible:Boolean(fact),monitoringEligible:true,taskIds:tasks.map(t=>t.id),reason:"全部历史已建页面关键词；不受季度/池/话题/活跃状态/QA时效限制",sourcePool:member.pool,sourceActive:member.active&&member.keywordActive,aliasKeywordIds:[...new Set([...(prior?.aliasKeywordIds??[]),...(prior?.keywordId?[prior.keywordId]:[]),...(member.keywordId?[member.keywordId]:[])])].sort()};
   targets.set(id,target);
   // Retain every observation, but never promote an old rank or a secondary
   // market into a first-party language/market assignment.
   const primary=original&&original.country===scope.country&&original.language===scope.language;
   for(const p of pages){
    const knownLanguages=provenLanguages.get(identity(member.site,member.keywordId,member.keyword));
    const conflict=knownLanguages&&(knownLanguages.size!==1||!scope.language||!knownLanguages.has(scope.language.split("-")[0]));
    const primarySource=conflict?undefined:original
      ? primary&&!p.source.startsWith("historical-")?"assignment":undefined
      : p.source.startsWith("publication:")?"publication":p.source.startsWith("task:")?"task":undefined;
    evidence.push({...(conflict||original&&!primary?{primaryConflict:true as const}:{}),...(primarySource?{primarySource}:{}),targetId:id,keywordId:member.keywordId,site:member.site,keyword:member.keyword,country:scope.country,language:scope.language,url:p.url,source:p.source,...("checkedAt" in p?{checkedAt:p.checkedAt as string|null}: {})});
   }
  }
 }
 return{targets:[...targets.values()].sort((a,b)=>a.id.localeCompare(b.id)),evidence,coverage:{rawMemberships:input.memberships.length,recoveredPublicationIdentities,recoveredRankIdentities,publishedTargetIdentities:targets.size,noPageEvidence,unassignedPages,observedQueries}};
}

/**
 * A previously audited page may vanish from the active membership or rank
 * under a different URL. Recover its original binding only where the exact
 * first-party page is still present. Observations are never page assignments.
 * Callers supply authenticated, reviewed worksheets, never SERP result rows.
 */
export function restoreReviewedCollection(
 current: ReturnType<typeof publishedCollectionTargets>,
 rows: PublishedCollectionEvidence[],
 input: Pick<GrowthWorkspaceInput, "inventory" | "memberships" | "wordLanguageEvidence">,
) {
 const inventory=new Set(input.inventory.map(x=>x.url));
 const evidence=[...current.evidence];
 const unassignedPages=[...current.coverage.unassignedPages];
 const targets=new Map(current.targets.map(t=>[t.id,t]));
 const id=(site:string,key:string|null)=>JSON.stringify([site,key]);
 const edge=(e:PublishedCollectionEvidence)=>JSON.stringify([e.targetId,e.keywordId,e.keyword,e.url]);
 const existing=new Set(evidence.filter(e=>e.primarySource&&!e.primaryConflict).map(edge));
 const byId=new Map(input.memberships.map(m=>[id(m.site,m.keywordId),m]));
 const veto=new Set(evidence.filter(e=>e.primaryConflict).map(e=>JSON.stringify([e.targetId,e.keywordId])));
 const vetoTargets=new Set(evidence.filter(e=>e.primaryConflict).map(e=>e.targetId));
 const languages=new Map<string,Set<string>>();
 for(const p of input.wordLanguageEvidence??[]){
  const key=JSON.stringify([p.site,p.keywordId,growthWordKey(p.keyword)]),proofs=languages.get(key)??new Set<string>();
  proofs.add(p.language.split("-")[0]);
  languages.set(key,proofs);
 }
 for(const row of rows){
  const {site,keyword,keywordId,country,language,targetId,url,source}=row;
  if(site!=="flatkey.ai"||!country||!language||!row.reviewedPrimaryHash||
    !trustedReviewedHashes.has(row.reviewedPrimaryHash)||
    !/^(?:page-audit|member-inventory|source-sync|publication|task|published):/.test(source)||
    targetId!==growthTargetId(site,keyword,country,language)||growthPublicUrl(url,site)!==url||
    existing.has(edge(row)))continue;
  // A verified page-audit is an independent live first-party proof. It can
  // recover a page that a stale sitemap or inventory snapshot omitted.
  if(!inventory.has(url)&&!source.startsWith("page-audit:")){
   unassignedPages.push({site,url,source,reason:"reviewed_page_inventory_required"});
   continue;
  }
  const member=byId.get(id(site,keywordId));
  const market=assignedGrowthMarkets(member?.marketAssignment)[0];
  const proof=languages.get(JSON.stringify([site,keywordId,growthWordKey(keyword)]));
  if(veto.has(JSON.stringify([targetId,keywordId]))||(!keywordId&&vetoTargets.has(targetId))||
     member&&growthWordKey(member.keyword)!==growthWordKey(keyword)||
     market&&(market.country!==country||languageFor(market.country,market.language)!==language)||
     proof&&(proof.size!==1||!proof.has(language.split("-")[0]))){
   unassignedPages.push({site,url,source,reason:"reviewed_identity_conflict"});
   continue;
  }
  const prior=targets.get(targetId);
  // An archived source-sync or published-page worksheet can predate keyword
  // IDs. Keep its null ID, never borrow an ID from a different observation.
  const base:GrowthTarget=prior??{
   id:targetId,site,keyword,keywordId,country,language,topicId:null,topicName:null,
   membership:"review",pageState:"published",publishedUrls:[],plannedUrls:[],workState:"unknown",
   rank:null,rankUrl:null,rankSource:null,checkedAt:null,captureState:"unqueried",languageStatus:"unknown",
   languageReason:"",reason:"",rankEligible:false,observationEligible:false,monitoringEligible:true,taskIds:[],
  };
  const aliases=new Set(base.aliasKeywordIds);
  if(base.keywordId)aliases.add(base.keywordId);
  if(keywordId)aliases.add(keywordId);
  targets.set(targetId,{...base,keywordId:keywordId===null?null:base.keywordId??keywordId,
   aliasKeywordIds:[...aliases].sort(),publishedUrls:[...new Set([...base.publishedUrls,url])].sort()});
  existing.add(edge(row));
  evidence.push({...row,primarySource:"reviewed"});
 }
 return {targets:[...targets.values()].sort((a,b)=>a.id.localeCompare(b.id)),evidence,
  coverage:{...current.coverage,unassignedPages,publishedTargetIdentities:targets.size}};
}
