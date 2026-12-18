const assert=require("node:assert/strict"),{test}=require("node:test"),fs=require("node:fs"),path=require("node:path"),Module=require("node:module"),ts=require("typescript");
const root=path.resolve(__dirname,".."),original=Module._load;
let allowed=false,reads=0,items=[],topicReads=[];
Module._load=function(name,parent,...rest){
  if(name==="@/lib/seo-workflow-http")return{authorizeWorkflow:async()=>{if(!allowed)throw new Error("unauthorized");return{actor:"human",localPreview:false}},workflowHeaders:{"Cache-Control":"private, no-store"},workflowErrorResponse:()=>Response.json({message:"请先登录"},{status:401})};
  if(name==="@/lib/services/growth-hotspots")return{loadGrowthHotspotView:async()=>{reads++;return{version:"growth-hotspots-v9",items}},loadSavedHotspotTopics:async ids=>{topicReads.push(ids);return [{id:"saved-topic",text:"TopicMap 原话题",sites:[{siteDomain:"flatkey.ai"}]}]}};
  return original.call(this,name.startsWith("@/")?path.join(root,"src",name.slice(2)):name,parent,...rest);
};
require.extensions[".ts"]=(module,file)=>module._compile(ts.transpileModule(fs.readFileSync(file,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,file);
const route=require("../src/app/api/seo/growth/hotspots/route.ts");
test("unauthenticated hotspot reads cannot touch the source records",async()=>{allowed=false;reads=0;assert.equal((await route.GET(new Request("https://seo.test/api/seo/growth/hotspots"))).status,401);assert.equal(reads,0);});
test("hotspot read rejects mutation/filter parameters and has no write method",async()=>{allowed=true;reads=0;const response=await route.GET(new Request("https://seo.test/api/seo/growth/hotspots?approve=1"));assert.equal(response.status,400);assert.equal(reads,0);assert.equal(route.POST,undefined);assert.equal(route.DELETE,undefined);});
test("authorized projection is private, does not cache or schedule a background run",async()=>{allowed=true;reads=0;const response=await route.GET(new Request("https://seo.test/api/seo/growth/hotspots"));assert.equal(response.status,200);assert.equal(response.headers.get("cache-control"),"private, no-store");assert.equal(reads,1);assert.deepEqual((await response.json()).items,[]);});

test("hotspot pagination preserves the original projection and order", async () => {
  allowed = true;
  const url = "https://seo.test/api/seo/growth/hotspots";
  items = Array.from({ length: 12 }, (_, index) => ({ id: `hotspot-${index}`, stage: "expired", taskIds: [`original-${index}`] }));
  try {
    const legacy = await (await route.GET(new Request(url))).json();
    assert.deepEqual(legacy, { version: "growth-hotspots-v9", items });
    const first = await (await route.GET(new Request(`${url}?page=1`))).json();
    const second = await (await route.GET(new Request(`${url}?page=2`))).json();
    assert.deepEqual(first.pagination, { page: 1, total: 12, pageCount: 2 });
    assert.deepEqual(second.pagination, { page: 2, total: 12, pageCount: 2 });
    assert.equal(first.items.length, 10);
    assert.deepEqual([...first.items, ...second.items], items);
    assert.deepEqual(await (await route.GET(new Request(`${url}?page=99`))).json(), second);
    const before = reads;
    for (const query of ["page=0", "page=1.5", "page=", "page=1&page=2", "page=2&approve=1"]) {
      assert.equal((await route.GET(new Request(`${url}?${query}`))).status, 400);
    }
    assert.equal(reads, before);
  } finally { items = []; }
});

test("topic-first hotspot reads page groups before returning unchanged original keyword records", async () => {
  allowed = true;
  const url = "https://seo.test/api/seo/growth/hotspots";
  const item = (event, keyword, options = {}) => {
    const site = options.site ?? "flatkey.ai";
    return { id: `hotspot:${event}|${site}|US|en|${keyword}`, title: `已保存事件 ${event}`, site, keyword, eventAt: "2026-11-25T08:30:00Z", taskIds: [keyword], ...options };
  };
  const firstWord = item("original-event", "original GPU term", { topicId: "saved-topic", taskIds: ["original-research"] });
  const secondWord = item("later-event", "另一个原词", { topicId: "saved-topic", taskIds: ["original-research", "original-blog"] });
  const pending = item("unlinked-event", "new GPU", { taskIds: ["saved-unlinked-research"] });
  const pendingRelated = item("unlinked-event", "New GPU system", { taskIds: ["saved-unlinked-blog"] });
  const differentSite = item("unlinked-event", "new GPU", { site: "modelfit.cc", topicId: "saved-topic" });
  items = [pending, firstWord, secondWord, pendingRelated, differentSite, ...Array.from({ length: 9 }, (_, index) => item(`event-${index}`, `word-${index}`))];
  topicReads = [];
  try {
    const first = await (await route.GET(new Request(`${url}?view=topics`))).json();
    const second = await (await route.GET(new Request(`${url}?view=topics&page=2`))).json();
    assert.deepEqual(first.pagination, { page: 1, total: 12, pageCount: 2 });
    assert.equal(first.topics.length, 10);
    assert.equal(second.topics.length, 2);
    assert.equal(first.items, undefined, "topic list cannot include the keyword table data");
    assert.deepEqual(first.topics[0], { key: "flatkey.ai:topic:saved-topic", site: "flatkey.ai", topicId: "saved-topic", title: "TopicMap 原话题", keywordCount: 2, taskCount: 2, latestEventAt: "2026-11-25T08:30:00Z" });
    const topic = async key => (await route.GET(new Request(`${url}?${new URLSearchParams({ view: "topics", topic: key })}`))).json();
    assert.deepEqual((await topic(first.topics[0].key)).items, [firstWord, secondWord]);
    const unlinked = await topic("flatkey.ai:event:unlinked-event");
    assert.equal(unlinked.topic.topicId, null);
    assert.equal(unlinked.topic.title, pending.title);
    assert.deepEqual(unlinked.items, [pending, pendingRelated]);
    assert.deepEqual((await topic("modelfit.cc:event:unlinked-event")).items, [differentSite]);
    assert.equal((await topic("unknown-topic")).topic, null);
    assert.ok(topicReads.every(ids => ids.length === 1 && ids[0] === "saved-topic"));
    const count = reads;
    for (const query of ["view=topics&topic=", "view=topics&topic=a&topic=b", "view=terms", "topic=abc", "view=topics&approve=1"]) {
      assert.equal((await route.GET(new Request(`${url}?${query}`))).status, 400);
    }
    assert.equal(reads, count);
  } finally { items = []; }
});

test("event highlights need a live window and separate saved sources before global filtering and pagination", () => {
  const {growthHotspotTopicPage}=require("../src/lib/growth-hotspot-topics.ts");
  const generatedAt="2026-12-19T12:00:00Z", eventAt="2026-12-13T12:00:00Z", validUntil="2026-12-20T12:00:00Z";
  const officialEvidence=[{url:"https://vendor.test/event",observedAt:eventAt}],demandEvidence=[{url:"https://research.test/need",observedAt:eventAt}];
  const row=(key, patch={})=>({id:"hotspot:"+key+"|flatkey.ai|US|en|"+key,site:"flatkey.ai",title:key,stage:"scheduled",taskIds:[key],keyword:key,eventAt,validUntil,officialEvidence,demandEvidence,...patch});
  const mixed=[
    row("expired",{validUntil:generatedAt,stage:"published"}),row("rejected",{stage:"rejected"}),row("later",{eventAt:validUntil}),
    row("no-official",{officialEvidence:[]}),row("same-url",{demandEvidence:officialEvidence}),row("no-demand",{demandEvidence:[]}),
    row("future-source",{demandEvidence:[{...demandEvidence[0],observedAt:validUntil}]}),
    row("missing-clock",{validUntil:"invalid"}),row("old-stage",{stage:"expired"}),
    row("x",{topicId:"one"}),row("y",{topicId:"one",validUntil:"2026-12-19T14:00:00Z"}),row("z",{topicId:"one",stage:"rejected"}),
    ...Array.from({length:11},(_,idx)=>row("trend-"+idx)),
  ];
  const saved=[{id:"one",text:"One",sites:[{siteDomain:"flatkey.ai"}]}];
  const page=(index,onlyActive=false,topic=null)=>growthHotspotTopicPage({generatedAt,items:mixed},saved,index,topic,onlyActive);
  const result=page(1);
  assert.equal(result.totalTopics,21);
  assert.equal(result.activeTopics,12);
  assert.equal(result.topics[0].activeCount,2);
  assert.equal(result.topics[0].keywordCount,3);
  assert.equal(result.topics[0].nextExpiry,"2026-12-19T14:00:00Z");
  assert.ok(result.topics.every(row=>row.activeCount));
  const last=page(2,true);
  assert.equal(last.topics.length,2);
  assert.equal(last.pagination.total,12);
  assert.equal(last.pagination.pageCount,2);
  assert.ok(last.topics.every(row=>row.activeCount===1));
  assert.deepEqual(page(1,true,result.topics[0].key).items,mixed.filter(row=>row.topicId));
  assert.equal(growthHotspotTopicPage({items:mixed},saved,1,null,true).pagination.total,0);
});
test("only topic summaries allow the explicit active flag", async()=>{
  allowed=true; items=[];
  const get=qs=>route.GET(new Request("https://seo.test/api/seo/growth/hotspots?"+qs));
  for(const invalid of ["active=1","view=topics&active=true","view=topics&topic=x&active=1","view=topics&active=1&active=1"]) {
    assert.equal((await get(invalid)).status,400);
  }
  const live=await get("view=topics&active=1");
  assert.equal(live.status,200);
  assert.equal((await live.json()).activeTopics,0);
});
