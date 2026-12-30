const test=require("node:test"),assert=require("node:assert/strict");
const fs=require("node:fs"),ts=require("typescript");
require.extensions[".ts"]=(m,file)=>m._compile(ts.transpileModule(fs.readFileSync(file,"utf8"),{
  compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}
}).outputText,file);
const {advanceSignal,signalSchema}=require("../src/lib/seo-signals.ts");
const {proposedWeek}=require("../src/lib/work-directory.ts");
const ja={date:"2026-12-30",country:"JP",lane:"extra",index:1,keyword:"ローカルllm",topic:"Local LLM",origin:"TopicMap",note:"核对入口"};
const br={...ja,country:"BR",keyword:"porta ollama",target:"https://flatkey.ai/pt/blog/porta-ollama"};
const update={...ja,date:"2026-12-31",lane:"refresh",index:3,country:"US",keyword:"inference cost",target:"https://flatkey.ai/blog/prices"};
const report={day:ja.date,week:"2026-12-25",source:"a".repeat(64),calendarHash:"b".repeat(64),site:"flatkey.ai",
  observedAt:"2026-12-30T08:30:00.000Z",channel:"keyword-plan",releaseAllowed:false,rows:[ja,br,update]};
const plan={start:report.week,preapprovedIds:["br"],slots:[
  {...ja,order:{id:"ja",keyword:"original",state:"drafting",pageUrl:"https://flatkey.ai/ja/blog/original"}},
  {...br,order:{id:"br",keyword:br.keyword,state:"research",pageUrl:br.target}},
  {...update}, {...ja,country:"ES"}]};
test("the schedule preserves live workflow state independently of keyword readiness",()=>{
  const before=structuredClone(plan);
  assert.ok(signalSchema.safeParse(report).success);
  assert.deepEqual(proposedWeek(plan,report).rows.map(r=>r.stage),["drafting","preapproved","proposed","vacant"]);
  assert.equal(proposedWeek(plan,report).rows[0].keyword,"original");
  assert.deepEqual(plan,before);
  assert.equal(proposedWeek({...plan,start:"2027-01-01"},report),undefined);
  assert.equal(proposedWeek(plan,null),undefined);
  const shadow={...plan,slots:[...plan.slots,{...update,index:4,order:{id:"x",state:"held",keyword:"other query",pageUrl:update.target}}]};
  assert.equal(proposedWeek(shadow,report).rows[2].stage,"vacant");
  assert.equal(proposedWeek(shadow,report).rows.at(-1).stage,"held");
});
test("reject duplicate, unsafe, stale, invented execution and cross-market data",()=>{
  for(const extra of [ja,{...ja,date:"2026-12-24"},{...ja,date:"2026-12-31"},{...ja,keyword:"other"},
    {...br,country:"JP",index:2},{...br,index:2,keyword:"another"},{...ja,target:"https://someone.com"},
    {...update,target:undefined},{...update,index:0},{...ja,stage:"drafting"},{...ja,runId:"forged"}]){
    const rows=[ja,br,update,extra];
    assert.equal(signalSchema.safeParse({...report,rows}).success,false);
    if(![ja,br,update].includes(extra)&&extra.date!=="2026-12-31"&&extra.keyword!=="another"&&extra.keyword!=="other")
      assert.equal(signalSchema.safeParse({...report,rows:[extra]}).success,false);
  }
  const now=new Date("2026-12-30T10:00:00Z");
  const saved=advanceSignal(null,{report,expectedRevision:0},now);
  assert.equal(advanceSignal(saved,{report,expectedRevision:0},now),saved);
  assert.throws(()=>advanceSignal(saved,{report:{...report,source:"e".repeat(64)},expectedRevision:0},now),/revision_conflict/);
});

test("secondary terms remain bound to their original market, keyword and matching page",()=>{
  const keywordGroup={primary:update.keyword,country:"US",language:"en",intent:"Compare inference costs",
    secondary:[{query:"inference pricing",need:"Explain comparable inference prices",
      source:update.target,sourceHash:"e".repeat(64)}]};
  const withGroup={...report,rows:[ja,br,{...update,keywordGroup}]};
  assert.equal(signalSchema.safeParse(withGroup).success,true);
  assert.deepEqual(proposedWeek(plan,withGroup).rows[2].keywordGroup,keywordGroup);
  const mismatch={...withGroup,rows:[{...update,keywordGroup:{...keywordGroup,country:"BR"}}]};
  assert.equal(signalSchema.safeParse(mismatch).success,false);
});
