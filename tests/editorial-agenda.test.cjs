const intake = require("./editorial-evidence.cjs");
const test=require("node:test"),assert=require("node:assert/strict");
require("./register-ui-modules.cjs");
const {buildWeeks,allowedToday,agendaSlots,editorialSlots,executionMap}=require("../scripts/lib/flatkey-weekly.cjs");
const {prepareAgenda}=require("../src/lib/editorial-agenda.ts");
const {workflowSnapshot,workflowHash}=require("../src/lib/seo-workflow-state.ts");
const {workDirectory,backlinkDirectory}=require("../src/lib/work-directory.ts");
const {buildLibrary,activeTerm}=require("../src/lib/keyword-library.ts");
const {changeBacklinkBook,collectionInput}=require("../src/lib/backlinks.ts");
const {guardOpportunities,currentReply,visibleReply}=require("../src/lib/backlink-receipts.ts");
const now=new Date("2026-12-20T21:00:00+08:00"),mon=new Date("2026-12-21T10:16:00+08:00");
const start="2026-12-18",date="2026-12-21";
const t={siteDomain:"flatkey.ai",kind:"blog",id:"original",wordLanguage:"en",topicId:"topic",keywordId:"kw",title:"original",keyword:"gateway API",country:"US",language:"en",
 pageUrl:"https://flatkey.ai/blog/first",dueAt:date+"T10:15:00+08:00",status:"ready",weekStart:date,source:"automation",dependencies:[]};
const plan={id:"test-plan",version:53,taskIds:[t.id],weekStart:date,status:"scheduled",targets:{cadence:"growth",executionRange:{start,end:"2026-12-24"}}};
const graph={plans:[plan],tasks:[t],publications:[]};
const req={version:0,start,planId:plan.id,planVersion:53,action:"replace",requestId:"preview"};
const order={id:"ed-source",date,country:"US",index:0,lane:"regular",title:"Comparison question",type:"comparison",comparison:"competitor",
 state:"research",sourceHash:"a".repeat(64)};
const orders=[order];
test("linked research and incomplete assignments retain the original slot and only a verified version counts",()=>{
 const {weeklyProgressReport}=require("../src/lib/overview-progress.ts");
 const range={start,end:"2026-12-24"};
 const task={...t,contentVersion:"v2"};
 const receipt={kind:"source_blog",taskId:t.id,siteDomain:t.siteDomain,pageUrl:t.pageUrl,
   country:"US",language:"en",publishedAt:mon.toISOString(),status:"verified",contentVersion:"v2"};
 for(const state of ["research","assigned"]){
  const linked={...order,taskId:t.id,state,keyword:t.keyword,queryLanguage:"en",pageUrl:t.pageUrl};
  const agenda={start,version:1,orders:[linked]};
  const weeks=buildWeeks({...graph,tasks:[task],agendas:[agenda],now:mon});
  const week=weeks[0];
  assert.equal(week.slots.find(s=>s.taskId===t.id).order.id,order.id);
  assert.equal(week.summary.readyNew,0);
  assert.equal(week.summary.research,state==="research"?1:0);
  assert.equal(allowedToday(task,weeks,mon),false);
  const snap={...graph,flatkeyWeeks:weeks,tasks:[task],optimizations:[],historicalImports:[],issues:[],approvals:[]};
  const progress=p=>weeklyProgressReport(range,{...snap,publications:p},null,mon).rows;
  assert.deepEqual(progress([]),[]);
  assert.deepEqual(progress([{...receipt,contentVersion:"v1"}]),[]);
  assert.deepEqual(progress([receipt]),[{id:order.id,channel:"regular",deferred:false,done:true}]);
  for(const period of [start,"all"]){
   const rows=workDirectory(snap,new Map(),period,mon).rows.filter(r=>r.id===t.id);
   assert.equal(rows.length,1);
   assert.equal(rows[0].marker.orderId,order.id);
   assert.ok(!rows[0].plannedTarget && !rows[0].taskChannel && !rows[0].executionWeek);
  }
 }
});
const prepare=(list,input,clock=now)=>prepareAgenda(input,list,graph,clock);
test("binding an unassigned regular slot preserves research, slot identity and the original version",()=>{
 const initial=prepare([],{...req,orders});
 const fields={keyword:"verbatim query",pageUrl:"https://flatkey.ai/blog/query",queryLanguage:"en"};
 const bind={...req,version:1,action:"bind",id:order.id,sourceHash:order.sourceHash,...fields,
   topicBinding:{keywordId:"kw",topicId:"topic"},intake:intake({...order,...fields})};
 for(const change of [{sourceHash:"7".repeat(64)},{planVersion:52},{topicBinding:undefined},{intake:undefined},
   {intake:{...bind.intake,pending:1}},{keyword:"different"},{pageUrl:fields.pageUrl+"-2026"}]){
   assert.throws(()=>prepare([initial],{...bind,...change},mon));
 }
 const saved=prepare([initial],bind,mon);
 assert.deepEqual(initial.orders,[order]);
 assert.deepEqual(saved.orders,[{...order,...fields,intake:bind.intake,topicBinding:{...bind.topicBinding,
   planId:plan.id,planVersion:plan.version,version:2}}]);
 const week=buildWeeks({...graph,agendas:[saved],now:mon})[0];
 assert.equal(week.summary.readyNew,0);
 assert.equal(week.summary.research,1);
 assert.throws(()=>prepare([saved],bind,mon),{code:"agenda_conflict"});
 assert.throws(()=>prepare([saved],{...bind,version:2},mon));
 assert.deepEqual(prepare([saved],{...req,version:2,orders:[]},mon).orders,saved.orders);
});
test("rebuilds working days including holiday and partial weeks without changing originals",()=>{
 assert.equal(editorialSlots(start).length,60);
 assert.equal(agendaSlots("2026-12-25",[],true).length,75);
 assert.equal(editorialSlots("2026-12-25").length,80);
 assert.equal(editorialSlots("2027-01-01").length,64);
 assert.equal(editorialSlots("2027-02-05").length,0);
 const list=editorialSlots(start).map(({date,lane,index,country},i)=>({...order,title:"question "+i,id:"ed-"+i,date,lane,index,country,
  model:"model",...(lane==="refresh"?{keyword:"raw "+i,pageUrl:"https://flatkey.ai"+({US:"",ES:"/es",BR:"/pt"})[country]+"/blog/old-"+i}:{})}));
 const saved=prepare([],{...req,orders:list});
 const before=structuredClone(graph);
 const weeks=buildWeeks({...graph,agendas:[saved],now});
 assert.equal(weeks[0].summary.regular,12);
 assert.equal(weeks[0].summary.extra,24);assert.equal(weeks[0].summary.refresh,24);assert.equal(weeks[0].summary.readyRefresh,0);
 assert.equal(executionMap(weeks).get(t.id).reason,"superseded");
 assert(!allowedToday(t,weeks,mon));
 assert.deepEqual(graph,before);
 const input=[{kind:"task",record:t},{kind:"plan",record:plan}];
 const snap=workflowSnapshot(input,{allHistory:true,agendas:[saved]},"database",now);
 const work=workDirectory(snap,new Map(),start,now);
 assert.equal(work.rows.filter(r=>r.editorial).length,60);
 assert(!work.rows.some(r=>r.id===t.id));
 const library=buildLibrary([],{targets:[],asOf:null},snap);
 const terms=Array.from(library.terms.values()).filter(r=>activeTerm(r,start));
 assert.equal(terms.length,24);
 assert(!terms.some(t=>t.text.startsWith("question")));
 assert(!workflowSnapshot(input,{operational:true,agendas:[saved]},"database",mon).tasks.some(r=>r.id===t.id));
});

