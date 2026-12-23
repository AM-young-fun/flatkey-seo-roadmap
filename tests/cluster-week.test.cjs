const test = require("node:test"), assert = require("node:assert/strict");
const fs = require("node:fs"), path = require("node:path"), os = require("node:os");
const { createHash } = require("node:crypto");
require("./register-ui-modules.cjs");
const { clusterWeek, clusterWindow } = require("../src/lib/cluster-week.ts");
const { overviewPeriod } = require("../src/lib/library-overview.ts");
const { seoToday, shiftDay } = require("../src/lib/seo-date-range.ts");
const { analyticsObservationSchema } = require("../src/lib/seo-analytics.ts");
const { acquisitionPeriodSchema } = require("../src/lib/seo-acquisition-period.ts");
const { isPlatformKind, panelFile, parsePlatformPanel } = require("../src/lib/platform-snapshot.ts");
const { loadPanel } = require("../src/lib/services/platform-panels.ts");

const fri = "2026-12-18", sat = "2026-12-19", sun = "2026-12-20";
const now = new Date("2026-12-21T04:30:00Z");
const period = overviewPeriod(fri, now), oneDay = { ...period, closed: fri };
const site = (report, domain = "rougecue.org") => report.sites.find(s => s.domain === domain);
const base = { source: "google-api", complete: true, observedAt: now.toISOString() };
const ga = (date, overrides) => analyticsObservationSchema.parse({ ...base, date,
  kind:"ga4-site", property:"565596386", scope:"session-organic-search", sessions:0,
  registrations:0, registrationEvidence:"reported_daily_row", ...overrides });
const gsc = (date, overrides) => analyticsObservationSchema.parse({ ...base, date,
  kind:"gsc-site", property:"sc-domain:rougecue.org", clicks:0, impressions:0, position:null, ...overrides });
const acquisition = overrides => acquisitionPeriodSchema.parse({
  site:"rougecue.org", property:"565596386", sourceTimezone:"America/Los_Angeles", timezone:"America/Los_Angeles",
  start:fri, end:sat, intervalStart:fri+"T08:00:00Z", intervalEnd:sun+"T08:00:00Z", observedAt:now.toISOString(),
  scope:"seo-earned-sessions-v2", registrationScope:"property-distinct-first-user-v1", method:"native_scalar",
  organic:50, external:10, owned:4, users:57, registrations:9, organicRegistrations:4,
  references:["ga4","registration","readback"], complete:true, ...overrides,
});

test("Beijing Friday planning uses only closed LA dates and exactly matching weekdays", () => {
  assert.deepEqual(clusterWindow(period), {
    current:{start:fri,end:sat}, previous:{start:"2026-12-11",end:"2026-12-12"},
  });
  const full = overviewPeriod("2025-12-26", now);
  assert.deepEqual(clusterWindow(full), {
    current:{start:"2025-12-26",end:"2026-01-01"}, previous:{start:"2025-12-19",end:"2025-12-25"},
  });
  const justOpened = overviewPeriod(null, new Date("2026-12-17T16:01:00Z"));
  assert.equal(justOpened.start, fri);
  assert.equal(clusterWindow(justOpened), null);
  assert.equal(clusterWindow(overviewPeriod("2026-12-25", now)), null);
  const pending = site(clusterWeek(justOpened, [ga(fri),gsc(fri)]));
  assert.deepEqual(pending.current.daily, []);
  assert.equal(pending.current.clicks, null);
  assert.equal(pending.previous.sessions, null);
});

test("five satellite sites stay distinct from the parent site, country slices and page reports", () => {
  const report = clusterWeek(oneDay, [
    ga(fri,{sessions:6}), gsc(fri,{clicks:2,impressions:20,position:7}),
    ga(fri,{sessions:99,country:"US"}), gsc(fri,{clicks:99,country:"BR"}),
    ga(fri,{sessions:99,property:"541304395"}), gsc(fri,{clicks:99,property:"sc-domain:flatkey.ai"}),
    ga(fri,{sessions:5,property:"558899190"}), gsc(fri,{clicks:4,property:"https://modelfit.cc/"}),
    analyticsObservationSchema.parse({...base,date:fri,kind:"gsc-pages",property:"sc-domain:rougecue.org",rows:[]}),
    ga(sat,{sessions:88}), gsc("2026-12-11",{clicks:3}),
  ]);
  assert.deepEqual(report.sites.map(s => s.domain).sort(),
    ["jev-llm.com","mochichatbot.com","modelfit.cc","rackrate.org","rougecue.org"]);
  assert.deepEqual(report.sites.filter(s=>s.monitor).map(s=>s.name).sort(), ["JEV","Mochain"]);
  assert.equal(site(report).current.sessions, 6);
  assert.equal(site(report).current.clicks, 2);
  assert.equal(site(report).previous.clicks, 3);
  assert.equal(site(report,"rackrate.org").timezone, "Asia/Shanghai");
  assert.equal(site(report,"rackrate.org").current.sessions, 5);
  assert.equal(site(report,"rackrate.org").current.clicks, null);
  assert.equal(site(report,"modelfit.cc").current.clicks, 4);
  assert.equal(site(report,"modelfit.cc").current.sessions, null);
});

