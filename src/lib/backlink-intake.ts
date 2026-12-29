import "server-only";
import {createHash} from "node:crypto";
import {z} from "zod";
import {BacklinkError, changeBacklinkBook} from "./backlinks";
import {captureRanks, comparisonKey, competitorIssue, exactAdmissionTarget, inFocus, landingIssue, sourceFamily, targetCategory,
  type BacklinkScopeData} from "./backlink-scope";
import {publisher, type BacklinkBook, type BacklinkSeed} from "./backlink-types";
import {seoToday} from "./seo-date-range";
import {isSeoWorkday} from "./seo-workday";

const hash=(value:unknown)=>createHash("sha256").update(JSON.stringify(value)).digest("hex");
const digest=z.string().regex(/^[a-f0-9]{64}$/);
const page=z.url().max(2048).refine(url=>/^https?:\/\//.test(url)&&!/[?#@\s\\]/.test(url)&&
  !new URL(url).port&&/\.[a-z]{2,}$/i.test(new URL(url).hostname));
const source=z.strictObject({
  market:z.enum(["US","ES","BR"]),keyword:z.string().min(1).max(250),targetUrl:page,sourceUrl:page,
  rankedPage:page,position:z.int().min(1).max(10),period:z.iso.date(),rankedAt:z.iso.datetime(),
  observedAt:z.iso.datetime(),readbackSha256:digest,reviewSha256:digest,policyUrl:page,
  reviewedAt:z.iso.datetime(),anchor:z.string().max(320),rel:z.enum(["editorial","nofollow","ugc"]),
  sampled:z.int().min(1).max(499),
  fit:z.string().trim().min(12).max(500),industry:z.enum(["tech","ai"]),language:z.enum(["en","es","pt-BR"]),
});
export const intakeInput=z.strictObject({
  day:z.iso.date(),version:z.int().nonnegative(),sources:z.array(source).max(25),
  historyFamilies:z.array(digest).max(5000).optional(),
  commit:z.literal(true).optional(),expectedDigest:digest.optional(),
}).refine(v=>!!v.commit===!!v.expectedDigest);