test("allows a fourth GPU topic while keeping research outside scheduled work",()=>{
 const hardware=[
  {...order,id:"ed-one",title:"GPU rental H100"},
  {...order,id:"ed-two",country:"ES",title:"NVLink en español"},
  {...order,id:"ed-three",country:"BR",title:"Memória B300"},
  {...order,id:"ed-four",date:"2026-12-22",title:"GPU allocation",keyword:"MI455X memory",queryLanguage:"en",pageUrl:"https://flatkey.ai/blog/mi455x-memory"}
 ];
 assert.equal(prepare([],{...req,orders:hardware}).orders.length,4);
 const claim={action:"claim",start,id:"ed-four",intake:intake(hardware[3]),version:1,requestId:"first",runId:"author",
  queryLanguage:"en",keyword:"MI455X memory",pageUrl:"https://flatkey.ai/blog/mi455x-memory",
  evidenceHash:"b".repeat(64),sourceHash:order.sourceHash,checkedAt:"2026-12-22T10:15:00+08:00",
  localIntentVerified:true,uniqueIntent:true,factsVerified:true,targetVerified:true};
 const tuesday=new Date("2026-12-22T10:16:00+08:00");
 const prior={start,version:1,orders:hardware};
 assert.equal(prepare([prior],claim,tuesday).orders[3].state,"drafting");
 const visible=workDirectory(workflowSnapshot([{kind:"plan",record:plan}],
   {allHistory:true,agendas:[prior]},"database",mon),new Map(),start,mon);
 const parked=visible.rows.find(r=>r.id==="ed-four");
 assert.notEqual(parked.status,"GPU · 暂缓");
 assert.equal(parked.taskChannel,null);
 assert.equal(parked.plannedTarget,false);
 assert.equal(parked.executionWeek,undefined);
 const saved=prepare([],{...req,orders:[...hardware.slice(0,3),{...hardware[3],title:"Serving"}]});
 assert.equal(prepare([saved],claim,tuesday).orders[3].state,"drafting");
 assert.throws(()=>prepare([saved],{...claim,keyword:"API routing",pageUrl:"https://flatkey.ai/blog/routing"},tuesday));
 // Omission of a research order in a partial replacement must fail closed.
 assert.throws(()=>prepare([prior],{...req,version:1,orders:hardware.slice(0,3)}));
 assert.deepEqual(prior.orders,hardware);
});
test("scheduled original must match its stored country, verbatim query, URL and actual date",()=>{
 const bound={...order,taskId:t.id,state:"assigned",pageUrl:t.pageUrl,keyword:t.keyword,queryLanguage:"en"};
 bound.intake=intake(bound,"2026-12-20");
 const saved=prepare([],{...req,orders:[bound]});
 assert(allowedToday(t,buildWeeks({...graph,agendas:[saved],now}),mon));
 assert.throws(()=>prepare([],{...req,orders:[{...bound,keyword:"rewritten"}]}));
 for(const patch of [{date:"2026-12-20"},{date:"2026-12-18"},{country:"JP"},{lane:"extra"},{state:"held"},{lane:"refresh",index:3},{index:3},{comparison:undefined},{title:"private@example.net"}])
   assert.throws(()=>prepare([],{...req,orders:[{...order,...patch}]}));
 assert.throws(()=>prepare([],{...req,orders:[order,order]}));
 assert.throws(()=>prepare([],{...req,orders,planVersion:54}),{code:"agenda_conflict"});
});
test("Japanese claims require a Japanese query and a real slot in the current template",()=>{
 const start="2027-01-01",date="2027-01-04",clock=new Date(date+"T10:16:00+08:00");
 const jp={...order,date,country:"JP",queryLanguage:"ja",keyword:"API 料金",pageUrl:"https://flatkey.ai/ja/blog/api-price"};
 const current={...graph,plans:[{...plan,weekStart:date,taskIds:[],targets:{cadence:"growth",executionRange:{start,end:"2027-01-07"}}}],tasks:[]};
 const save=row=>prepareAgenda({...req,start,orders:[row]},[],current,clock);
 const claim={action:"claim",start,id:jp.id,intake:intake(jp),version:1,requestId:"jp-first",runId:"jp-author",queryLanguage:"ja",keyword:jp.keyword,pageUrl:jp.pageUrl,
   evidenceHash:"b".repeat(64),sourceHash:jp.sourceHash,checkedAt:clock.toISOString(),localIntentVerified:true,uniqueIntent:true,factsVerified:true,targetVerified:true};
 const saved=save(jp);
 assert.equal(prepareAgenda(claim,[saved],current,clock).orders[0].state,"drafting");
 assert.throws(()=>save({...jp,queryLanguage:"ja-JP"}),{code:"invalid_editorial_assignment"});
 assert.throws(()=>prepareAgenda({...claim,queryLanguage:"ja-JP"},[saved],current,clock),{code:"invalid_editorial_assignment"});
 assert.throws(()=>prepareAgenda(claim,[{...saved,orders:[{...jp,index:2}]}],current,clock),{code:"invalid_editorial_assignment"});
});
test("claim fencing, evidence, independent review and permanent publication hold",()=>{
 const original={...order,queryLanguage:"en",keyword:"raw API query",pageUrl:"https://flatkey.ai/blog/new"};
 const saved=prepare([],{...req,orders:[original]});
 const claim={action:"claim",start,id:order.id,intake:intake(original),version:1,requestId:"first",runId:"author",queryLanguage:"en",keyword:"raw API query",pageUrl:"https://flatkey.ai/blog/new",
 evidenceHash:"b".repeat(64),sourceHash:order.sourceHash,checkedAt:mon.toISOString(),localIntentVerified:true,uniqueIntent:true,factsVerified:true,targetVerified:true};
 const advance=(op,prev)=>prepare([prev],op,mon);
 assert.throws(()=>prepare([saved],claim,now));
 for(const patch of [{queryLanguage:"pt"},{pageUrl:"https://flatkey.ai/es/blog/test"},{sourceHash:"d".repeat(64)},{uniqueIntent:false}])
  assert.throws(()=>advance({...claim,...patch},saved));
 const active=advance(claim,saved);
 assert.throws(()=>advance(claim,active),{code:"agenda_conflict"});
 assert.throws(()=>advance({...req,version:2,orders},active));
 const review={action:"review",start,id:order.id,version:2,requestId:"draft",runId:claim.runId,draftHash:"d".repeat(64),evidenceHash:claim.evidenceHash};
 const ready=advance(review,active);
 const hold={...review,version:3,requestId:"hold",action:"hold",reviewHash:"e".repeat(64),reviewRun:"reviewer",score:94,checksPassed:true,independentAI:true};
 for(const patch of [{score:89},{reviewRun:claim.runId},{draftHash:"f".repeat(64)},{checksPassed:false},{action:"publish"}])
   assert.throws(()=>advance({...hold,...patch},ready));
 const done=advance(hold,ready);
 assert.equal(done.orders[0].state,"held");
 assert.equal(buildWeeks({...graph,agendas:[done],now:mon})[0].releaseAllowed,false);
});
const event={label:"已回复",at:"2026-12-18T02:10:00Z",note:"private raw mailbox note"};
const item={id:"ref-1",name:"example",stage:"replied",channel:"editorial",market:"US",sourceUrl:"https://example.org/a",
 keyword:"api price",targetUrl:"https://flatkey.ai/blog/price",category:"gateway",expenses:[],history:[event]};
const op={action:"replyEvidence",id:item.id,keyword:item.keyword,market:item.market,sourceUrl:item.sourceUrl,targetUrl:item.targetUrl,loggedAt:event.at,
 receipt:{kind:"human",proof:"c".repeat(64),receivedAt:"2026-12-17T12:00:00Z",excerpt:"It costs $32.",quote:"$32",currencyUnspecified:true}};
test("only allowlisted redacted snippets attach to current events, no duplicate send or contact change",()=>{
 const book={items:[item]};
 const result=changeBacklinkBook(book,op,now);
 assert.equal(changeBacklinkBook(result,op,now),result);
 assert.equal(result.items[0].stage,item.stage);
 assert.equal(visibleReply(result.items[0]).excerpt,"It costs $32.");
 const dir=backlinkDirectory(result.items,"all",now);
 assert.equal(dir.rows[0].replyDate,"2026-12-17");
 assert(!JSON.stringify(dir).match(/private raw|cccccccc/));
 for(const receipt of [{kind:"auto"},{excerpt:"contact me at me@example.org"},{excerpt:"https://mail.google.com/secret"},{quote:"$123"}])
   assert.throws(()=>changeBacklinkBook(book,{...op,receipt:{...op.receipt,...receipt}},now));
 for(const patch of [{id:"other"},{market:"BR"},{keyword:"different"},{targetUrl:"https://flatkey.ai/models/example"}])
   assert.throws(()=>changeBacklinkBook(book,{...op,...patch},now));
 assert(!currentReply({...item,history:[{label:"待准备"},event]}));
 assert(collectionInput.safeParse({version:2,change:op}).success);
 assert(!collectionInput.safeParse({version:2,change:{...op,send:true}}).success);
});
test("two per Friday week across countries and channels, history cannot be erased by closing",()=>{
 const empty={items:[]};
 const added={items:["US","BR","ES"].map((market,i)=>({...item,market,stage:"pending",id:"ref"+i}))};
 assert(!guardOpportunities(empty,added,mon));
 const two=guardOpportunities(empty,{items:added.items.slice(0,2)},mon);
 const closed={items:two.items.map(i=>({...i,stage:"closed"}))};
 const third={items:[...closed.items,added.items[2]]};
 assert(!guardOpportunities(closed,third,mon));
 assert(guardOpportunities(closed,third,new Date("2026-12-25T10:35:00+08:00")));
 assert(guardOpportunities(closed,{items:[...closed.items,item]},mon));
});

