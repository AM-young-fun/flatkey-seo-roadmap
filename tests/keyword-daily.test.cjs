const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const { run, collectView, windowFor, coverage } = require("../scripts/seo-loop/keyword-daily.cjs");
const { validateDay, validateRows, PROPERTY, ROWS, shift } = require("../scripts/lib/keyword-day.cjs");
const clock = () => new Date("2026-12-19T03:00:00.000Z");
const period = windowFor(clock());
const sample = (keys = ["usa", "case É"]) => ({ keys, clicks: 0, impressions: 1, position: 2.5 });
const source = async req => {
  assert.equal(req.type, "web"); assert.equal(req.dataState, "final");
  assert.ok(req.endDate <= period.cutoff);
  return {responseAggregationType: req.aggregationType, rows: req.dimensions[0] === "date"
    ? Array.from({length: 28}, (_, i) => sample([shift(req.endDate, i - 27)]))
    : [sample(req.aggregationType === "byPage" ? ["usa", "https://flatkey.ai/blog/test#intro", "case É"] : undefined)]};
};
function directory(t) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "keyword-daily-"));
  t.after(() => fs.rmSync(base,{ recursive: true, force: true }));
  return base;
}
test("11:00 Shanghai includes weekends and honours the LA midnight and DST", async () => {
  assert.deepEqual(period, { businessDay:"2026-12-19", eligible:true, cutoff:"2026-12-17" });
  assert.equal(windowFor(new Date("2026-08-21T06:59:59Z")).cutoff, "2026-08-19");
  assert.equal(windowFor(new Date("2026-08-21T07:00:00Z")).cutoff, "2026-08-20");
  const out = await run({clock:()=>new Date("2026-12-19T02:59:59Z"), read:()=>assert.fail()});
  assert.equal(out.status, "skipped");
});
test("a completed day replays offline and preserves the original receipt, fragments and identities", async t => {
  const base = directory(t), calls = [];
  const out = await run({base, clock, read:req => {calls.push(req); return source(req);}});
  assert.equal(out.status, "complete"); assert.equal(calls.length, 57);
  const file = path.join(base,"keyword-library/days",period.cutoff + ".json");
  const before = fs.readFileSync(file);
  const day = validateDay(JSON.parse(before),clock());
  assert.equal(day.byPage.rows[0][1], "https://flatkey.ai/blog/test#intro");
  assert.equal(day.byProperty.rows[0][1], "case É");
  const again = await run({base, clock, read:()=>assert.fail()});
  assert.equal(again.reused, true);assert.deepEqual(again.days, out.days);
  day.byProperty.rows[0][2]=1;
  fs.writeFileSync(file,JSON.stringify(day));
  const changed = await run({base,clock,read:()=>assert.fail()});
  assert.equal(changed.status, "partial");assert.equal(changed.issues[0].reason, "changed_evidence");
  assert.equal(JSON.parse(fs.readFileSync(path.join(base,"data",period.businessDay,"keyword-library.json"))).status, "complete");
});
test("only incomplete sources resume and a daily lock never starts another run", async t => {
  const base = directory(t), calls = [];
  const out = await run({base, clock, read:req => {
    if (req.startDate === period.cutoff && req.aggregationType === "byPage") throw Error("connection");
    return source(req);
  }});
  assert.deepEqual(out.gaps,[period.cutoff]); assert.equal(out.days.length,27);
  const lock = path.join(base,"keyword-library/collect.lock");
  fs.writeFileSync(lock, "unresolved");
  assert.equal((await run({base,clock,read:()=>assert.fail()})).status,"blocked");
  fs.unlinkSync(lock);
  const retry = await run({base, clock, read:req => { calls.push(req);return source(req); }});
  assert.equal(retry.status, "complete");
  assert.deepEqual(calls.map(x=>x.dimensions), [["country","page","query"]]);
  assert.deepEqual(out.days,retry.days.slice(0,27));
});
test("prior complete byPage data is reused only within the exact daily property and scope", async t=>{
  const base = directory(t);
  fs.mkdirSync(path.join(base,"gsc-final"));
  for (const [n, property] of [[0,PROPERTY],[-1,"sc-domain:example.org"]]) {
    const d = shift(period.cutoff,n);
    fs.writeFileSync(path.join(base,"gsc-final",d+".json"), JSON.stringify({date:d,startDate:d,endDate:d,type:"web",
      dataState:"final",aggregationType:"byPage",dimensions:["country","page","query"],complete:true,observedAt:clock().toISOString(),
      property, rowLimit:ROWS, rows:[sample(["bra","https://flatkey.ai/pt/compute","A100"])]}));
  }
  const out = await run({base,clock,read:source});
  assert.equal(out.pageCacheHits,1);assert.equal(out.pageFetched,27);assert.equal(out.propertyFetched,28);
});
test("official coverage gaps, duplicate keys, invalid evidence, wrong source and row limits fail closed", async t=>{
  const base = directory(t);
  const out = await run({base,clock,read:async req=>{
    const data = await source(req);
    if (req.dimensions[0]==="date")data.rows.splice(1,1);
    return data;
  }});
  assert.equal(out.status,"partial");assert.deepEqual(out.gaps,[shift(period.cutoff,-26)]);
  await assert.rejects(coverage(async()=>({responseAggregationType:"byProperty",rows:[sample([period.cutoff]),sample([period.cutoff])]}),period.cutoff),/invalid_coverage/);
  await assert.rejects(collectView("byPage",period.cutoff,async()=>({responseAggregationType:"byProperty"}),clock),/wrong_aggregation/);
  for (const bad of [[["USA","a",1,2,3]],[["usa","q",0,0,2]], [["usa","q",1,2,null]], [["usa","a",1,2,3],["usa","a",3,4,5]]])
    assert.throws(()=>validateRows(bad,"byProperty"));
  for (const url of ["https://flatkey.ai.evil.org", "https://user@flatkey.ai/", "javascript:alert(1)"])
    assert.throws(()=>validateRows([["usa",url,"x",0,2,2]],"byPage"));
  const day = JSON.parse(fs.readFileSync(path.join(base,"keyword-library/days",period.cutoff+".json")));
  for (const bad of [{...day,type:"image"},{...day,date:"2026-12-18"},{...day,complete:false},{...day,property:"https://example.org/"},
    {...day,dataState:"all"}, {...day,extra:true},{...day,byProperty:{...day.byProperty,pageSizes:[ROWS]}}])
    assert.throws(()=>validateDay(bad,clock()));
});
test("pagination reconciles exactly full pages and refuses capped or repeated pages",async()=>{
  const rows=Array.from({length:ROWS},(_,i)=>sample(["esp",String(i)]));
  const request = next=>async req=>({responseAggregationType:"byProperty",rows:req.startRow===0?rows:next});
  const result=await collectView("byProperty",period.cutoff,request([]),clock);
  assert.deepEqual(result.pageSizes,[ROWS,0]);
  await assert.rejects(collectView("byProperty",period.cutoff,request(rows),clock),/row_limit/);
  await assert.rejects(collectView("byProperty",period.cutoff,request([rows[0]]),clock),/duplicate_row/);
});