test("plans must match the full Friday to Thursday range, site and content scope", () => {
  const row = {siteDomain:"rougecue.org", mode:"content", target:2, reserved:0, remaining:2, excess:0, days:[], tasks:[]};
  const plans = {start:fri, end:period.end, sites:[row,{...row,siteDomain:"jev-llm.com"},{...row,siteDomain:"mochichatbot.com"}]};
  const report = clusterWeek(period, [], plans);
  assert.deepEqual(site(report).plan, row);
  const extra={...plans,sites:[{...row,privateNotes:"hidden",threadId:"opaque",messageBody:"hidden"}]};
  assert.deepEqual(site(clusterWeek(period,[],extra)).plan,row);
  assert.equal(site(report,"rackrate.org").plan, null);
  for (const wrong of [{start:sat},{end:sat}]) {
    assert.equal(site(clusterWeek(period, [], {...plans,...wrong})).plan, null);
  }
  for (const item of report.sites.filter(s=>s.monitor)) assert.equal(item.plan, null);
});

test("reported zero survives, incomplete search data and gaps never become totals", () => {
  const zero = site(clusterWeek(oneDay,[ga(fri),gsc(fri)])).current;
  for (const key of ["sessions","registrations","clicks","impressions"]) assert.equal(zero[key],0);
  assert.equal(zero.position,null);
  const gap = site(clusterWeek(period,[
    ga(fri,{sessions:3,registrations:null,registrationEvidence:"missing_daily_row",complete:false}),
    gsc(fri), gsc(sat,{clicks:15,complete:false}),
  ])).current;
  assert.equal(gap.gaDays,1);
  assert.equal(gap.gscDays,1);
  assert.equal(gap.daily[0].sessions,3);
  assert.equal(gap.daily[0].registrations,null);
  for (const key of ["sessions","registrations","clicks","impressions","position"]) assert.equal(gap[key],null);
  const conflicts = site(clusterWeek(oneDay,[ga(fri),ga(fri,{sessions:8}),gsc(fri),gsc(fri,{clicks:7})])).current;
  assert.equal(conflicts.sessions,null);
  assert.equal(conflicts.clicks,null);
  assert.equal(conflicts.registrations,null);
});

test("position is impression weighted and requires a position for every positive impression day", () => {
  const first = gsc(fri,{clicks:1,impressions:10,position:2});
  const second = gsc(sat,{clicks:4,impressions:30,position:6});
  const full = site(clusterWeek(period,[first,second])).current;
  assert.equal(full.position,5);
  assert.equal(full.impressions,40);
  assert.equal(full.clicks,5);
  assert.equal(site(clusterWeek(period,[first,gsc(sat)])).current.position,2);
  assert.equal(site(clusterWeek(period,[first,gsc(sat,{impressions:30})])).current.position,null);
});

test("registrations require exact distinct organic evidence for property, dates and source clock", () => {
  const rows = [ga(fri,{registrations:5}),ga(sat,{registrations:6})];
  const count = (...receipts) => site(clusterWeek(period,rows,undefined,receipts)).current.registrations;
  assert.equal(count(),null);
  assert.equal(count(acquisition()),4);
  assert.equal(count(acquisition({organicRegistrations:0})),0);
  assert.equal(count(acquisition({organicRegistrations:null})),null);
  assert.equal(count(acquisition(),acquisition()),null);
  assert.equal(count(acquisition({start:sat}),acquisition({end:fri}),acquisition({property:"541304395"}),
    acquisition({site:"flatkey.ai"}),acquisition({sourceTimezone:"Asia/Shanghai"})),null);
  const shanghai = acquisition({site:"rackrate.org",property:"558899190",sourceTimezone:"Asia/Shanghai",method:"source_hour_filter_scalar"});
  const rack = r=>site(clusterWeek(period,rows,undefined,[r]),"rackrate.org").current.registrations;
  assert.equal(rack(shanghai),4);
  assert.equal(rack({...shanghai,method:"native_scalar"}),null);
  assert.equal(rack({...shanghai,intervalEnd:sun+"T00:00:00Z"}),null);
  assert.equal(site(clusterWeek(oneDay,[ga(fri,{registrationEvidence:undefined})])).current.registrations,null);
});