test("only fresh unclaimed research carries over with its original key and counts once",()=>{
 const saved=prepare([],{...req,orders});
 const next={...plan,id:"next-plan",weekStart:"2026-12-28",taskIds:[],targets:{...plan.targets,executionRange:{start:"2026-12-25",end:"2026-12-31"}}};
 const full={...graph,plans:[plan,next]},clock=new Date("2026-12-24T14:20:00+08:00");
 const carry={from:start,version:1,id:order.id,date:"2026-12-25",index:0,sourceHash:order.sourceHash,carryHash:"7".repeat(64),checkedAt:clock.toISOString(),intentStillCurrent:true};
 const op={...req,start:carry.date,orders:[],planId:next.id,carry:[carry]};
 const rolled=prepareAgenda(op,[saved],full,clock);
 assert.equal(rolled.orders[0].originalDate,order.date);
 assert.equal(saved.orders[0].date,order.date);
 for(const patch of [{date:date},{index:3},{intentStillCurrent:false},{version:2},{checkedAt:mon.toISOString()}])
  assert.throws(()=>prepareAgenda({...op,carry:[{...carry,...patch}]},[saved],full,clock));
 assert.throws(()=>prepareAgenda(op,[{...saved,orders:[{...order,state:"drafting"}]}],full,clock));
 assert.throws(()=>prepareAgenda({...op,orders:[{...order,date:carry.date,id:"ed-wrong",title:"Another article"}]},[saved],full,clock));
 const snap=workflowSnapshot([{kind:"task",record:t},...full.plans.map(record=>({kind:"plan",record}))],{allHistory:true,agendas:[saved,rolled]},"database",clock);
 const list=workDirectory(snap,new Map(),"all",clock).rows.filter(r=>r.id===order.id);
 assert.equal(list.length,1);assert(list[0].carried);assert.equal(list[0].original,order.date);
});
test("no new outreach slots on weekends or duplicate admissions across weeks",()=>{
 const blank={items:[]},after={items:[{...item,stage:"pending"}]};
 assert(!guardOpportunities(blank,after,new Date("2026-12-26T12:00:00+08:00")));
 const saved=guardOpportunities(blank,after,mon);
 const approved=guardOpportunities(saved,{items:saved.items.map(i=>({...i,stage:"approved"}))},new Date("2026-12-25T12:00:00+08:00"));
 assert.deepEqual(approved.items[0].opportunityWeeks,[start]);
});

test("the complete review evidence may extend the claim but cannot be exchanged after review",()=>{
 const draft={...order,state:"drafting",runId:"writer",evidenceHash:"2".repeat(64)};
 const prev={start,version:2,orders:[draft]};
 const rev={action:"review",id:order.id,version:2,start,runId:"writer",draftHash:"3".repeat(64),
  requestId:"review-x",evidenceHash:draft.evidenceHash,reviewEvidenceHash:"4".repeat(64)};
 const result=prepare([prev],rev,mon);
 assert.equal(result.orders[0].evidenceHash,draft.evidenceHash);
 assert.equal(result.orders[0].reviewEvidenceHash,rev.reviewEvidenceHash);
 const hold={action:"hold",start,version:3,id:order.id,runId:"writer",draftHash:rev.draftHash,evidenceHash:rev.reviewEvidenceHash,
   reviewHash:"5".repeat(64),reviewRun:"someone-else",requestId:"keep-x",score:96,checksPassed:true,independentAI:true};
 assert.throws(()=>prepare([result],{...hold,evidenceHash:draft.evidenceHash},mon));
 assert.throws(()=>prepare([result],{...hold,reviewHash:hold.evidenceHash},mon));
 assert.equal(prepare([result],hold,mon).orders[0].state,"held");
 const blocked={...prev,orders:[{...draft,state:"blocked",reason:"duplicate"}]};
 assert.throws(()=>prepare([blocked],{action:"reconcile",start,id:order.id,version:2,runId:"writer",
   requestId:"no-retry",noActiveAttempt:true,billingReconciled:true,reconciliationHash:"8".repeat(64)},mon));
});
test("a weekly adjustment cannot silently drop a pinned original or an accepted carry",()=>{
 const bound={...order,taskId:t.id,state:"assigned",pageUrl:t.pageUrl,keyword:t.keyword,queryLanguage:"en"};
 bound.intake=intake(bound,"2026-12-20");
 const saved=prepare([],{...req,orders:[bound]});
 assert.throws(()=>prepare([saved],{...req,version:1,orders:[]}));
 const carried={...saved,orders:[{...order,carriedFrom:"2026-12-11",originalDate:"2026-12-14",carryHash:"4".repeat(64)}]};
 assert.deepEqual(prepare([carried],{...req,version:1,orders:[]}).orders,carried.orders);
});

test("unbound research cannot claim a slot using a guessed keyword, missing proof or a duplicate",()=>{
 const row={...order,queryLanguage:"en",keyword:"local API intent",pageUrl:"https://flatkey.ai/blog/api-intent"};
 const claim={action:"claim",start,id:row.id,version:1,requestId:"candidate",runId:"writer",queryLanguage:"en",
   keyword:row.keyword,pageUrl:row.pageUrl,sourceHash:row.sourceHash,evidenceHash:"c".repeat(64),
   checkedAt:mon.toISOString(),intake:intake(row),localIntentVerified:true,uniqueIntent:true,factsVerified:true,targetVerified:true};
 const run=(original,op=claim,g=graph)=>prepareAgenda(op,[{version:1,start,orders:[original]}],g,mon);
 assert.equal(run(row).orders[0].state,"drafting");
 for(const patch of [{keyword:undefined},{queryLanguage:undefined},{pageUrl:undefined},{keyword:row.title}])
   assert.throws(()=>run({...row,...patch}));
 for(const patch of [{country:"ES"},{raw:"other"},{target:t.pageUrl},{language:"es"},{intent:" "},{observed:"2025-01-01"},
   {observed:"2026-12-22"},{source:""},{pending:1},{cmsMatches:1},{redirected:true},{duplicateCheckHash:claim.intake.sourceReceipt}])
   assert.throws(()=>run(row,{...claim,intake:{...claim.intake,...patch}}));
 assert.throws(()=>run(row,{...claim,intake:undefined}));
 assert.throws(()=>run(row,claim,{...graph,tasks:[{...t,pageUrl:row.pageUrl}]}));
 assert.throws(()=>run(row,claim,{...graph,publications:[{...t,status:"published",keyword:row.keyword}]}));
 const update={...row,index:3,lane:"refresh"};
 const op={...claim,intake:intake(update)};
 assert.equal(run(update,op).orders[0].state,"drafting");
 for (const patch of [{originalCmsId:undefined},{currentVersion:undefined},{inSitemap:false},{cmsMatches:0}])
   assert.throws(()=>run(update,{...op,intake:{...op.intake,...patch}}));
 assert.throws(()=>run(update,op,{...graph,publications:[{...t,status:"verified",pageUrl:row.pageUrl,
    automaticWrite:{sourceId:"different",contentVersion:op.intake.currentVersion}}]}));
});


test("a partial replacement cannot drop or displace original research orders",()=>{
 const orders=[{...order,id:"ed-pricing",title:"Price audit",type:"pricing",comparison:undefined,lane:"extra",index:1,model:"gpt-test"},order];
 const prior={start,version:1,orders};
 const attempt=rows=>prepareAgenda({...req,version:1,orders:rows},[prior],graph,mon);
 assert.throws(()=>attempt([orders[0]]));
 assert.throws(()=>attempt([]));
 assert.throws(()=>attempt([{...orders[0],date:"2026-12-22"},order]));
 assert.throws(()=>attempt([{...orders[0],sourceHash:"b".repeat(64)},order]));
 assert.deepEqual(attempt(orders).orders,orders);
});

