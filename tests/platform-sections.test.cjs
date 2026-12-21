const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs");
test("platform has the seven approved visible sections and lifecycle routes",()=>{
 const header=fs.readFileSync(require.resolve("../src/components/PageHeader.tsx"),"utf8");
 for(const [key,path,label] of [["overview","/","总览"],["opportunities","/library","总词库"],["backlinks","/backlinks","外链库"],["clusters","/clusters","集群站点"],["competitors","/competitors","竞品分析"],["retirements","/retirements","废弃页面"],["knowledge","/knowledge","知识库"]]){
  assert.match(header,new RegExp('"'+key+'"[,\\s]+"'+path+'"'));assert.match(header,new RegExp(label));
 }
 for(const file of ["competitors","retirements","knowledge"])assert.ok(fs.existsSync("src/app/"+file+"/page.tsx"));
});
test("platform snapshot API never fabricates records",()=>{
 const route=fs.readFileSync(require.resolve("../src/app/api/seo/platform/[kind]/route.ts"),"utf8");
 assert.match(route,/status: ?"absent"/);assert.match(route,/localPreview/);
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