const today = seoToday(), yesterday = shiftDay(today,-1), tomorrow = shiftDay(today,1);
const panel = (overrides={}) => ({
  kind:"knowledge", version:"2026-12-21.4", sourceDay:today, checkedAt:today+"T00:00:00+08:00",
  status:"complete", issues:[], releaseAllowed:false, ...overrides,
});
const hash = value => createHash("sha256").update(JSON.stringify(value)).digest("hex");
function snapshot(dir, data = panel(), changes = {}, metadata = {}) {
  const {kind,version,status,sourceDay,checkedAt} = data;
  const manifest = {version:"platform-v3", day:today, generatedAt:new Date().toISOString(), failures:[],
    releaseAllowed:false, panels:{[kind]:{version,status,sourceDay,checkedAt,hash:hash(data),...metadata}}, ...changes};
  fs.writeFileSync(panelFile(kind,dir), JSON.stringify(data,null,2));
  fs.writeFileSync(path.join(dir,"manifest.json"),JSON.stringify(manifest));
}
function isolate(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),"cluster-week-"));
  const mounted = path.join(dir,"mounted"), local = path.join(dir,"local");
  fs.mkdirSync(mounted);
  fs.mkdirSync(local);
  const env = { SEO_PLATFORM_SNAPSHOT_DIR:mounted, SEO_PLATFORM_PREVIEW_DIR:local,
    SEO_KNOWLEDGE_SNAPSHOT:undefined, SEO_COMPETITOR_SNAPSHOT:undefined, SEO_RETIREMENT_SNAPSHOT:undefined };
  for (const [name,value] of Object.entries(env)) {
    const set = v => v === undefined ? delete process.env[name] : process.env[name] = v;
    const original = process.env[name];
    set(value);
    t.after(()=>set(original));
  }
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  return {mounted,local};
}

test("panel parser accepts only declared kinds, literal statuses, read-only scope and string issue lists", () => {
  for (const kind of ["competitors","knowledge","retirements"]) {
    assert.equal(isPlatformKind(kind),true);
    for(const status of ["absent","failed","partial","complete"]) {
      const raw = panel({kind,status});
      assert.deepEqual(parsePlatformPanel(raw,kind),raw);
    }
  }
  assert.equal(isPlatformKind("../knowledge"),false);
  assert.throws(()=>panelFile("../knowledge","/safe"), /invalid_panel/);
  for(const bad of [null,[],panel({kind:"competitors"}),panel({status:"ok"}),panel({issues:[42]}),
    panel({releaseAllowed:true}),panel({releaseAllowed:undefined}),panel({status:["complete"]})]) {
    assert.equal(parsePlatformPanel(bad,"knowledge"),null);
  }
});

test("an authenticated request reads only the mounted snapshot, with no local fallback in either direction", async t => {
  const {mounted,local} = isolate(t);
  snapshot(mounted,panel({workflow:{privateNotes:"hidden",threadId:"opaque",messageBody:"hidden"}}));
  await assert.rejects(loadPanel("knowledge",false));
  snapshot(mounted,panel({origin:"mounted"}));
  snapshot(local,panel({origin:"local"}));
  assert.equal((await loadPanel("knowledge",false)).origin,"mounted");
  assert.equal((await loadPanel("knowledge",true)).origin,"local");
  process.env.SEO_KNOWLEDGE_SNAPSHOT = path.join(local,"override.json");
  fs.writeFileSync(process.env.SEO_KNOWLEDGE_SNAPSHOT,JSON.stringify(panel({origin:"preview-only"})));
  assert.equal((await loadPanel("knowledge",true)).origin,"preview-only");
  assert.equal((await loadPanel("knowledge",false)).origin,"mounted");
  fs.writeFileSync(process.env.SEO_KNOWLEDGE_SNAPSHOT,JSON.stringify(panel({releaseAllowed:true})));
  await assert.rejects(loadPanel("knowledge",true));
  assert.equal((await loadPanel("knowledge",false)).origin,"mounted");
  delete process.env.SEO_PLATFORM_SNAPSHOT_DIR;
  assert.equal(await loadPanel("knowledge",false),null);
  process.env.SEO_PLATFORM_SNAPSHOT_DIR = "relative";
  assert.equal(await loadPanel("knowledge",false),null);
  process.env.SEO_PLATFORM_SNAPSHOT_DIR = mounted;
  delete process.env.SEO_KNOWLEDGE_SNAPSHOT;
  delete process.env.SEO_PLATFORM_PREVIEW_DIR;
  assert.equal(await loadPanel("knowledge",true),null);
});