test("a reviewed pricing carry needs a genuine vacancy and a fresh execution-day review",()=>{
 const monday="2026-12-28";
 const clock=new Date("2026-12-24T14:20:00+08:00");
 const origin={id:"ed-price",date,country:"ES",index:1,lane:"extra",type:"pricing",model:"gpt-test",
   state:"research",title:"Precio por tarea",sourceHash:order.sourceHash};
 const previous={start,version:1,orders:[origin]};
 const next={...plan,id:"next-plan",weekStart:monday,taskIds:[],targets:{...plan.targets,
   executionRange:{start:"2026-12-25",end:"2026-12-31"}}};
 const full={...graph,plans:[plan,next]};
 const other={...order,id:"ed-other",date:monday};
 const target={start:"2026-12-25",version:2,orders:[other]};
 const ref={start:target.start,version:target.version,planId:next.id,planVersion:next.version};
 const review={taskId:origin.id,sourceHash:origin.sourceHash,checkedAt:clock.toISOString(),verdict:"pass",
   independent:true,score:94,draftHash:"b".repeat(64),evidenceHash:"c".repeat(64),formatHash:"d".repeat(64),
   reviewHash:"e".repeat(64),localIntentVerified:true,uniqueIntent:true,factsVerified:true,targetVerified:true};
 const candidate={id:origin.id,from:start,version:1,date:monday,index:1,sourceHash:origin.sourceHash,
   checkedAt:clock.toISOString(),intentStillCurrent:true,pricingReview:review};
 const operation=transfer=>({...ref,action:"replace",orders:[],requestId:"carry-test",
   carry:[{...transfer,carryHash:workflowHash({transfer,...ref})}]});
 const op=operation(candidate);
 const run=(input=op,prior=previous,nextAgenda=target)=>prepareAgenda(input,[prior,nextAgenda],full,clock);
 const saved=run();
 assert.deepEqual(saved.orders[0],other);
 const moved=saved.orders[1];
 assert.equal(moved.id,origin.id);
 assert.equal(moved.originalDate,date);
 assert.equal(moved.date,monday);
 assert.equal(moved.state,"research");
 assert.equal(moved.story,undefined);
 assert.equal(moved.reviewHash,undefined);
 assert.equal(previous.orders[0].date,date);
 assert.equal(target.orders.length,1);
 assert.throws(()=>run(op,previous,saved),e=>e.code==="agenda_conflict");
 assert.throws(()=>run({...op,planVersion:ref.planVersion+1}),e=>e.code==="agenda_conflict");
 assert.throws(()=>run(op,{...previous,version:2}));
 assert.throws(()=>run({...op,carry:[...op.carry,...op.carry]}));
 assert.throws(()=>run({...op,carry:[{...op.carry[0],carryHash:"f".repeat(64)}]}));
 const occupied={...target,orders:[other,{...origin,date:monday,id:"ed-occupied"}]};
 assert.throws(()=>run(op,previous,occupied),e=>e.code==="no_eligible_position");
 for(const patch of [{pricingReview:undefined},{date:"2026-12-26"},{index:4},{version:0},
    {pricingReview:{...review,score:89}},{pricingReview:{...review,checkedAt:mon.toISOString()}},
    {pricingReview:{...review,taskId:"ed-another"}},{pricingReview:{...review,independent:false}}])
   assert.throws(()=>run(operation({...candidate,...patch})));
 for(const patch of [{runId:"writer"},{state:"drafting"},{carryHash:"e".repeat(64)},{type:"review"}])
   assert.throws(()=>run(op,{...previous,orders:[{...origin,...patch}]}));
 const dayClock=new Date(monday+"T10:25:00+08:00");
 const story={kind:"planned_model_series",origin:"vendor",sourceUrl:"https://openai.com/news",
   observedAt:monday+"T10:18:00+08:00",expiresAt:monday+"T23:59:59+08:00",
   marketHash:"1".repeat(64),researchHash:"2".repeat(64),localIntentVerified:true,
   uniqueIntent:true,factsVerified:true,targetVerified:true};
 const bind={...ref,version:saved.version,action:"bind",requestId:"fresh-bind",id:origin.id,
   sourceHash:origin.sourceHash,keyword:"coste por tarea",queryLanguage:"es",
   pageUrl:"https://flatkey.ai/es/blog/coste-por-tarea",story};
 const bindAt=input=>prepareAgenda(input,[previous,saved],full,dayClock);
 assert.throws(()=>bindAt(bind));
 assert.throws(()=>bindAt({...bind,pricingReview:review}));
 const fresh={...review,checkedAt:dayClock.toISOString(),evidenceHash:"3".repeat(64),reviewHash:"4".repeat(64)};
 const bound=bindAt({...bind,pricingReview:fresh});
 assert.equal(bound.orders[1].state,"research");
 assert.equal(bound.orders[1].originalDate,date);
 assert.equal(bound.orders[1].story.marketHash,story.marketHash);
 const claim={start:target.start,version:bound.version,action:"claim",requestId:"claim-review",
   id:origin.id,sourceHash:origin.sourceHash,keyword:bind.keyword,queryLanguage:bind.queryLanguage,
   pageUrl:bind.pageUrl,runId:"fresh-run",checkedAt:dayClock.toISOString(),evidenceHash:fresh.evidenceHash,
   intake:intake(bound.orders[1]),localIntentVerified:true,uniqueIntent:true,factsVerified:true,targetVerified:true};
 assert.throws(()=>prepareAgenda({...claim,intake:intake(bound.orders[1],date)},[previous,bound],full,dayClock));
 const claimed=prepareAgenda(claim,[previous,bound],full,dayClock);
 assert.equal(claimed.orders[1].state,"drafting");
 assert.equal(claimed.orders[1].originalDate,date);
 assert.equal(previous.orders[0].state,"research");
});

function checkScheduledProjection(graph,agenda,order,clock,kind,channel){
 const {overviewProgress,weeklyProgressReport}=require("../src/lib/overview-progress.ts");
 const {directoryView}=require("../src/lib/directory-view.ts");
 const {start}=agenda,range={start,end:"2026-12-31"};
 const snapshot=workflowSnapshot([{kind:"plan",record:graph.plans[0]}],
   {allHistory:true,agendas:[agenda]},"database",clock);
 const work=workDirectory(snapshot,new Map(),start,clock);
 assert.deepEqual(work.schedule.scheduledIds,[]);
 assert.deepEqual(work.schedule.preapprovedIds,[order.id]);
 const counts=work.schedule.breakdown;
 assert.deepEqual([counts.regularTarget,counts.plannedTarget,counts.refreshTarget,counts.preapproved,counts.executable,counts.today],
   [20,30,30,1,0,0]);
 const report=weeklyProgressReport(range,snapshot,null,clock);
 assert.deepEqual(report.rows,[]);
 assert.equal(report.claimAllowed,false);
 assert.equal(report.releaseAllowed,false);
 const progress=overviewProgress(range,snapshot,null,null,null,clock);
 assert.deepEqual(progress[channel],{total:0,done:0});
 assert.deepEqual(progress.schedule,counts);
 const view=query=>directoryView(work,new URLSearchParams("view=plan&"+query)).rows.map(row=>row.id);
 assert.deepEqual(view("writing="+kind+"&when=week"),[]);
 assert.deepEqual(view("stage=preapproved&channel="+channel),[order.id]);
 assert.deepEqual(view("stage=pending"),[order.id]);
 assert.deepEqual(view("stage=all"),[order.id]);
 assert.deepEqual(view("writing="+kind),[]);
 assert(!view("stage=research").includes(order.id));
 assert.equal(order.state,"research");
 for(const key of ["runId","taskId","intake","draftHash","evidenceHash"])assert.equal(order[key],undefined);
 const later=new Date(order.date+"T23:59:59+08:00");
 const expired=new Date(+later+1000);
 const ready=week=>week.summary[kind==="new"?"readyNew":"readyRefresh"];
 assert.equal(ready(buildWeeks({...graph,agendas:[agenda],now:later})[0]),1);
 assert.equal(ready(buildWeeks({...graph,agendas:[agenda],now:expired})[0]),0);
}

