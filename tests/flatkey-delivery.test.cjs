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
const {filterDrafts,reserveDraft}=require("../scripts/lib/flatkey-draft-slots.cjs");
test("the two work sessions and multiple topics share each original slot",()=>{
 const fs=require("node:fs"),path=require("node:path"),os=require("node:os");
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"fk-draft-slots-"));
 const hot={...task,id:"hot",capacityClass:"authorized_hotspot_extra",keyword:"outra pauta",pageUrl:task.pageUrl+"-new"};
 const second={...task,id:"next",keyword:"próxima pauta",pageUrl:task.pageUrl+"-next"};
 const rewrite={...task,id:"rewrite",kind:"optimization"};
 const old={...task,id:"prior",language:"ja",country:"JP"};
 const other={...task,id:"unrelated",siteDomain:"modelfit.cc"};
 const set=tasks=>({candidates:tasks.map(t=>({task:t}))});
 const ids=(list,clock=now)=>filterDrafts(set(list),root,clock).candidates.map(r=>r.task.id);
 assert.deepEqual(ids([task,hot,second,rewrite,old,other]),["hot","rewrite","unrelated"]);
 assert.deepEqual(ids([{...task,status:"drafting"},hot]),["ABC"]);
 assert.deepEqual(ids([hot,{...task,kind:"technical"}],new Date("2026-12-18T10:14:59+08:00")),["ABC"]);
 reserveDraft(hot,root,now);
 const afternoon=new Date("2026-12-18T14:15:00+08:00");
 reserveDraft(hot,root,afternoon);
 assert.throws(()=>reserveDraft(second,root,afternoon),/daily_language_slot/);
 assert.throws(()=>reserveDraft({...hot,id:"other",kind:"optimization"},root,afternoon),/daily_language_slot/);
 assert.throws(()=>reserveDraft({...hot,wordLanguage:"ja"},root,afternoon),/verify_draft_scope/);
 assert.deepEqual(ids([second,hot,rewrite,old],afternoon),["hot","rewrite"]);
 reserveDraft(rewrite,root,afternoon);
 assert.equal(ids([second],new Date("2026-12-21T10:15:00+08:00")).length,1);
 assert.deepEqual(ids([second],new Date("2026-12-19T10:15:00+08:00")),[]);
 const dir=path.join(root,"seo-rank-loop","quality","draft-slots","2026-12-18");
 assert.equal(fs.readdirSync(dir).length,2);
 for(const name of fs.readdirSync(dir)){const value=JSON.parse(fs.readFileSync(path.join(dir,name)));assert.equal(value.releaseAllowed,false);}
 fs.rmSync(root,{recursive:true,force:true});
});