test("mounts require a valid manifest, bound metadata and exact digest even for byte-valid JSON", async t => {
  const {mounted} = isolate(t);
  const read = () => loadPanel("knowledge",false);
  await assert.rejects(read(), {code:"ENOENT"});
  for (const changes of [{version:"platform-v2"},{releaseAllowed:true},{day:tomorrow},{day:"2026-02-30"},{panels:{}}]) {
    snapshot(mounted,panel(),changes);
    await assert.rejects(read());
  }
  for (const metadata of [{hash:"no"},{version:"old"},{sourceDay:yesterday},{checkedAt:null},{status:"partial"}]) {
    snapshot(mounted,panel(),{},metadata);
    await assert.rejects(read());
  }
  for (const changes of [{sourceDay:tomorrow},{releaseAllowed:true},{issues:"bad"}]) {
    snapshot(mounted,panel(changes));
    await assert.rejects(read());
  }
  snapshot(mounted);
  fs.writeFileSync(panelFile("knowledge",mounted),JSON.stringify(panel({workflow:{planStatus:"verified"}})));
  await assert.rejects(read(), /snapshot_mismatch/);
});

test("mounted complete evidence needs its own version and check timestamp, absent evidence stays absent", async t => {
  const {mounted} = isolate(t);
  const absent = panel({version:"platform-v3",status:"absent",checkedAt:null,issues:["missing"]});
  snapshot(mounted,absent);
  assert.deepEqual(await loadPanel("knowledge",false),absent);
  for (const changes of [{version:undefined},{version:""},{checkedAt:undefined},{checkedAt:null},{checkedAt:"bad"}]) {
    snapshot(mounted,panel(changes));
    await assert.rejects(loadPanel("knowledge",false),JSON.stringify(changes));
  }
});

test("an old source cannot appear current via a refreshed manifest, and retains its own source date", async t => {
  const {mounted} = isolate(t);
  const old = panel({sourceDay:yesterday,checkedAt:yesterday+"T09:00:00+08:00",issues:["other"]});
  for (const day of [yesterday,today]) {
    snapshot(mounted,old,{day});
    const read = await loadPanel("knowledge",false);
    assert.equal(read.status,"partial");
    assert.equal(read.sourceDay,yesterday);
    assert.deepEqual(new Set(read.issues),new Set(["other","stale"]));
  }
});

test("mounted files must be bounded regular files, including the manifest", async t => {
  const {mounted,local} = isolate(t);
  snapshot(local);
  snapshot(mounted);
  for(const name of ["manifest.json","knowledge.json"]) {
    const file = path.join(mounted,name);
    fs.unlinkSync(file);
    fs.symlinkSync(path.join(local,name),file);
    await assert.rejects(loadPanel("knowledge",false));
    fs.unlinkSync(file);
    snapshot(mounted);
    fs.truncateSync(file,24*1024*1024+1);
    await assert.rejects(loadPanel("knowledge",false));
    snapshot(mounted);
  }
});