test("Japanese research on approved flexible dates keeps every original position and grants no writer assignment",()=>{
 const start="2026-12-25",clock=new Date("2026-12-29T15:00:00+08:00");
 const weeks={...plan,weekStart:"2026-12-28",taskIds:[],targets:{...plan.targets,executionRange:{start,end:"2026-12-31"}}};
 const graph={tasks:[],plans:[weeks],publications:[]};
 const archived=agendaSlots(start,[],true).map((s,i)=>({
   id:"ed-original-"+i,date:s.date,country:s.country,index:s.index,lane:s.lane,type:"tutorial",state:"research",
   sourceHash:workflowHash(s),title:"Research "+i,...(s.lane==="extra"?{model:"model"}:{})
 }));
 const current=editorialSlots(start);
 const matches=o=>current.some(s=>s.date===o.date&&s.country===o.country&&s.index===o.index&&s.lane===o.lane);
 const orders=archived.filter(matches),researchPool=archived.filter(o=>!matches(o));
 const original={start,version:1,orders,researchPool};
 const rows=["2026-12-30","2026-12-31"].map((date,i)=>{
   const slot=orders.find(o=>o.date===date&&o.country===["ES","BR"][i]&&o.index===1);
   return {id:slot.id,slotCountry:slot.country,sourceHash:slot.sourceHash,index:slot.index,
     proposal:{date,country:"JP",queryLanguage:"ja",keyword:["モデル一覧","料金比較"][i],
       keywordId:"keyword-"+i,topicId:"topic",pageUrl:"https://flatkey.ai/ja/blog/article-"+i,
       sourceReceipt:"a".repeat(64),queueHash:"b".repeat(64),checkedAt:clock.toISOString()}};
 });
 const input={action:"reserveJapanese",start,planId:weeks.id,planVersion:weeks.version,version:1,
   agendaHash:workflowHash(original),rows};
 const request=op=>({...op,requestId:"jp-"+workflowHash({...op,requestId:""})});
 const prepare=(patch={},data=graph,when=clock)=>prepareAgenda(request({...input,...patch}),[original],data,when);
 const saved=prepare();
 assert.equal(saved.version,2);
 assert.equal(saved.orders.length+saved.researchPool.length,75);
 assert.deepEqual(saved.researchPool,researchPool);
 assert.deepEqual(saved.orders.map(({japanResearch:_research,...order})=>order),orders);
 assert.deepEqual(saved.orders.filter(o=>o.japanResearch).map(o=>o.japanResearch),rows.map(row=>row.proposal));
 const week=buildWeeks({...graph,agendas:[saved],now:clock})[0];
 assert.equal(week.slots.length,80);
 assert.equal(week.summary.readyNew,0);
 assert.equal(week.summary.readyRefresh,0);
 assert.equal(week.summary.research,orders.length);
 for(const date of ["2026-12-30","2026-12-31"]){
   const day=week.slots.filter(s=>s.date===date);
   assert.deepEqual([day.length,day.filter(s=>s.lane==="regular").length,day.filter(s=>s.lane==="refresh").length],[16,4,6]);
 }
 assert.throws(()=>prepare({version:0}));
 assert.throws(()=>prepare({planVersion:weeks.version+1}));
 assert.throws(()=>prepare({agendaHash:"0".repeat(64)}));
 assert.throws(()=>prepare({rows:[rows[0],rows[0]]}));
 assert.throws(()=>prepare({rows:[{...rows[0],index:0}]}));
 assert.throws(()=>prepare({rows:[{...rows[0],sourceHash:"0".repeat(64)}]}));
 for(const change of [{queryLanguage:"en"},{keyword:"a title"},{pageUrl:"https://flatkey.ai/ja/blog/price-2027"},
   {checkedAt:"2026-12-28T12:00:00+08:00"},{date:"2026-12-29"},{country:"US"}]){
   assert.throws(()=>prepare({rows:[{...rows[0],proposal:{...rows[0].proposal,...change}}]}));
 }
 assert.throws(()=>prepare({}, {...graph,tasks:[{...t,keyword:rows[0].proposal.keyword,country:"JP"}]}));
 assert.throws(()=>prepare({}, graph,new Date("2026-12-30T15:00:00+08:00")));
 assert.throws(()=>prepareAgenda(request({...input,version:2,agendaHash:workflowHash(saved)}),[saved],graph,clock));
  const oldTool={id:"ed-withdrawn",lane:"tool",type:"tool",country:"US",date:start,index:5,
    state:"assigned",taskId:"seo-20261225-flatkey-us-gpu-training-cost-calculator",keyword:"gpu training cost calculator",
    pageUrl:"https://flatkey.ai/compute/gpu-training-cost-calculator",title:"Original",queryLanguage:"en",sourceHash:"a".repeat(64)};
  const cancelled={...t,id:oldTool.taskId,kind:"landing",pageType:"tool",pageUrl:oldTool.pageUrl,
    keyword:oldTool.keyword,title:"【用户已取消】"+oldTool.title,version:2,status:"blocked",dueAt:start+"T12:00:00+08:00"};
  const withTool={...original,orders:[...original.orders,oldTool]};
  const data={...graph,plans:[{...weeks,taskIds:[cancelled.id]}],tasks:[cancelled]};
  const reserve={...input,agendaHash:workflowHash(withTool)};
  const retained=prepareAgenda(request(reserve),[withTool],data,clock);
  assert.deepEqual(retained.orders.at(-1),oldTool);
  assert.equal(buildWeeks({...data,agendas:[retained],now:clock})[0].summary.tool,0);
  assert.throws(()=>prepareAgenda(request(reserve),[withTool],{...data,tasks:[{...cancelled,title:"Blocked"}]},clock));
  assert.throws(()=>prepareAgenda(request(reserve),[withTool],{...data,tasks:[{...cancelled,version:1}]},clock));
  const originalSlot=saved.orders.find(o=>o.japanResearch),proposal=originalSlot.japanResearch;
  const approval={originalCountry:originalSlot.country,originalSourceHash:originalSlot.sourceHash,
    originalTitle:originalSlot.title,originalType:originalSlot.type,originalModel:originalSlot.model,
    title:"モデル一覧の確認方法",type:"tutorial",checkedAt:clock.toISOString(),reviewer:"reviewer",
    marketHash:"c".repeat(64),evidenceHash:"d".repeat(64),reviewHash:"e".repeat(64),duplicateCheckHash:"f".repeat(64),
    verdict:"pass",independent:true,factsVerified:true,localIntentVerified:true,uniqueIntent:true,targetVerified:true,
    resultCount:10,bodyCount:5};
  const activate={action:"approveJapanese",start,version:2,planId:weeks.id,planVersion:weeks.version,
    agendaHash:workflowHash(saved),id:originalSlot.id,sourceHash:originalSlot.sourceHash,proposal,approval};
  const confirm=(changes={})=>{
    const op={...activate,...changes};
    return prepareAgenda({...op,requestId:"jp-review-"+workflowHash({...op,requestId:""})},[saved],graph,clock);
  };
  const troubleshooting=confirm({approval:{...approval,type:"troubleshooting"}});
  assert.equal(troubleshooting.orders.find(o=>o.id===originalSlot.id).type,"troubleshooting");
  assert.throws(()=>confirm({approval:{...approval,type:"pricing"}}));
  assert.throws(()=>confirm({approval:{...approval,type:"troubleshooting",bodyCount:4}}));
  const selected=confirm();
  const active=selected.orders.find(o=>o.id===originalSlot.id);
  assert.equal(active.country,"JP");
  assert.equal(active.sourceHash,originalSlot.sourceHash);
  const projected=buildWeeks({...graph,agendas:[selected],now:clock})[0];
  assert.equal(projected.slots.length,80);
  assert.equal(projected.summary.readyNew,1);
  assert.equal(projected.summary.research,orders.length-1);
  checkScheduledProjection(graph,selected,active,clock,"new","trending");
  assert.deepEqual(projected.slots.map(({order:_,...slot})=>slot),current);
  const native=country=>projected.slots.find(s=>s.country===country&&s.date===active.date&&s.index===active.index);
  assert.equal(native("JP").order.id,originalSlot.id);
  assert.equal(native("ES").order,undefined);
  assert.deepEqual(selected.researchPool,researchPool);
  assert.equal(projected.slots.filter(s=>s.date===active.date&&s.lane==="regular").length,4);
  assert.equal(projected.slots.filter(s=>s.date===active.date&&s.lane==="refresh").length,6);
  for(const patch of [{bodyCount:4},{resultCount:9},{verdict:"hold"},{independent:false},{originalCountry:"US"},
    {originalSourceHash:"0".repeat(64)},{originalModel:"other"},{reviewHash:approval.evidenceHash},
    {checkedAt:"2026-12-28T09:00:00+08:00"}])assert.throws(()=>confirm({approval:{...approval,...patch}}));
  assert.throws(()=>confirm({proposal:{...proposal,keyword:"適当な記事"}}));
  const now=new Date(active.date+"T10:18:00+08:00");
  const claim={action:"claim",version:3,start,requestId:"claim-original",id:active.id,
    runId:"writer",keyword:active.keyword,queryLanguage:"ja",pageUrl:active.pageUrl,
    sourceHash:active.sourceHash,evidenceHash:"3".repeat(64),checkedAt:now.toISOString(),intake:{
      ...intake(active),observed:clock.toISOString(),sourceReceipt:approval.marketHash,duplicateCheckHash:"4".repeat(64)},
    localIntentVerified:true,factsVerified:true,targetVerified:true,uniqueIntent:true};
  assert.throws(()=>prepareAgenda(claim,[selected],graph,clock));
  const claimed=prepareAgenda(claim,[selected],graph,now);
  assert.equal(claimed.orders.find(o=>o.id===active.id).state,"drafting");
  assert.throws(()=>prepareAgenda({...claim,intake:{...claim.intake,sourceReceipt:"5".repeat(64)}},[selected],graph,now));
  assert.throws(()=>prepareAgenda(claim,[claimed],graph,now));
  for(const observed of ["2026-11-25T00:00:00+08:00","2026-12-30T09:00:00+08:00"]){
    assert.throws(()=>prepareAgenda({...claim,intake:{...claim.intake,observed}},[selected],graph,now));
  }
  assert.throws(()=>prepareAgenda({...claim,checkedAt:clock.toISOString()},[selected],graph,now));
});

