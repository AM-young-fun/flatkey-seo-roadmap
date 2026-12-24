"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
require("./register-ui-modules.cjs");
const {allowedToday,EDITORIAL}=require("../scripts/lib/flatkey-weekly.cjs");
const {toolDayAllowed}=require("../scripts/lib/flatkey-tool-day.cjs");
const {workDirectory}=require("../src/lib/work-directory.ts");
const {directoryView,stageOf}=require("../src/lib/directory-view.ts");
const {workTaskStatus,workflowWorkPage,parseWorkflowWorkPageQuery}=require("../src/lib/seo-workflow-list.ts");
const {searchRows,period}=require("../src/lib/weekly-board.ts");
const day="2026-12-25",now=new Date(day+"T12:00:00+08:00");
const id="seo-20261225-flatkey-us-gpu-training-cost-calculator";
const task={id,version:1,weekStart:"2026-12-21",title:"Example tool",siteDomain:"flatkey.ai",kind:"landing",pageType:"landing",
  status:"ready",country:"US",language:"en",wordLanguage:null,keyword:"gpu training cost calculator",business:"GPU",
  pageUrl:"https://flatkey.ai/compute/gpu-training-cost-calculator",dueAt:day+"T12:00:00+08:00",evidence:[]};
const item={taskId:id,kind:"tool",date:day,country:"US",language:"en",week:day,original:day,reason:"",started:false};
const week={start:day,end:"2026-12-31",policy:EDITORIAL,agendaVersion:1,releaseAllowed:false,slots:[],dates:[day],
  toolCap:2,planIds:["original"],summary:{tool:1,newTarget:45},items:[item]};
const snapshot=(t=task,w=week)=>({tasks:[t],issues:[],approvals:[],optimizations:[],publications:[],historicalImports:[],
 generatedAt:now.toISOString(),flatkeyWeeks:[w]});
const filter=status=>parseWorkflowWorkPageQuery(new URLSearchParams({page:"1",status,range:"all"}));

test("a weekly reservation cannot authorize production with unknown or conflicting original evidence",()=>{
 const before=JSON.stringify(week);
 for(const patch of [{},{wordLanguage:undefined},{wordLanguage:"und"},{wordLanguage:"unknown"},
   {wordLanguage:"mul"},{wordLanguage:"zzz"},{wordLanguage:"es"},{wordLanguage:"en",keyword:"  "},
   {wordLanguage:"en",languageStatus:"mismatch"},{wordLanguage:"en",country:null}]){
  const current={...task,...patch};
  assert.equal(allowedToday(current,[week],now),false);
  assert.equal(toolDayAllowed(current,[],now),false);
 }
 const ok={...task,wordLanguage:"en-US"};
 assert.equal(allowedToday(ok,[week],now),true);
 assert.equal(toolDayAllowed(ok,[],now),true);
 assert.equal(allowedToday(ok,[week],new Date(+now-1)),false);
 assert.equal(allowedToday(ok,[{...week,items:[{...item,country:"ES"}]}],now),false);
 assert.equal(toolDayAllowed(ok,[{...ok,id:"other",draftStartedAt:now.toISOString()}],now),false);
 assert.equal(JSON.stringify(week),before);
});

test("the board and directory preserve a dated research reservation outside the pending filter",()=>{
 const snap=snapshot(),before=JSON.stringify(snap);
 const row=searchRows(snap,period(day,now)).keywords.find(x=>x.id===id);
 assert.equal(row.level,"blocked");
 assert.equal(row.status,"待调研");
 assert.equal(row.original,day);
 const data=workDirectory(snap,new Map(),day,now);
 const entry=data.rows.find(r=>r.id===id);
 assert.equal(entry.status,"待调研");
 assert.equal(stageOf(entry),"check");
 assert.equal(entry.executionWeek,undefined);
 assert.equal(entry.plannedTarget,true);
 assert.equal(entry.taskChannel,"tool");
 assert.equal(data.schedule.summary.tool,1);
 assert.deepEqual(data.schedule.tools,[{id,date:day,keyword:task.keyword,research:true}]);
 const view=stage=>directoryView(data,new URLSearchParams({stage,record:id,channel:"tool"}));
 assert.equal(view("pending").rows.length,0);
 assert.equal(view("check").rows[0].id,id);
 assert.equal(view("all").rows[0].date,day);
 assert.equal(JSON.stringify(snap),before);
});

test("the original work status and filters expose research without changing the task or approval state",()=>{
 const source=snapshot(),before=JSON.stringify(source);
 assert.equal(workTaskStatus(task,source),"research");
 assert.equal(workflowWorkPage(source,filter("scheduled")).pagination.total,0);
 assert.equal(workflowWorkPage(source,filter("research")).tasks[0].id,id);
 assert.equal(workflowWorkPage(snapshot({...task,wordLanguage:"es"}),filter("research")).tasks[0].id,id);
 assert.equal(workTaskStatus({...task,wordLanguage:"en"},source),"scheduled");
 assert.equal(workTaskStatus({...task,status:"blocked"},source),"failed");
 assert.equal(workTaskStatus({...task,title:"【用户已取消】"},source),"cancelled");
 assert.equal(workTaskStatus({...task,status:"verified"},source),"completed");
 assert.equal(workTaskStatus({...task,siteDomain:"rackrate.org"},source),"scheduled");
 assert.equal(workTaskStatus({...task,pageUrl:"https://flatkey.ai/compute/other"},source),"scheduled");
 assert.equal(JSON.stringify(source),before);
});

test("a real delivery stays complete and a task with independent evidence keeps the original path",()=>{
 const ok={...task,wordLanguage:"en"};
 const result=t=>workDirectory(snapshot(t),new Map(),day,now);
 assert.equal(stageOf(result(ok).rows[0]),"pending");
 assert.equal(result(ok).rows[0].executionWeek,day);
 const delivered={...task,status:"verified",updatedAt:now.toISOString()};
 assert.equal(stageOf(result(delivered).rows[0]),"made");
 assert.equal(result(delivered).schedule.tools[0].research,undefined);
 const other={...week,items:[{...item,country:"ES"}]};
 assert.equal(workTaskStatus(ok,snapshot(ok,other)),"research");
 const mismatch=workDirectory(snapshot(ok,other),new Map(),day,now);
 assert.equal(mismatch.rows[0].status,"待调研");
 assert.equal(mismatch.rows[0].executionWeek,undefined);
});
