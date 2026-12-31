const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs");
test("platform has the unified navigation and lifecycle routes",()=>{
 const header=fs.readFileSync(require.resolve("../src/components/PageHeader.tsx"),"utf8");
 for(const [key,path,label] of [["overview","/","总览"],["portfolio","/portfolio","项目地图"],["opportunities","/library","总词库"],["backlinks","/backlinks","外链库"],["cold-library","/cold-library","冷启动库"],["model-details","/model-details","模型详情"],["retirements","/retirements","废弃页面"],["knowledge","/knowledge","SEO 研究与运营"]]){
  assert.match(header,new RegExp('"'+key+'"[,\\s]+"'+path+'"'));assert.match(header,new RegExp(label));
 }
 assert.doesNotMatch(header,/\["clusters", "\/clusters"|复盘报告/);
 for(const file of ["clusters","competitors","retirements","model-details","knowledge","daily-seo-work-items"])assert.ok(fs.existsSync("src/app/"+file+"/page.tsx"));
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
 assert.deepEqual([groups["301"].length,groups["410"].length],[1,1]);
 assert.equal(groups["410"].filter(r=>r.state==="effective").length,1);
 const render=initialTab=>renderToStaticMarkup(createElement(Retirements,{data,initialTab}));
 const redirect=render("301"), retired=render("410");
 assert.match(redirect,/href="https:\/\/flatkey.ai\/es\/blog\/former"/);
 assert.match(redirect,/href="https:\/\/flatkey.ai\/es\/blog\/new"/);
 assert.match(redirect,/浏览 <b>0<\/b>/);
 assert.match(redirect,/点击 <b>—<\/b>/);
 assert.match(retired,/HTTP 410/);
 assert.match(retired,/已处理/);
 assert.doesNotMatch(retired,/former|my-model|blog\/keep|tools\/other|tools\/third|<details|80 页/);
 assert.doesNotMatch(redirect,/my-model|模型优化/);
 for (const html of [redirect,retired]) {
   assert.equal(html.match(/<table /g).length,1);
   assert.equal(html.match(/aria-selected="true"/g).length,1);
   for(const label of ["链接","语言","处理方案","处理状态"])assert.ok(html.includes(">"+label+"</th>"));
 }
 assert.match(redirect,/>最新数据<\/th>/);
 assert.equal(retired.match(/<th /g).length,4);
 assert.equal(retired.match(/<td /g).length,4);
 assert.doesNotMatch(retired,/最新数据|浏览 |点击 |展示 |表示缺少数据|已核实为零/);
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

test("the keyword library's research links accept only complete task IDs",()=>{
 require("./register-ui-modules.cjs");
 require.extensions[".css"]=m=>{m.exports={};};
 const {ResearchTaskLink}=require("../src/components/ResearchTaskLink.tsx");
 const {renderToStaticMarkup}=require("react-dom/server"),{createElement}=require("react");
 const id="seo-20261202-flatkey-us-llm-fine-tuning-release-checklist";
 const html=[id,"a:b","..","external/page","—"].map(id=>renderToStaticMarkup(createElement(ResearchTaskLink,{id}))).join("");
 assert.equal(html.split('href="/work/'+id+'"').length-1,1);
 assert.ok(html.includes('href="/work/a%3Ab"'));
 assert.equal(html.split('href="/work/').length-1,2);
});

test("competitor analysis only displays declared external hosts and counts unique matching sample URLs",()=>{
 require("./register-ui-modules.cjs");
 require.extensions[".css"]=m=>{m.exports={};};
 const {Competitors}=require("../src/components/PlatformKnowledgePage.tsx");
 const {competitorDirectory,matchingCompetitors}=require("../src/lib/competitor-view.ts");
 const {renderToStaticMarkup}=require("react-dom/server"),{createElement}=require("react");
 const owned=["flatkey.ai","modelfit.cc","rackrate.org","rougecue.org","jev-llm.com","mochichatbot.com","new-site.example"];
 const page={url:"https://peer.example/pricing",type:"pricing",title:"Price list"};
 const data={stats:{sites:999,sampleCount:999},sources:[
   ...owned.map(name=>({name,home:"https://docs."+name+"/"})),
   {name:"Peer",home:"https://www.peer.example",samples:[page,{url:"https://www.flatkey.ai/"},{url:"javascript:alert(1)"}]},
   {name:"Internal",home:"https://WWW.FLATKEY.AI./"}],
   research:[{siteDomain:"new-site.example",competitors:[{name:"peer.example",samples:[page]},{name:"another.example",samples:[]}],
    items:[{id:"private-id",query:"original query",country:"US",pageUrl:"https://flatkey.ai/target",organic10:[
      {url:"https://random.example/"},{url:"https://docs.peer.example/guide"}]}],
    network:{peers:[{host:"modelfit.cc"},{host:"peer.example",checkedAt:"2026-12-20"}],suggestions:[{from:"https://flatkey.ai/"}]}}]};
 const {peers,countries}=competitorDirectory(data);
 assert.deepEqual(peers.map(p=>p.host),["peer.example","another.example"]);
 assert.deepEqual(countries,["US"]);
 assert.equal(peers[0].samples.size,1);
 assert.equal(matchingCompetitors(peers,"original query","US")[0].host,"peer.example");
 assert.equal(matchingCompetitors(peers,"price list","ES").length,0);
 const html=renderToStaticMarkup(createElement(Competitors,{data,initial:{site:"flatkey.ai",q:"",country:""}}));
 for(const term of [...owned,"private-id","主题与站内链接","关键词与竞争页面","random.example","999","javascript:"])assert.ok(!html.includes(term),term);
 for(const term of ["Price list","竞品周度对照","another.example","<b>2</b>","<b>1</b>"])assert.ok(html.includes(term),term);
});

test("brand knowledge shows site-specific terms and preserves approved market bindings",()=>{
 require("./register-ui-modules.cjs");
 require.extensions[".css"]=m=>{m.exports={};};
 const {Knowledge}=require("../src/components/PlatformKnowledgePage.tsx");
 const {brandTerms}=require("../src/lib/brand-terms.ts");
 const {renderToStaticMarkup}=require("react-dom/server"),{createElement}=require("react");
 const spanish=[{keyword:"integración de api de ia",url:"https://flatkey.ai/es/blog/ai-api-gateway"},
   {keyword:"wrong",url:"https://other.example/es/blog/invalid"}];
 const brands=["flatkey.ai","rackrate.org","modelfit.cc","rougecue.org"].map(siteDomain=>({siteDomain}));
 const render=site=>renderToStaticMarkup(createElement(Knowledge,{initial:{site,tab:"brand"},data:{brands,spanish}}));
 const html=render("flatkey.ai");
 for(const term of ["品牌词","品类词","核心词","flat key","ai gateway","api gemini preço","integración de api de ia","JP · ja","US · en","西语核心词绑定读取不完整"])assert.ok(html.includes(term),term);
 assert.doesNotMatch(html,/staging-website|other.example|api de busca do google/);
 const {core}=brandTerms("flatkey.ai",spanish);
 assert.deepEqual(core.filter(w=>w.keyword==="h100 rental").map(w=>w.url),["https://flatkey.ai/compute/gpus/h100"]);
 assert.equal(core.filter(w=>w.keyword==="seedance 2.5 api").length,2);
 for(const [site,word] of [["rackrate.org","Cloud GPU pricing"],["modelfit.cc","LLM VRAM calculator"],["rougecue.org","Prompt library"]]){
   const other=render(site);
   assert.ok(other.includes(word));assert.match(other,/暂无已确认的核心词/);
   assert.doesNotMatch(other,/flat key|api gemini preço|integración de api de ia/);
 }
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