test("a reviewed future glossary is scheduled once and still needs a fresh original-day claim",()=>{
  const start="2026-12-25",date="2026-12-31",clock=new Date("2026-12-29T17:00:00+08:00");
  const day=new Date(date+"T10:16:00+08:00"),hash=c=>c.repeat(64);
  const week={...plan,weekStart:"2026-12-28",taskIds:[],targets:{...plan.targets,executionRange:{start,end:date}}};
  const graph={plans:[week],tasks:[],publications:[]};
  const original={id:"ed-glossary",country:"US",date,index:3,lane:"refresh",type:"glossary",state:"research",
    title:"KV cache offload guide",sourceHash:hash("a"),queryLanguage:"en",
    keyword:"what does kv cache offload mean for ai storage capacity reviews?",
    pageUrl:"https://flatkey.ai/blog/kv-cache-offload-guide"};
  const prior={start,version:1,orders:[original]};
  const project=agenda=>buildWeeks({...graph,agendas:[agenda],now:clock})[0];
  assert.equal(project(prior).summary.readyRefresh,0);
  assert.equal(project(prior).summary.research,1);
  const approval={checkedAt:clock.toISOString(),reviewer:"reviewer",reviewHash:hash("b"),evidenceHash:hash("c"),
    duplicateCheckHash:hash("d"),originalCmsId:"article-1",currentVersion:hash("e"),marketHash:hash("f"),
    sourceReceipt:original.sourceHash,nativeHash:hash("1"),verdict:"pass",independent:true,
    localIntentVerified:true,uniqueIntent:true,factsVerified:true,targetVerified:true};
  const input={action:"approveGlossary",start,version:1,planId:week.id,planVersion:week.version,
    agendaHash:workflowHash(prior),id:original.id,sourceHash:original.sourceHash,approval};
  const request=op=>({...op,requestId:"glossary-review-"+workflowHash({...op,requestId:""})});
  const approve=(changes={},before=prior,when=clock)=>prepareAgenda(request({...input,...changes}),[before],graph,when);
  const saved=approve();
  assert.equal(saved.version,2);
  assert.deepEqual(saved.orders,[{...original,glossaryApproval:approval}]);
  assert.equal(project(saved).summary.readyRefresh,1);
  assert.equal(project(saved).summary.research,0);
  checkScheduledProjection(graph,saved,saved.orders[0],clock,"refresh","refresh");
  assert.throws(()=>approve({agendaHash:hash("0")}));
  assert.throws(()=>approve({planVersion:week.version+1}));
  assert.throws(()=>approve({},prior,day));
  assert.throws(()=>approve({version:2,agendaHash:workflowHash(saved)},saved));
  for(const patch of [{sourceReceipt:hash("0")},{nativeHash:approval.marketHash},{reviewHash:approval.evidenceHash},
    {originalCmsId:""},{factsVerified:false},{independent:false},{checkedAt:"2026-12-28T09:00:00+08:00"}]){
    assert.throws(()=>approve({approval:{...approval,...patch}}));
  }
  const claim={action:"claim",version:2,start,requestId:"claim-original",id:original.id,runId:"writer",
    keyword:original.keyword,queryLanguage:original.queryLanguage,pageUrl:original.pageUrl,
    sourceHash:original.sourceHash,evidenceHash:hash("2"),checkedAt:day.toISOString(),
    intake:{...intake(original,"2026-12-18"),source:"GSC Web final",sourceReceipt:original.sourceHash,
      duplicateCheckHash:hash("3"),originalCmsId:approval.originalCmsId,currentVersion:approval.currentVersion},
    localIntentVerified:true,factsVerified:true,targetVerified:true,uniqueIntent:true};
  const submit=op=>prepareAgenda(op,[saved],graph,day);
  assert.throws(()=>prepareAgenda(claim,[saved],graph,clock));
  assert.throws(()=>submit({...claim,checkedAt:clock.toISOString()}));
  for(const patch of [{sourceReceipt:hash("0")},{originalCmsId:"another-article"},{currentVersion:hash("0")}]){
    assert.throws(()=>submit({...claim,intake:{...claim.intake,...patch}}));
  }
  const claimed=submit(claim);
  assert.equal(claimed.orders[0].state,"drafting");
  assert.equal(claimed.orders[0].runId,claim.runId);
  assert.equal(buildWeeks({...graph,agendas:[claimed],now:day})[0].summary.readyRefresh,1);
  assert.throws(()=>prepareAgenda({...claim,version:claimed.version},[claimed],graph,day));
});

test("manual review recovery preserves original pricing positions and never opens another writer",()=>{
  const slot=editorialSlots(start).find(s=>s.date===date&&s.country==="US"&&s.lane==="refresh");
  const hash=c=>c.repeat(64);
  const original={id:"ed-refresh",date,country:"US",lane:"refresh",index:slot.index,sourceHash:hash("0"),
    title:"Current costs",keyword:"api costs",queryLanguage:"en",pageUrl:"https://flatkey.ai/blog/current-costs",
    type:"pricing",state:"research"};
  const prior={start,version:1,orders:[original]},stamp=mon.toISOString();
  const item={id:original.id,sourceHash:original.sourceHash,runId:"author",reviewRun:"reviewer",checkedAt:stamp,
    approvalHash:hash("1"),terminalHash:hash("2"),writerReceiptHash:hash("3"),scopeHash:hash("4"),cmsReadbackHash:hash("5"),
    intake:{country:"US",raw:original.keyword,language:"en",target:original.pageUrl,source:"GSC Web final",
      observed:date,intent:"Compare costs",sourceReceipt:hash("6"),duplicateCheckHash:hash("7"),
      pending:0,redirected:false,cmsMatches:1,inSitemap:true,originalCmsId:"cms-id",currentVersion:hash("8")},
    review:{taskId:original.id,sourceHash:original.sourceHash,checkedAt:stamp,draftHash:hash("9"),evidenceHash:hash("a"),
      formatHash:hash("b"),reviewHash:hash("c"),verdict:"pass",score:93,independent:true,
      localIntentVerified:true,uniqueIntent:true,factsVerified:true,targetVerified:true}};
  const invoke=(rows=[item],before=prior,at=mon)=>{
    const op={action:"recoverReviewedRefresh",start,planId:plan.id,planVersion:plan.version,version:1,
      agendaHash:workflowHash(prior),rows,requestId:""};
    return prepareAgenda({...op,requestId:"manual-review-"+workflowHash(op)},[before],graph,at);
  };
  const saved=invoke();
  assert.equal(saved.orders.length,1);
  assert.equal(saved.orders[0].state,"held");
  assert.equal(saved.orders[0].manualRecovery.terminalHash,item.terminalHash);
  const projection=buildWeeks({...graph,agendas:[saved],now:mon})[0];
  assert.equal(projection.summary.readyRefresh,0);
  assert.equal(projection.releaseAllowed,false);
  const {directoryView}=require("../src/lib/directory-view.ts");
  const work=workDirectory({...graph,flatkeyWeeks:[projection],optimizations:[],historicalImports:[],
    issues:[],approvals:[]},new Map(),start,mon);
  const find=query=>directoryView(work,new URLSearchParams("view=plan&search=api+costs&"+query)).rows;
  assert.deepEqual(find("stage=check").map(row=>row.id),[original.id]);
  assert.equal(find("stage=check")[0].writing,undefined);
  for(const filter of ["stage=pending","stage=research","writing=refresh&when=week"])assert.deepEqual(find(filter),[]);
  for(const patch of [{reviewRun:item.runId},{approvalHash:item.terminalHash},{sourceHash:hash("d")},
    {review:{...item.review,score:89}},{intake:{...item.intake,pending:1}},{checkedAt:"2026-12-21T08:00:00+08:00"}])
    assert.throws(()=>invoke([{...item,...patch}]));
  assert.throws(()=>invoke([item,item]));
  assert.throws(()=>invoke([item],saved));
  assert.throws(()=>invoke([item],prior,new Date("2026-12-22T10:15:00+08:00")));
});

