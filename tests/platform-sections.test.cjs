const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs");
test("platform has the unified navigation and lifecycle routes",()=>{
 const header=fs.readFileSync(require.resolve("../src/components/PageHeader.tsx"),"utf8");
 for(const [key,path,label] of [["overview","/","总览"],["opportunities","/library","总词库"],["backlinks","/backlinks","外链库"],["clusters","/clusters","集群站点"],["retirements","/retirements","废弃页面"],["knowledge","/knowledge","SEO 研究与运营"]]){
  assert.match(header,new RegExp('"'+key+'"[,\\s]+"'+path+'"'));assert.match(header,new RegExp(label));
 }
 for(const file of ["competitors","retirements","knowledge","daily-seo-work-items"])assert.ok(fs.existsSync("src/app/"+file+"/page.tsx"));
});

test("details are visible immediately in exactly one lifecycle tab, with disjoint counts",()=>{
 require("./register-ui-modules.cjs");
 require.extensions[".css"] = m => { m.exports={}; };
 const {lifecycleLists,publicPath}=require("../src/lib/retirement-view.ts");
 const {Retirements}=require("../src/components/PlatformKnowledgePage.tsx");
 const {renderToStaticMarkup}=require("react-dom/server");
 const {createElement}=require("react");
 const batchPlan={reviewedCount:80,batches:[{items:[{path:"/tools/other",locale:"en",reviewedAt:"2026-12-21T23:00:00Z",evidence:{http:200,checkedAt:"2026-12-21T23:00:00Z"}}]}]};
 const data={kind:"retirements",batchPlan,batchPlans:[batchPlan,{batches:[{items:[{path:"/pt/tools/third",locale:"pt"}]}]}],
  rows:[{path:"/es/blog/former",language:"es",target:"/es/blog/new",status:"redirect",views:0,clicks:null},
    {path:"/models/my-model",kind:"model",language:"en",phase:"monitor",recommendation:"protect"},
    {path:"/blog/keep",kind:"blog",language:"en",status:"protected",recommendation:"protect"},
    {path:"/es/blog/retired",kind:"blog",language:"es",views:0,status:"protected",recommendation:"protect"}],
  candidates:[{path:"/es/blog/retired",locale:"es"},{path:"/tools/other",locale:"en"}],
  productionChecks:[{path:"/es/blog/retired",http:410,checkedAt:"2026-12-22T15:00:00Z"}]};
 const groups=lifecycleLists(data);
 assert.deepEqual([groups["301"].length,groups["410"].length,groups.model.length],[1,1,1]);
 assert.equal(groups["410"].filter(r=>r.state==="effective").length,1);
 const render=initialTab=>renderToStaticMarkup(createElement(Retirements,{data,initialTab}));
 const redirect=render("301"), retired=render("410"), model=render("model");
 assert.match(redirect,/href="https:\/\/flatkey.ai\/es\/blog\/former"/);
 assert.match(redirect,/href="https:\/\/flatkey.ai\/es\/blog\/new"/);
 assert.match(redirect,/浏览 <b>0<\/b>/);
 assert.match(redirect,/点击 <b>—<\/b>/);
 assert.match(retired,/HTTP 410/);
 assert.match(retired,/已处理/);
 assert.doesNotMatch(retired,/former|my-model|blog\/keep|tools\/other|tools\/third|<details|80 页/);
 assert.match(model,/my-model/);
 assert.doesNotMatch(model,/blog\/|tools\//);
 for (const html of [redirect,retired,model]) {
   assert.equal(html.match(/<table /g).length,1);
   assert.equal(html.match(/aria-selected="true"/g).length,1);
   for(const label of ["链接","语言","处理方案","处理状态","最新数据"])assert.ok(html.includes(">"+label+"</th>"));
 }
 data.productionChecks.push({path:"/es/blog/retired",http:200,checkedAt:"2026-12-23T15:00:00Z"});
 assert.equal(lifecycleLists(data)["410"].filter(r=>r.state==="effective").length,0);
 for (const bad of ["//external.org","https://flatkey.ai.evil/blog/name","/../models","javascript:alert(1)"])assert.equal(publicPath(bad),"");
});

test("the daily list includes the work schedule without a calendar or a second navigation",()=>{
 const daily=fs.readFileSync("src/components/DailySeoWorkItems.tsx","utf8");
 for (const text of ["每日 SEO 事项","11:00","10:15","14:15","10:35","10:50","19:30","提示词","任务排期","博客制作","3 篇 GPU","Token","API"]) assert.ok(daily.includes(text));
 assert.doesNotMatch(daily,/new Date\(|<details/);
 assert.doesNotMatch(fs.readFileSync("src/components/PlatformKnowledgePage.tsx","utf8"),/s\.subnav|RetirementsLegacy/);
});
test("CTR, performance and media checks remain separate from scheduled content and never imply a live release",()=>{
 const daily=fs.readFileSync("src/components/DailySeoWorkItems.tsx","utf8");
 for(const text of ["高展示低点击","CTR","每天至少 15","自然搜索前 10","90 分","PageSpeed","LCP","INP","CLS","CDN","206","暂停","原任务","不占用"])assert.ok(daily.includes(text),text);
 assert.ok(!daily.includes("自动导入已开启"));
});
test("platform snapshot API never fabricates records",()=>{
 const route=fs.readFileSync(require.resolve("../src/app/api/seo/platform/[kind]/route.ts"),"utf8");
 assert.match(route,/status: ?"absent"/);assert.match(route,/localPreview/);
});

test("competitor rows and related findings link only validated original task identifiers",()=>{
 require("./register-ui-modules.cjs");
 require.extensions[".css"]=m=>{m.exports={};};
 const {Competitors}=require("../src/components/PlatformKnowledgePage.tsx");
 const {renderToStaticMarkup}=require("react-dom/server"),{createElement}=require("react");
 const id="seo-20261202-flatkey-us-llm-fine-tuning-release-checklist",query="llm fine tuning best practices";
 const items=[id,"a:b","..","external/page","—"].map(id=>({id,query,country:"US"}));
 const initial={site:"flatkey.ai",country:"US",q:query,tab:""};
 const network={asOf:"2026-12-23",cases:[{ids:[id]}],suggestions:[{ids:[id]}]};
 const data={research:[{siteDomain:initial.site,network,items}]};
 const html=renderToStaticMarkup(createElement(Competitors,{initial,data}));
 assert.equal(html.split('href="/work/'+id+'"').length-1,3);
 assert.match(html,/href="\/work\/a%3Ab"/);
 assert.equal(html.split('href="/work/').length-1,4);
});

test("weekly peer changes distinguish absence, partial scope and real zeroes",()=>{
 require("./register-ui-modules.cjs");
 require.extensions[".css"] = m => { m.exports={}; };
 const {weeklyPeerChange}=require("../src/components/PlatformKnowledgePage.tsx");
 const dates={from:"2026-12-14",to:"2026-12-21"};
 assert.match(weeklyPeerChange(null),/暂无可比上期/);
 assert.match(weeklyPeerChange({...dates,compared:0,changed:0}),/目录范围不可比.*暂无可比页面/);
 assert.match(weeklyPeerChange({...dates,added:0,noLongerListed:2,compared:7,changed:1,digestOnly:3}),/新增 0.*不再列出 2.*对照 7 页.*结构变化 1.*文件变化 3/);
});