const cohort=()=> {
  const day=period.today;
  const track={state:"verified",hash:"a".repeat(64),day};
  const sites=["rackrate.org","modelfit.cc","rougecue.org"].map((siteDomain,i)=>{
    const target=i===2?2:15;
    return {
      siteDomain,safetyReview:i===2,
      baseline:{sessions:[55,213,60][i],organicSessions:i===0?0:5,pageViews:97,clicks:1,impressions:8,
        position:8.125,indexSample:3,indexPass:1,rankedTargets:i===2?null:8,top10:i===2?null:0,raw:"private"},
      attribution:{phase:"before-readback",readbackDay:day,firstFullDay:"2026-12-22",links:2,taggedLinks:i===2?0:2,
        outboundClicks:2,customClicks:null,taggedSessions:i===2?32:0,referralSessions:0,registrationUsers:0,
        joinedRegistrations:null,conversionRate:null,raw:"private"},
      weeks:[fri,"2026-12-25"].map((start,j)=>({
        start,end:shiftDay(start,6),version:j===0?55:43,target,originals:i===2?0:j?3:7,
        locked:i===2?0:j?0:7,lockedWithinTarget:i===2||j?0:3,lockedExcess:i===2||j?0:4,
        conditional:i===2||!j?0:3,vacant:i===2?2:12,closed:0,waitlist:0,conflicts:0,unknownLanguage:0,
        tasks:["private"],
      }))
    };
  });
  const weeks=sites[0].weeks.map(({start,end,version},idx)=>({
    start,end,version,sites:sites.map(({siteDomain,weeks})=>({
      siteDomain,mode:"content",target:weeks[idx].target,reserved:siteDomain==="rougecue.org"?0:3,
      remaining:siteDomain==="rougecue.org"?2:12,excess:0,tasks:[],days:[],
    }))
  }));
  return panel({sourceDay:day,status:"partial",workflow:{planStatus:"verified",day,weeks},
    reform:{version:"cluster-reform-v1",state:"partial",day,releaseAllowed:false,
      tracks:{attribution:{...track,state:"partial"},migration:track},
      window:{start:"2026-11-22",end:sat,cutoff:sat,asOf:day},sites,raw:"private"}});
};
const projected=(p,week=period)=>clusterWeek(week,[],p.workflow.weeks.find(w=>w.start===week.start),[],p);

test("the read-only baseline is a separate dated window, isolated by exact site and invisible on earlier weeks",()=>{
  const p=cohort();
  p.reform.sites.push({...p.reform.sites[0],siteDomain:"jev-llm.com"});
  const data=projected(p), rack=site(data,"rackrate.org"), rouge=site(data);
  assert.equal(rack.current.sessions,null);
  assert.equal(rack.coldStart.evidence.baseline.sessions,55);
  assert.equal(rack.coldStart.evidence.baseline.organicSessions,0);
  assert.equal(rack.coldStart.evidence.baseline.top10,0);
  assert.equal(rouge.coldStart.evidence.baseline.top10,null);
  assert.equal(rouge.coldStart.evidence.attribution.taggedSessions,32);
  assert.equal(rouge.coldStart.evidence.attribution.joinedRegistrations,null);
  assert.equal(rouge.coldStart.evidence.attribution.conversionRate,null);
  assert.equal(rouge.coldStart.safetyReview,true);
  assert.ok(data.sites.filter(s=>s.monitor).every(s=>s.coldStart===null));
  assert.doesNotMatch(JSON.stringify(data),/private/);
  assert.ok(projected(p,overviewPeriod("2026-12-11",now)).sites.every(s=>s.coldStart===null));
  assert.equal(rack.coldStart.migration.originals,7);
  const next=site(projected(p,overviewPeriod("2026-12-25",now)),"rackrate.org");
  assert.equal(next.coldStart.migration.originals,3);
  assert.equal(next.coldStart.migration.version,43);
  assert.equal(next.current.sessions,null);
});

test("proposal and historical evidence fail separately on stale or conflicting inputs",()=>{
  const p=cohort(), row=p.reform.sites[2];
  const get=()=>site(projected(p)).coldStart;
  const week=row.weeks[0];
  for (const change of [{version:44},{start:"2026-12-19"},{end:"2026-12-25"},{vacant:3},{target:3,vacant:3}]) {
    row.weeks[0]={...week,...change};
    assert.equal(get().migration,null);
    assert.equal(get().evidence.baseline.indexPass,1);
  }
  row.weeks[0]=week;
  row.attribution.conversionRate=0;
  assert.equal(get().evidence.attribution,null);
  row.attribution.conversionRate=null;
  row.attribution.phase="after-readback";
  assert.equal(get().evidence.attribution,null);
  row.baseline.indexPass=4;
  assert.equal(get().evidence,null);
  assert.equal(get().migration.target,2);
  row.baseline.indexPass=1;
  p.reform.tracks.attribution.hash=null;
  assert.equal(get().evidence,null);
  p.reform.sites.push(row);
  assert.equal(get(),null);
  p.reform.sites.pop();
  p.reform.releaseAllowed=true;
  assert.equal(get(),null);
  const old=site(projected(cohort(),{...period,today:"2026-12-22"})).coldStart;
  assert.equal(old.stale,true);assert.equal(old.migration,null);
  assert.equal(old.evidence.baseline.sessions,60);
});