function resetWeek(before,graph,now,patch={}){
  const plan=graph.plans[0];
  const op={action:"replan",version:before.version,start:before.start,requestId:"",
    planId:plan.id,planVersion:plan.version,agendaHash:workflowHash(before),reviewHash:workflowHash("manual weekly review"),
    withdraw:before.orders.filter(o=>!o.flexApproval).map(({id,sourceHash})=>({id,sourceHash})),...patch};
  return prepareAgenda({...op,requestId:"replan-"+workflowHash(op)},[before],graph,now);
}
test("current-week reset is exact, reversible and cannot withdraw a claimed or reviewed original",()=>{
  const second={...order,id:"ed-second",country:"BR",title:"Original in Brazil",sourceHash:workflowHash("second")};
  const before={start,version:1,orders:[order,second]};
  const result=resetWeek(before,graph,mon);
  assert.deepEqual(result,{start,version:2,orders:[],researchPool:before.orders});
  const view=buildWeeks({...graph,agendas:[result],now:mon})[0];
  assert.equal(view.summary.research,0);
  assert.equal(view.slots.filter(s=>s.order).length,0);
  assert.equal(view.slots.length,editorialSlots(start).length);
  const replacement={...order,id:"ed-qualified",title:"Verified gateway comparison",sourceHash:workflowHash("qualified"),
    taskId:t.id,state:"assigned",pageUrl:t.pageUrl,keyword:t.keyword,queryLanguage:"en"};
  replacement.intake=intake(replacement,"2026-12-20");
  const refill=row=>prepare([result],{...req,version:2,orders:[row]},mon);
  const filled=refill(replacement);
  assert.deepEqual(filled.researchPool,before.orders);
  assert.equal(buildWeeks({...graph,agendas:[filled],now:mon})[0].summary.readyNew,1);
  assert.throws(()=>refill({...replacement,id:order.id}));
  assert.throws(()=>refill({...replacement,intake:undefined}));
  for(const patch of [{planVersion:52},{agendaHash:workflowHash("stale")},{withdraw:[]},
    {withdraw:[order,order].map(({id,sourceHash})=>({id,sourceHash}))},
    {withdraw:[{id:order.id,sourceHash:order.sourceHash}]}])
    assert.throws(()=>resetWeek(before,graph,mon,patch));
  for(const patch of [{state:"drafting"},{state:"held"},{runId:"run"},{taskId:t.id},{draftHash:workflowHash("draft")},
    {japanApproval:{}},{glossaryApproval:{}},{intake:{}},{topicBinding:{}},{priorRefresh:{}},{unrecognized:true}])
    assert.throws(()=>resetWeek({...before,orders:[order,{...second,...patch}]},graph,mon));
  assert.throws(()=>resetWeek(before,graph,new Date("2026-12-25T11:00:00+08:00")));
  assert.throws(()=>prepare([result],{...req,version:2,orders:[order]},mon));
});

test("catch-up restores only a pooled original and claims the same reviewed slot on today's Beijing workday",()=>{
  const start="2026-12-25", catchUpDay="2026-12-30";
  const clock=new Date(catchUpDay+"T10:15:00+08:00");
  const original={...order,date:"2026-12-29"};
  const currentPlan={...plan,weekStart:"2026-12-28",taskIds:[],
    targets:{cadence:"growth",executionRange:{start,end:"2026-12-31"}}};
  const current={plans:[currentPlan],tasks:[],publications:[]};
  const pool={start,version:7,orders:[],researchPool:[original]};
  const identity={id:original.id,sourceHash:original.sourceHash,keyword:"verbatim query",
    pageUrl:"https://flatkey.ai/blog/query",queryLanguage:"en"};
  const evidence=intake({...original,...identity},catchUpDay);
  const bind={action:"bind",start,version:pool.version,requestId:"bind-overdue",catchUpDay,
    planId:currentPlan.id,planVersion:currentPlan.version,...identity,
    topicBinding:{keywordId:"kw",topicId:"topic"},intake:evidence};
  const restore=(patch={},agenda=pool,at=clock,g=current)=>prepareAgenda({...bind,...patch},[agenda],g,at);
  const bound=restore();
  assert.deepEqual(bound.researchPool,[]);
  assert.deepEqual(pool.researchPool,[original]);
  assert.deepEqual(bound.orders,[{...original,...identity,intake:evidence,
    topicBinding:{...bind.topicBinding,planId:currentPlan.id,planVersion:currentPlan.version,version:8}}]);
  const claim={action:"claim",start,version:bound.version,requestId:"claim-overdue",catchUpDay,
    ...identity,intake:evidence,runId:"original-writer",evidenceHash:workflowHash("claim"),
    checkedAt:clock.toISOString(),localIntentVerified:true,uniqueIntent:true,factsVerified:true,targetVerified:true};
  const advance=(patch={},agenda=bound,at=clock,g=current)=>prepareAgenda({...claim,...patch},[agenda],g,at);
  const claimed=advance();
  assert.equal(claimed.orders[0].state,"drafting");
  assert.equal(claimed.orders[0].date,original.date);
  assert.equal(claimed.orders[0].index,original.index);
  assert.equal(claimed.orders[0].type,original.type);
  assert.equal(claimed.orders[0].country,original.country);
  assert.equal(claimed.orders[0].updatedAt,clock.toISOString());
  assert.equal(buildWeeks({...current,agendas:[claimed],now:clock})[0].slots.length,editorialSlots(start).length);
  for(const patch of [{catchUpDay:undefined},{catchUpDay:"2026-12-29"},{catchUpDay:"2026-12-31"},
    {intake:undefined},{sourceHash:workflowHash("different source")},{queryLanguage:"es"}]){
    assert.throws(()=>restore(patch));
    assert.throws(()=>advance(patch));
  }
  const before=new Date(+clock-1);
  assert.throws(()=>restore({},pool,before));
  assert.throws(()=>advance({},bound,before));
  assert.throws(()=>advance({checkedAt:before.toISOString()}));
  assert.throws(()=>advance({intake:{...evidence,intent:"Different search intent"}}));
  assert.throws(()=>advance({version:claimed.version},claimed));
  assert.throws(()=>restore({version:bound.version},bound));
  assert.throws(()=>restore({}, {...pool,orders:[original],researchPool:[]}));
  assert.throws(()=>restore({}, {...pool,orders:[{...original,id:"ed-intervening",title:"Other original"}]}));
  assert.throws(()=>restore({}, {...pool,researchPool:[{...original,date:catchUpDay}]}));
  assert.throws(()=>restore({}, {...pool,researchPool:[{...original,runId:"already-started"}]}));
  assert.throws(()=>restore({}, {...pool,researchPool:[{...original,date:"2026-12-24"}]}));
  for(const task of [{...t,id:original.id},{...t,pageUrl:identity.pageUrl},{...t,keyword:identity.keyword}]){
    const changed={...current,tasks:[task]};
    assert.throws(()=>restore({},pool,clock,changed));
    assert.throws(()=>advance({},bound,clock,changed));
  }
  assert.throws(()=>advance({},bound,clock,{...current,plans:[{...currentPlan,version:54}]}));
  assert.throws(()=>prepareAgenda({action:"review",start,catchUpDay,version:claimed.version,
    requestId:"review",id:original.id,runId:claim.runId,evidenceHash:claim.evidenceHash,
    draftHash:workflowHash("draft")},[claimed],current,clock));
  const extra={...original,index:1,lane:"extra"};
  const extraPool={...pool,researchPool:[extra]};
  const story={kind:"planned_hotspot",origin:"vendor",originCountry:"US",
    sourceUrl:"https://openai.com/index/example",observedAt:"2026-12-30T10:00:00+08:00",
    expiresAt:"2026-12-31T18:00:00+08:00",marketHash:evidence.sourceReceipt,
    researchHash:workflowHash("research"),localIntentVerified:true,uniqueIntent:true,
    factsVerified:true,targetVerified:true};
  const extraBound=restore({story,topicBinding:undefined},extraPool);
  assert.equal(advance({},extraBound).orders[0].state,"drafting");
  assert.throws(()=>advance({intake:{...evidence,duplicateCheckHash:workflowHash("changed")}},extraBound));
  assert.throws(()=>restore({story:{...story,expiresAt:clock.toISOString()},topicBinding:undefined},extraPool));
  const weekend=new Date("2026-12-26T10:15:00+08:00");
  assert.throws(()=>restore({catchUpDay:"2026-12-26"},
    {...pool,researchPool:[{...original,date:start}]},weekend));
});