test("partial retries retain known hashes during a coverage outage and never replace a lost day", async t=>{
  const base=directory(t);
  const first=await run({base,clock,read:async req=>{
    const res=await source(req);
    if(req.dimensions[0]==="date")res.rows.splice(1,1);
    return res;
  }});
  const saved=first.days[0];
  const second=await run({base,clock,read:async()=>{throw Error("temporary");}});
  assert.equal(second.status,"partial");assert.equal(second.preserved.length,27);
  assert.equal(second.preserved[0].sha256,saved.sha256);
  const file=path.join(base,"keyword-library/days",saved.date+".json");
  const bytes=fs.readFileSync(file);
  fs.unlinkSync(file);
  let knownRead=false;
  const third=await run({base,clock,read:req=>{
    if(req.startDate===saved.date) knownRead=true;
    return source(req);
  }});
  assert(!knownRead);assert(!fs.existsSync(file));assert.equal(third.status,"partial");
  assert.equal(third.issues[0].reason,"changed_evidence");
  fs.writeFileSync(file,bytes);
  const last=await run({base,clock,read:()=>assert.fail()});
  assert.equal(last.status,"complete");assert.deepEqual(last.days[0],saved);
});
test("a complete receipt without all verified immutable day hashes does not silently requery or repair itself",async t=>{
  const base=directory(t);
  const receipt=await run({base,clock,read:source});
  const file=path.join(base,"data",period.businessDay,"keyword-library.json");
  receipt.days.pop();fs.writeFileSync(file,JSON.stringify(receipt));
  await assert.rejects(run({base,clock,read:()=>assert.fail()}),/invalid_day/);
  assert.equal(JSON.parse(fs.readFileSync(file)).days.length,27);
});