// Scope is derived from the platform's owned words and exact SERP receipts.
// A source can only corroborate a stored independent citation, never create one.
export function evaluateIntake(book:BacklinkBook,scope:BacklinkScopeData,version:number,raw:unknown,now:Date){
  const input=intakeInput.parse(raw);
  if(input.day!==seoToday(now)||!isSeoWorkday(now)||scope.rankingReadFailed||!scope.period)
    throw new BacklinkError("建设范围或工作日待核。");
  const words=scope.targets.filter(t=>t.market!=="JP"&&inFocus(t)&&!landingIssue(t,+now)&&t.landing?.inSitemap===true);
  const tracked=captureRanks({...scope,targets:words},book.trackedRanks);
  const key=(t:{market:string;keyword:string;url:string})=>hash(["binding",t.market,t.keyword,t.url]);
  const prior=new Set([...(book.trackedRanks??[]),...(book.constructionBindings??[])].map(key));
  const added:NonNullable<BacklinkBook["constructionBindings"]>=[];
  for(const t of words){
    if(t.market==="JP"||prior.has(key(t))||!t.core&&!t.evidenceId)continue;
    added.push({market:t.market,keyword:t.keyword,url:t.url,period:scope.period,registeredAt:now.toISOString(),
      source:t.core?"approved-core":t.evidenceId!});
    prior.add(key(t));
  }
  const families=new Map(book.items.map(t=>[sourceFamily(t.sourceUrl),t]));
  const history=new Set(input.historyFamilies??[]);
  const entries=new Map<string,BacklinkSeed>();
  const associations:string[]=[];
  const existing:string[]=[];
  const held:string[]=[];
  let evidence=book;
  for(const s of [...input.sources].sort((a,b)=>Date.parse(a.reviewedAt)-Date.parse(b.reviewedAt)||a.sourceUrl.localeCompare(b.sourceUrl))){
    const family=sourceFamily(s.sourceUrl);
    const id="auto-"+hash(["publisher",family]);
    const previous=families.get(family);
    if(previous&&(!previous.discovery||previous.stage!=="candidate"||previous.channel!=="research"||previous.flow||
      previous.watch||previous.publication||previous.expenses.length||previous.opportunityWeeks?.length)){
      existing.push(previous.id);continue;
    }
    if(history.has(hash(["family",family]))){held.push(id);continue;}
    const existingEntry=entries.get(family)??previous;
    const binding={market:s.market,keyword:s.keyword,targetUrl:s.targetUrl,sourceUrl:s.sourceUrl,
      rankedPage:s.rankedPage,position:s.position,period:s.period,rankedAt:s.rankedAt,observedAt:s.observedAt,
      reviewedAt:s.reviewedAt,reviewSha256:s.reviewSha256,sourceSha256:s.readbackSha256};
    const bindingKey=hash([id,s.market,s.keyword,s.targetUrl,s.sourceUrl,s.rankedPage]);
    if(existingEntry?.discoveryBindings?.some(b=>hash([id,b.market,b.keyword,b.targetUrl,b.sourceUrl,b.rankedPage])===bindingKey)){
      existing.push(id);continue;
    }
    const t=words.find(t=>t.market===s.market&&t.keyword===s.keyword&&t.url===s.targetUrl);
    const ranked=t?.serp?.pages.find(p=>p.url===s.rankedPage&&p.position===s.position);
    const comparison=evidence.comparisons?.[comparisonKey(s.period,s.rankedPage)]??ranked?.comparison;
    const sample=comparison?.sources.find(p=>p.url===s.sourceUrl);
    if(!t||!ranked||t.serp?.pages.length!==10||
      s.period!==scope.period||s.rankedAt!==t.serp?.checkedAt||s.language!==t.language||
      Date.parse(s.rankedAt)>Date.parse(s.observedAt)||Date.parse(s.observedAt)>Date.parse(s.reviewedAt)||
      Date.parse(s.reviewedAt)>+now||seoToday(new Date(s.reviewedAt))!==input.day||
      seoToday(new Date(s.observedAt))!==input.day||sourceFamily(s.policyUrl)!==family||
      sample&&(!sample.verified||sample.kind!=="independent"||/sponsored|both/i.test(sample.rel))){
      held.push(id);continue;
    }
    const entry:BacklinkSeed={id,name:publisher(s.sourceUrl),market:s.market,keyword:s.keyword,targetUrl:s.targetUrl,
      sourceUrl:s.sourceUrl,rivalUrl:s.rankedPage,channel:"research",category:targetCategory(t),contact:"",draft:"",pitch:"",
      competitor:{keyword:s.keyword,period:s.period,position:s.position,url:s.rankedPage,checkedAt:s.rankedAt},
      discovery:{sourceSha256:s.readbackSha256,reviewSha256:s.reviewSha256,policyUrl:s.policyUrl,
        observedAt:s.observedAt,reviewedAt:s.reviewedAt,fit:s.fit,industry:s.industry}};
    if(!exactAdmissionTarget(entry,scope)||sourceFamily(s.rankedPage)===family){held.push(id);continue;}
    // Count only directly reviewed citations. The native report total and
    // the direct observation are separate facts, including their timestamps.
    const urls=new Set([...(comparison?.sources.map(p=>p.url)??[]),s.sourceUrl]);
    const domains=new Set([...urls].map(u=>new URL(u).hostname.replace(/^www\./,"")));
    if(comparison&&Date.parse(comparison.checkedAt)>Date.parse(s.reviewedAt)||urls.size>s.sampled){
      held.push(id);continue;
    }
    const staged=changeBacklinkBook(evidence,{action:"compare",period:s.period,items:[{
      url:s.rankedPage,checkedAt:s.reviewedAt,sampled:Math.max(s.sampled,comparison?.sampled??0),
      exact:Math.max(urls.size,comparison?.exact??0),domains:Math.max(domains.size,comparison?.domains??0),
      note:s.reviewSha256,sources:[{url:s.sourceUrl,anchor:s.anchor,rel:s.rel,verified:true,kind:"independent"}],
    }]},now);
    const updated=staged.comparisons?.[comparisonKey(s.period,s.rankedPage)];
    const verified={...t,serp:{...t.serp!,pages:t.serp!.pages.map(p=>p===ranked?{...p,comparison:updated}:p)}};
    if(competitorIssue(entry,verified)){held.push(id);continue;}
    evidence=staged;
    const base=existingEntry??entry;
    entries.set(family,{...base,discoveryBindings:[...(base.discoveryBindings??[]),binding]});
    associations.push(bindingKey);
  }
  const updated=added.length>0||JSON.stringify(tracked)!==JSON.stringify(book.trackedRanks??[]);
  const result={day:input.day,revision:version,period:scope.period,bindings:words.length,
    keywords:added.map(key),sources:[...entries].filter(([f])=>!families.has(f)).map(([,t])=>t.id),
    associations,existing,held,
    registeredAssociations:book.items.flatMap(t=>(t.discoveryBindings??[]).map(b=>hash([t.id,b.market,b.keyword,b.targetUrl,b.sourceUrl,b.rankedPage]))),
    rankUpdates:tracked.filter(t=>!book.trackedRanks?.some(r=>JSON.stringify(r)===JSON.stringify(t))).length,
    registered:[...new Set([...(book.trackedRanks??[]),...(book.constructionBindings??[])].map(key))],
    registeredSources:book.items.filter(t=>t.discovery).map(t=>t.id),
    digest:hash([input.day,version,scope.period,words,tracked,input.sources,input.historyFamilies,[...entries],existing,held]),
    write:false,sendAllowed:false,paymentAllowed:false,releaseAllowed:false,claimAllowed:false,admissionAllowed:false};
  if(!updated&&!entries.size)return {result:{...result,status:"verified"},book};
  if(input.version!==version)throw new BacklinkError("台账已更新，请重新核对范围。",409);
  if(!input.commit)return {result:{...result,status:"preview"},book};
  if(input.expectedDigest!==result.digest)throw new BacklinkError("预览已过期。",409);
  let next=updated?{...evidence,trackedRanks:tracked,constructionBindings:[...(book.constructionBindings??[]),...added]}:evidence;
  for(const [family,entry] of entries){
    if(families.has(family)){
      next={...next,items:next.items.map(t=>t.id===entry.id?{...t,discoveryBindings:entry.discoveryBindings}:t)};
      continue;
    }
    const {id,discovery,discoveryBindings,...values}=entry;
    const changed=changeBacklinkBook(next,{action:"create",values},now);
    next={...changed,items:[{...changed.items[0],id,discovery,discoveryBindings},...changed.items.slice(1)]};
  }
  return {result:{...result,status:"verified",revision:version+1,write:true},book:next};
}