test("future flex review preserves each original position and requires a fresh original-day claim",()=>{
  const start="2026-12-25",date="2026-12-30",clock=new Date("2026-12-29T18:00:00+08:00");
  const next=new Date(date+"T10:16:00+08:00");
  const week={...plan,weekStart:"2026-12-28",version:43,taskIds:[],
    targets:{...plan.targets,executionRange:{start,end:"2026-12-31"}}};
  const graph={tasks:[],plans:[week],publications:[]};
  const orders=editorialSlots(start).map((s,i)=>({
    id:"ed-original-"+i,date:s.date,country:s.country,index:s.index,lane:s.lane,
    type:s.index===2?"alternative":"glossary",state:"research",
    sourceHash:workflowHash(s),title:"Research "+i,...(s.lane==="extra"?{model:"previous-model"}:{})
  }));
  for(const [country,index,keyword,queryLanguage,type] of [
    ["ES",1,"instalar claude code en windows","es","tutorial"],
    ["BR",1,"porta ollama","pt","troubleshooting"]]){
    const original=orders.find(o=>o.date===date&&o.country===country&&o.index===index);
    const prior={start,version:6,orders},pageUrl="https://flatkey.ai/"+queryLanguage+"/blog/example";
    const approval={originalCountry:country,originalTitle:original.title,originalModel:original.model,
      originalSourceHash:original.sourceHash,originalType:original.type,keyword,queryLanguage,date,index,pageUrl,type,
      keywordId:"owned-keyword",topicId:"local-topic",title:"Local tutorial",checkedAt:clock.toISOString(),
      observedAt:"2026-12-29T09:35:00.000Z",reviewer:"reviewer",resultCount:10,bodyCount:5,
      verdict:"pass",independent:true,factsVerified:true,localIntentVerified:true,uniqueIntent:true,targetVerified:true,
      marketHash:workflowHash("market"),reviewHash:workflowHash("review"),evidenceHash:workflowHash("author"),
      duplicateCheckHash:workflowHash("duplicates"),proposalHash:workflowHash("proposal"),catalogHash:workflowHash("catalog"),
      independentHash:workflowHash("independent"),lookupHash:workflowHash("lookup"),
      orderEvidenceHash:workflowHash("orders"),intent:"Compare API options"};
    const operation={action:"approveFlex",id:original.id,sourceHash:original.sourceHash,start,version:6,
      planId:week.id,planVersion:43,agendaHash:workflowHash(prior),approval};
    const prepare=(patch={},before=prior,g=graph,when=clock)=>{
      const op={...operation,agendaHash:workflowHash(before),...patch};
      return prepareAgenda({...op,requestId:"flex-review-"+workflowHash({...op,requestId:""})},[before],g,when);
    };
    const saved=prepare(),active=saved.orders.find(o=>o.id===original.id);
    assert.equal(saved.version,7);
    assert.deepEqual(saved.orders.filter(o=>o.id!==active.id),orders.filter(o=>o.id!==active.id));
    const expected={...original,keyword,queryLanguage,pageUrl,type,title:approval.title,flexApproval:approval};
    delete expected.model;
    assert.deepEqual(active,expected);
    checkScheduledProjection(graph,saved,active,clock,"new","trending");
    const projected=buildWeeks({...graph,agendas:[saved],now:clock})[0];
    assert.equal(projected.slots.length,80);
    assert.equal(projected.summary.research,79);
    const rebuilt=resetWeek(saved,graph,clock);
    assert.deepEqual(rebuilt.orders,[active]);
    assert.equal(rebuilt.researchPool.length,79);
    assert.equal(buildWeeks({...graph,agendas:[rebuilt],now:clock})[0].summary.readyNew,1);
    const vacant=resetWeek(prior,graph,clock);
    const readmitted=prepare({version:vacant.version},vacant);
    assert.deepEqual(readmitted.orders,rebuilt.orders);
    assert.deepEqual(readmitted.researchPool,rebuilt.researchPool);
    assert.equal(projected.slots.filter(s=>s.lane==="extra"&&s.date===date).length,6);
    for(const change of [{bodyCount:4},{independent:false},{queryLanguage:"en"},{originalModel:"other"},
        {reviewHash:approval.evidenceHash},{date:"2026-12-31"},{index:3},{originalCountry:"US"},
        {pageUrl:pageUrl+"-2026"},{originalSourceHash:workflowHash("wrong")},{observedAt:"2026-11-01T09:35:00Z"},
        {checkedAt:"2026-12-29T11:01:00Z"},{type:"pricing"}]){
      assert.throws(()=>prepare({approval:{...approval,...change}}));
    }
    for(const change of [{japanResearch:{}},{carriedFrom:start},{intake:{}},{taskId:"owner"},
      {keyword:"retained"},{runId:"active"},{draftHash:workflowHash("draft")},{lane:"regular"}]){
      const changed=structuredClone(prior);
      Object.assign(changed.orders.find(o=>o.id===original.id),change);
      assert.throws(()=>prepare({},changed));
    }
    assert.throws(()=>prepare({planVersion:42}));
    assert.throws(()=>prepare({agendaHash:workflowHash("old")}));
    assert.throws(()=>prepare({},saved));
    assert.throws(()=>prepare({version:7},saved));
    assert.throws(()=>prepare({},prior,graph,next));
    assert.throws(()=>prepare({},prior,{...graph,publications:[{siteDomain:"flatkey.ai",status:"published",pageUrl}]}));
    assert.throws(()=>prepare({},prior,{...graph,tasks:[{...t,pageUrl,country}]}));
    const claim={action:"claim",version:7,start,requestId:"claim-original",id:active.id,runId:"writer",
      keyword,queryLanguage,pageUrl,sourceHash:active.sourceHash,evidenceHash:workflowHash("fresh"),
      checkedAt:next.toISOString(),intake:{...intake(active,approval.observedAt),sourceReceipt:approval.marketHash},
      localIntentVerified:true,factsVerified:true,targetVerified:true,uniqueIntent:true};
    assert.throws(()=>prepareAgenda(claim,[saved],graph,clock));
    for(const patch of [{runId:approval.reviewer},{evidenceHash:approval.evidenceHash},
        {intake:{...claim.intake,observed:clock.toISOString()}},{intake:{...claim.intake,sourceReceipt:workflowHash("wrong")}}]){
      assert.throws(()=>prepareAgenda({...claim,...patch},[saved],graph,next));
    }
    const later=new Date(date+"T14:16:00+08:00");
    const reviewed={...approval,checkedAt:next.toISOString(),earlierStopHash:workflowHash("stop")};
    assert.throws(()=>prepare({approval:reviewed},prior,graph,later));
    assert.throws(()=>prepare({approval:{...reviewed,earlierStopHash:undefined}},prior,graph,next));
    const morning=prepare({approval:reviewed},prior,graph,next);
    assert.throws(()=>prepareAgenda(claim,[morning],graph,next));
    const afternoon=prepareAgenda({...claim,checkedAt:later.toISOString()},[morning],graph,later);
    assert.equal(afternoon.orders.find(o=>o.id===active.id).state,"drafting");
    const claimed=prepareAgenda(claim,[saved],graph,next);
    assert.equal(claimed.orders.find(o=>o.id===active.id).state,"drafting");
    assert.throws(()=>prepareAgenda(claim,[claimed],graph,next));
  }
});
