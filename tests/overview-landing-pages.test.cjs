const { test } = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");
require("./register-ui-modules.cjs");

let records = [], preview = [], read;
const original = Module._load;
Module._load = function(name, parent, ...args) {
  if (name === "@/lib/prisma") return { prisma: { seoAnalyticsDay: { findMany: async query => {
    read = query;
    return records;
  }}}};
  if (name === "@/lib/seo-analytics-files") return { readAnalyticsEvidence: async ()=>preview };
  return original.call(this,name,parent,...args);
};
const { loadOverviewPageMetrics, loadOverviewLandingPages } = require("../src/lib/services/overview-landing-pages.ts");
Module._load = original;

const range = {start:"2025-12-17",end:"2025-12-18"};
const observedAt = "2025-12-19T13:00:00Z";
const page = (path, sessions, hostname="flatkey.ai") => ({path, sessions, hostname, registrations:null});
const ga = (date,rows,options={}) => ({date,kind:"ga4-pages",payload:{date,kind:"ga4-pages",property:"541304395",observedAt,
  source:"google-api",complete:false,scope:"session-organic-search",hostScope:"production-hosts-v1",hostnameDimension:"hostName",
  sessionsComplete:true,rows,...options}});
const search = (date,rows,options={}) => ({date,kind:"gsc-pages",payload:{date,kind:"gsc-pages",property:"sc-domain:flatkey.ai",
  observedAt,source:"google-api",complete:true,rows,...options}});
const finding = (url, clicks, impressions) => ({url, clicks, impressions, position:3});
const url = "https://flatkey.ai/blog/api-pricing";

test("public organic landing rank groups query variants and binds only verified titles on the exact published page",async()=>{
  records = [
    ga(range.start,[page("/blog/api-pricing?utm_source=xyz",3),page("/blog/api-pricing",4),page("/prompts",6),
      page("/profile",100),page("/reset",99),page("/console/auth",98),page("/%61dmin",96),page("/",86,"console.flatkey.ai"),page("/zh/blog/api-pricing",5)]),
    ga(range.end,[page("/blog/api-pricing",2),page("/pt",1),page("/es/blog/llm-cost",2)]),
  ];
  const verified = {pageUrl:url,siteDomain:"flatkey.ai",status:"verified",publishedAt:"2025-12-14T09:00:00Z",
    verifiedAt:observedAt,verificationRecordedAt:observedAt,title:"Title A"};
  const data = await loadOverviewLandingPages(false,range,[verified,{...verified,title:"New title",publishedAt:"2025-12-18T09:00:00Z"},
    {...verified,title:"Draft",status:"published",pageUrl:"https://flatkey.ai/es/blog/llm-cost"},
    {...verified,title:"Future",publishedAt:"2025-12-20T09:00:00Z"}],[{siteDomain:"flatkey.ai",publications:[
      {...verified,pageUrl:"https://flatkey.ai/zh/blog/api-pricing",verificationState:"live_verified",title:"Archived title"},
    ]}]);
  assert.deepEqual(read.where,{date:{gte:range.start,lte:range.end},kind:{in:["ga4-pages"]}});
  assert.equal(data.days,2);
  assert.equal(data.partial,false);
  assert.deepEqual(data.items.map(r=>r.sessions),[9,6,5,2,1]);
  assert.equal(data.items[0].url,url);
  assert.equal(data.items[0].title,"New title");
  assert.equal(data.items[1].topic,"AI 提示词库");
  assert.equal(data.items[2].title,"Archived title");
  assert.equal(data.items[3].title,null);
  assert.equal(data.items[3].topic,"llm cost");
  assert.equal(data.items[4].kind,"首页");
  assert.doesNotMatch(JSON.stringify(data),/utm_source|xyz|console\.flatkey|Draft|Future/);
});

test("matching uses exact unique URLs independent of the visible top ten, and never infers session registrations",async()=>{
  const home="https://flatkey.ai/";
  records = [
    ga(range.start,[{...page("/blog/api-pricing",4),registrations:2},
      ...Array.from({length:11},(_,i)=>page("/blog/higher-"+i,99))],{complete:true}),
    ga(range.end,[page("/blog/api-pricing",5),page("/",0),page("/blog/api-pricing",33,"www.flatkey.ai")]),
    search(range.start,[finding(url,3,30),finding(url+"#detail",7,70),finding(home,0,0)]),
    search(range.end,[finding(url,4,40),finding(url+"/",6,60)]),
  ];
  const result=await loadOverviewPageMetrics(false,range,[url,url,home,url+"?key=private",url+"#detail","https://flatkey.ai/admin","https://rackrate.org/"]);
  assert.deepEqual(read.where.kind.in,["ga4-pages","gsc-pages"]);
  assert.equal(result.gaDays,2);
  assert.equal(result.gscDays,2);
  assert.equal(result.partial,false);
  assert.deepEqual(result.items,[
    {url,sessions:9,clicks:7,impressions:70,registrations:null,registrationRate:null},
    {url:home,sessions:0,clicks:0,impressions:0,registrations:null,registrationRate:null},
  ]);
});

test("missing dates, incomplete sources, unverified hosts and unseen pages do not produce invented zeroes",async()=>{
  records = [ga(range.start,[page("/blog/api-pricing",4)]),ga(range.end,[page("/blog/api-pricing",5)],{sessionsComplete:false}),
    search(range.start,[finding(url,4,22)],{complete:false}),
    search(range.end,[finding(url,8,44)],{country:"US"})];
  const result=await loadOverviewPageMetrics(false,range,[url,url+"-2"]);
  assert.equal(result.partial,true);
  assert.equal(result.gaDays,1);
  assert.equal(result.gscDays,0);
  assert.equal(result.items[0].sessions,4);
  assert.equal(result.items[0].clicks,null);
  assert.equal(result.items[1].sessions,null);
  for (const overrides of [{hostnameDimension:undefined},{hostScope:undefined},{country:"BR"},
    {observedAt:"2025-12-18T07:59:59Z"},{date:range.end},{sessionsComplete:false}]) {
    records=[ga(range.start,[page("/",10)],overrides)];
    assert.equal(await loadOverviewLandingPages(false,range),null);
  }
  assert.equal(await loadOverviewLandingPages(false,{start:"2999-02-01",end:"2999-02-07"}),null);
});

test("local preview reads only the local archive and reports its true coverage",async()=>{
  read=null;
  preview=[ga(range.start,[page("/",1)]).payload];
  const data=await loadOverviewLandingPages(true,range);
  assert.equal(data.partial,true);
  assert.equal(data.days,1);
  assert.equal(data.items[0].sessions,1);
  assert.equal(read,null);
});
