const {test}=require("node:test");
const assert=require("node:assert/strict");
const {businessWeek,capacity,selectDrafts,permitRelease}=require("../scripts/lib/flatkey-delivery.cjs");
const now=new Date("2026-12-18T10:20:00+08:00");
const task={id:"ABC",country:"BR",language:"pt-BR",kind:"blog",status:"ready",keyword:" Quanto custa a API? ",pageUrl:"https://flatkey.ai/pt/blog/conta",siteDomain:"flatkey.ai",dueAt:"2026-12-17T15:00:00+08:00"};
test("Friday business week with independent drafting and rewriting counts and holiday skip",()=>{
 assert.equal(businessWeek(now)[0].toISOString().slice(0,10),"2026-12-18");
 const rows=capacity(now);
 for(const language of ["en-US","es-ES","pt-BR"])for(const kind of ["new","refresh"])
  assert.equal(rows.filter(t=>t.language===language&&t.kind===kind).length,5);
 assert.equal(capacity(new Date("2027-01-01T11:00:00+08:00")).length,24);
});
test("archive is read-only, exact queries kept and the second run cannot double count a slot",()=>{
 const rows=[task,{...task,id:"other",pageUrl:task.pageUrl+"-2"},{...task,id:"WRONG",country:"US"},{...task,id:"de",language:"de",country:"DE"}];
 const queue=selectDrafts(rows,now);
 assert.deepEqual(queue.picks.map(r=>r.keyword),[task.keyword]);
 assert.deepEqual(queue.deferred,["other"]);
 assert.equal(queue.picks[0].queryLanguage,null);
 assert.equal(selectDrafts(rows,now,queue.picks).picks.length,0);
 assert.equal(selectDrafts(rows,new Date("2026-12-19T11:00:00+08:00")).picks.length,0);
});
test("guard all blog releases even on a stale queue, official same path and exact version required",()=>{
 const tool={...task,kind:"technical",pageUrl:"https://flatkey.ai/tools/cost",contentVersion:"v1"};
 const candidate={approvalId:"A",pageUrl:tool.pageUrl,previewUrl:"https://staging-website.flatkey.ai/tools/cost",contentVersion:"v1"};
 assert.equal(permitRelease(tool,candidate),true);
 assert.equal(permitRelease(task,candidate),false);
 for(const bad of [{contentVersion:"v2"},{approvalId:null},{pageUrl:task.pageUrl},{previewUrl:"https://example.org/tools/cost"}])
  assert.equal(permitRelease(tool,{...candidate,...bad}),false);
});