test("five accessible selectors drill into the chosen site's pre-readback measurements, separate from the plan",()=>{
  const React=require("react"),{renderToStaticMarkup:render}=require("react-dom/server");
  const Module=require("node:module"),load=Module._load;
  const data=projected(cohort());
  let ClusterSummary;
  try {
    Module._load=function(name,...args){
      if(name.endsWith(".module.css")||name==="./PageHeader"||name==="./OverviewWeeks")return {};
      if(name==="./useSeoAnalytics")return {useOverviewRead:()=>({data})};
      if(name==="./AppLink")return ({href,children})=>React.createElement("a",{href},children);
      return load.call(this,name,...args);
    };
    ({ClusterSummary}=require("../src/components/ClusterDashboard.tsx"));
  } finally {Module._load=load;}
  const view=initialSite=>render(React.createElement(ClusterSummary,{week:fri,expanded:true,initialSite}));
  const rouge=view("rougecue.org");
  assert.equal(rouge.match(/aria-pressed=/g)?.length,5);
  assert.equal(rouge.match(/aria-pressed="true"/g)?.length,1);
  for(const text of ["冷启动基线","2026-11-22 至 2026-12-19 · 核验前","1 / 3","前 10 名 —",
    "UTM 到站会话 32","关联注册 —","转化率 —","2026-12-22","发布后效果待验证","专项安全审核","调整建议 · 只读","原排期 0"])
    assert.ok(rouge.includes(text),text);
  assert.doesNotMatch(rouge,/转化率 0|关联注册 0|private/);
  const rack=view("rackrate.org");
  assert.match(rack,/自然会话 0/);assert.match(rack,/前 10 名 0/);
  assert.match(rack,/保留原单 7（超额 4）/);assert.doesNotMatch(rack,/专项安全审核|到站会话 32/);
  for(const domain of ["jev-llm.com","mochichatbot.com"]) {
    const html=view(domain);
    assert.doesNotMatch(html,/调整建议|来源归因|冷启动基线|本周内容|href="(?!\/library\?collection=global)/);
    assert.match(html,/自然搜索会话/);
  }
});

test("the cluster-week GET keeps human access, private cache and explicit read source for the aggregate",async()=>{
  const Module=require("node:module"),load=Module._load;
  let actor="collector", localPreview=false, GET, panelReads=[],queries=0;
  const data=cohort();
  class Failure extends Error {constructor(code,message,status){super(message);this.status=status;}}
  try{
    Module._load=function(name,...args){
      if(name==="@/lib/seo-workflow-http")return {
        authorizeWorkflow:async()=>({actor,localPreview}),
        workflowErrorResponse:error=>new Response(null,{status:error.status??503}),
        workflowHeaders:{"cache-control":"private, no-store"},
      };
      if(name==="@/lib/seo-workflow-state")return {WorkflowError:Failure};
      if(name==="@/lib/library-overview")return {overviewPeriod:week=>overviewPeriod(week,now)};
      if(name==="@/lib/prisma")return {prisma:{seoAnalyticsDay:{findMany:async()=>{queries++;return [];}}}};
      if(name==="@/lib/seo-analytics-files")return {readAnalyticsEvidence:async()=>[]};
      if(name==="@/lib/services/seo-acquisition-period")return {readAcquisitionPeriods:async()=>[]};
      if(name==="@/lib/services/platform-panels")return {loadPanel:async(...args)=>{panelReads.push(args);return data;}};
      return load.call(this,name,...args);
    };
    ({GET}=require("../src/app/api/seo/cluster-week/route.ts"));
  } finally {Module._load=load;}
  const call=(week=fri)=>GET(new Request("https://example.org/api/seo/cluster-week?planWeek="+week));
  assert.equal((await call()).status,403);
  actor="human";
  assert.equal((await call(fri+"&planWeek="+fri)).status,400);
  assert.equal((await call(sat)).status,400);
  assert.equal(panelReads.length,0);assert.equal(queries,0);
  const response=await call();
  assert.equal(response.headers.get("cache-control"),"private, no-store");
  const report=await response.json();
  assert.equal(report.sites.length,5);
  assert.equal(site(report).coldStart.migration.target,2);
  assert.equal(site(report).coldStart.evidence.attribution.taggedSessions,32);
  assert.doesNotMatch(JSON.stringify(report),/private/);
  data.workflow.planStatus="partial";
  localPreview=true;
  const partial=site(await (await call()).json());
  assert.equal(partial.plan,null);assert.equal(partial.coldStart.migration,null);
  assert.equal(partial.coldStart.evidence.baseline.indexPass,1);
  assert.deepEqual(panelReads,[["knowledge",false],["knowledge",true]]);
  assert.equal(queries,1);
});
