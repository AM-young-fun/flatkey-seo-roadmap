"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Drawer, Input, Modal } from "antd";
import { ArrowUpRight, ChevronLeft, ChevronRight, FileUp, Plus, RefreshCw, Search, Wallet } from "lucide-react";
import { isArticleQuote, categories, channels, markets, screeningOptions, submissionMethods, dueForVisit, costStages, money, publisher, budgetFor,
  type Backlink, type BacklinkResponse } from "@/lib/backlink-types";
import { currentStatus, statusKeys, statusLabels, type Status } from "@/lib/backlink-status";
import { activityWeeks, competitorHref, libraryMatch, publisherFollowUp, replyView } from "@/lib/backlink-library";
import { countOpportunities, opportunityWeek, saveBacklinkOnce } from "@/lib/backlink-receipts";
import { editorialLabels as copy } from "@/lib/editorial-labels";
import { loopLabels } from "@/lib/loop-labels";
import { seoToday, shiftDay } from "@/lib/seo-date-range";
import { seoTablePage } from "@/lib/seo-table-page";
import { PageLoading } from "./PageLoading";
import { PageHeader } from "./PageHeader";
import { UiSelect } from "./UiSelect";
import { FeedbackButton as Button } from "./FeedbackButton";
import { SeoAnchor } from "./SeoAnchor";
import { SeoTablePagination } from "./SeoTablePagination";
import { BacklinkEditor, BacklinkDetail } from "./BacklinkDetail";
import { BacklinkTabs } from "./BacklinkFlow";
import { BacklinkStats, type WithOutreach } from "./BacklinkStats";
import { BacklinkPerformancePanel } from "./BacklinkPerformance";
import { backlinkFlow,currentPrice,flowTabs,type FlowTab } from "@/lib/backlink-flow";
import { bindComparisons, sourcePriority } from "@/lib/backlink-scope";
import { BacklinkScope, ScopeLabel, reviewCounts, scopeOptions, scopeMatches, type SourceDefaults } from "./BacklinkScope";
import frame from "./SeoWorkspace.module.css";
import s from "./Backlinks.module.css";

const filters = { all: "全部来源", scope: "选词与范围", "free-review": "免费待审", todo: "待审核", due: "到期跟进", visits: "投稿回访", live: "上线复查", cost: "费用台账" };
type Filter = keyof typeof filters;
const freePending = (item: Backlink) => item.channel === "free" && item.stage === "pending";
const discoveryFilters = {all:"全部发现方式",competitor:"竞品反查",daily:"日常发现"};
const needsAcceptance = (item: Backlink) =>
  (item.stage==="contacted"||item.stage==="replied") && item.watch?.checks.at(-1)?.result==="found";
const endpoint = "/api/seo/backlinks?compact=1";
const options = (label: string, map: Record<string,string>) => [{value: "", label}, ...Object.entries(map).map(([value,label]) => ({value,label}))];

function shiftMonth(month: string, step: number) {
  const [y,m] = month.split("-").map(Number);
  return new Date(Date.UTC(y,m-1+step,1)).toISOString().slice(0,7);
}

async function request(init?: RequestInit): Promise<WithOutreach<BacklinkResponse>> {
  const res = await fetch(endpoint, { cache:"no-store", ...init });
  const value = await res.json().catch(() => null);
  if (res.status === 401 || res.redirected && !value) throw new Error("登录已失效，请重新登录后再试。");
  if (!res.ok || !value?.book) throw new Error(value?.message || "台账读取失败，请刷新重试。");
  if (value.scope) bindComparisons(value.scope,value.book.comparisons);
  return value;
}

export function BacklinkWorkspace({ taskId }: { taskId: string }) {
  const [data,setData] = useState<WithOutreach<BacklinkResponse>>();
  const [error,setError] = useState("");
  const [notice,setNotice] = useState("");
  const [loading,setLoading] = useState(true);
  const [saving,setSaving] = useState(false);
  const [refresh,setRefresh] = useState(0);
  const params = useSearchParams();
  const view = params.get("view");
  const tab = (Object.keys(filters) as Filter[]).find(key=>key===view) ?? "all";
  const queue=(Object.keys(flowTabs) as FlowTab[]).find(key=>key===params.get("stage"))??"all";
  const freeReview = tab==="free-review";
  const [month,setMonth] = useState(() => seoToday().slice(0,7));
  const [page,setPage] = useState(1);
  const [selected,setSelected] = useState("");
  const [initial,setInitial] = useState<SourceDefaults>();
  const [scopeFilter,setScopeFilter] = useState("");
  const [discovery,setDiscovery] = useState<keyof typeof discoveryFilters>("all");
  const [focusCost,setFocusCost] = useState(false);
  const [category,setCategory] = useState("");
  const [channel,setChannel] = useState("");
  const status = freeReview ? "" : statusKeys.find(key=>key===params.get("status")) ?? "";
  const [search,setSearch] = useState("");
  const caption = useRef<HTMLDivElement>(null);
  const [file,setFile] = useState<{items: unknown[];budget?:BacklinkResponse["book"]["budget"];review?:boolean}>();
  const picker = useRef<HTMLInputElement>(null);
  const locked = useRef(false);
  const today = seoToday();

  useEffect(() => {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => {
      controller.abort();
      setError("外链台账读取超时，请重试。");
      setLoading(false);
    }, 60_000);
    setLoading(true); setError(""); setNotice("");
    request({signal:controller.signal}).then(next => {
      if (controller.signal.aborted) return;
      setData(next);
      if (taskId && new URL(location.href).searchParams.get("taskId") === taskId) {
        const target = next.book.items.find(i=>i.taskId===taskId||i.id===taskId);
        if (target) setSelected(target.id);
        else setError("未找到任务对应的外链来源，可在下方搜索台账。");
      }
    }).catch(err=> {
      if (!controller.signal.aborted) setError(err instanceof TypeError ? "网络异常，请检查连接后重试。" : err.message);
    }).finally(()=>{
      window.clearTimeout(timeout);
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => { window.clearTimeout(timeout); controller.abort(); };
  },[taskId,refresh]);

  const book = data?.book ?? {items:[]};
  const rows = book.items;
  const item = rows.find(i=>i.id===selected);
  const budget = budgetFor(book,month);
  const cap = book.budget?.ceilingCents ?? 0;
  const base = book.budget?.referenceCents ?? 0;
  const flowFor=(i:Backlink)=>backlinkFlow(i,data?.book.landingChecks?.[i.targetUrl]);
  const due = (i: Backlink) => Boolean((i.channel!=="sponsor" || i.stage==="live") && i.nextDate && i.nextDate <= today &&
    !flowFor(i).failure&&!["returned","quote",""].includes(flowFor(i).bucket||""));
  const pending = (i: Backlink) => flowFor(i).bucket!=="returned" && ((i.channel!=="sponsor" && i.stage === "pending") ||
    needsAcceptance(i) || flowFor(i).bucket==="quote" || i.expenses.some(e=>e.state==="pending" && isArticleQuote(i,e)));
  const query = search.trim().toLowerCase();
  const week=params.get("planWeek")||"all";
  const currentWeek=opportunityWeek(new Date());
  const activity=useMemo(()=>(data?.book.items??[]).map(item=>({item,weeks:activityWeeks(item)})),[data]);
  const weeks=new Set([currentWeek]);
  const matches = activity.flatMap(({item:i,weeks:dates})=>{
    for (const value of dates) weeks.add(value);
    if (!libraryMatch(i,params,dates)) return [];
    if (freeReview && !freePending(i)) return [];
    if (freeReview && scopeFilter && !scopeMatches(i,data?.scope,scopeFilter)) return [];
    if (tab==="visits" && !i.watch) return [];
    if (tab==="todo" && !pending(i) || tab==="due" && !due(i) || tab==="live" && flowFor(i).bucket!=="live") return [];
    if (tab==="cost" && !i.expenses.some(e=>e.month===month)) return [];
    if (category && category!==i.category || channel && channel!==i.channel) return [];
    const current = currentStatus(i);
    const flow=flowFor(i);
    if (query && ![i.name,i.sourceUrl,i.targetUrl,i.keyword,...(i.relatedKeywords??[]),i.competitor?.url,i.competitor?.keyword,i.contact,i.rivalUrl,i.owner,i.taskId,i.profile?.requirements,
      flow.bucket&&flowTabs[flow.bucket],flow.step,flow.price,flow.reason,flow.next,
      i.profile && submissionMethods[i.profile.method],statusLabels[current.key],current.reason].join(" ").toLowerCase().includes(query)) return [];
    return [{item:i,current,flow}];
  });
  const totals = new Map<Status,number>();
  const inQueue=matches.filter(row=>queue==="all"||row.flow.bucket===queue);
  for (const {current} of inQueue) totals.set(current.key,(totals.get(current.key)??0)+1);
  const grouped=matches.filter(row=>(!status||row.current.key===status)&&
    (!freeReview||discovery==="all"||Boolean(row.item.competitor)===(discovery==="competitor")));
  const queueCounts:Record<string,number>=Object.fromEntries(Object.keys(flowTabs).map(k=>[k,0]));
  queueCounts.all=grouped.length;
  for(const {flow} of grouped)if(flow.bucket)queueCounts[flow.bucket]++;
  const filtered = grouped.filter(row=>queue==="all"||row.flow.bucket===queue).map(row=>row.item);
  if (tab==="cost") {
    const tier=(i:Backlink)=>sourcePriority(i,data?.scope)??"Z";
    filtered.sort((a,b)=>tier(a).localeCompare(tier(b)));
  }
  const competitorCount=freeReview?inQueue.filter(r=>r.item.competitor).length:0;
  const discoveryCounts={all:inQueue.length,competitor:competitorCount,daily:inQueue.length-competitorCount};
  const pagination = seoTablePage(filtered,page);
  function changeMonth(next: string) {
    setMonth(next);
    if (tab==="cost") setPage(1);
  }
  function changePage(next: number) {
    setPage(next);
    caption.current?.focus({preventScroll:true});
    caption.current?.scrollIntoView({block:"start"});
  }
  function selectFilter(key:string,next:string) {
    setPage(1);
    const url=new URL(location.href);
    if (next) url.searchParams.set(key,next);
    else url.searchParams.delete(key);
    if (key==="country") url.searchParams.delete("dir0");
    history.replaceState(null,"",url);
  }
  const selectStatus = (next:string)=>selectFilter("status",next);
  function reset(next?:Filter) {
    setPage(1);setSearch("");setCategory("");setChannel("");setScopeFilter("");setDiscovery("all");
    const url = new URL(location.href);
    for (const key of ["status","stage","country","dir0","term","target","reply","planWeek"]) url.searchParams.delete(key);
    if (next) {
      url.searchParams.delete("taskId");
      url.searchParams.set("view",next);
    }
    history.replaceState(null,"",url);
  }
  function show(i: Backlink, cost=false) {
    setError("");setNotice("");setSelected(i.id);setFocusCost(cost);
  }
  function close() {
    if (locked.current) return;
    const url = new URL(location.href);
    if (url.searchParams.has("taskId")) {
      url.searchParams.delete("taskId");
      history.replaceState(null,"",url);
    }
    setSelected("");setError("");setNotice("");setFile(undefined);setInitial(undefined);
  }
  function createSource(defaults?:SourceDefaults) {
    if (locked.current || loading) return;
    close();setInitial(defaults);setSelected("_new");
  }
  async function save(change: Record<string, unknown>) {
    if (!data || locked.current || loading) return;
    locked.current=true;setSaving(true);setError("");setNotice("");
    try {
      const reviewPrice = change.action === "reviewPrice";
      const proof = reviewPrice && item && currentPrice(item, new Date())?.proof;
      if (reviewPrice && (!proof || item?.id !== change.id)) throw Error("报价已更新，请先核对。");
      const {sent, checked:next, error} = await saveBacklinkOnce(() => request({
        method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({version:data.version,change}),
      }), () => request(), reviewPrice);
      if (!next) {
        setData(undefined); setSelected(""); setFile(undefined);
        setError("审核结果待核，请重新读取台账。");
        return;
      }
      setData(next);
      if (reviewPrice) {
        const reviewed=next.book.items.find(i=>i.id===change.id)?.flow?.review;
        if(proof && next.version>data.version&&(!sent||next.version>=sent.version)&&
           reviewed?.proof===proof&&reviewed.choice===change.decision)setNotice("已核对金额审核记录。未发信或付款。");
        else setError(error instanceof Error && !(error instanceof TypeError) ? error.message : "未确认这次金额审核，请核对最新记录。");
        return;
      }
      if (!sent) {
        setError(error instanceof Error && !(error instanceof TypeError) && next.version === data.version
          ? error.message : "审核结果待核实。已重新读取台账，请先核对记录。");
        return;
      }
      if (change.action==="import" || change.action==="create") {
        if (!initial) reset(change.review===true?"free-review":"all");
        setFile(undefined);setInitial(undefined);
        if(change.action==="create"){setFocusCost(false);setSelected(next.book.items[0].id);}
      }
      setNotice(change.action==="import" ? "已导入 "+(next.book.items.length-rows.length)+" 条新来源"+(change.review?"至免费待审":"")+"，保留已有记录。" : "已保存到外链台账。");
    } catch(err) {
      setError(err instanceof Error ? err.message : "保存失败，请重试。");
    } finally {locked.current=false;setSaving(false);}
  }
  async function parseFile(input: File) {
    setNotice("");setError("");
    try {
      if (input.size > 126*1024) throw new Error();
      const value = JSON.parse(await input.text());
      if (!Array.isArray(value?.items) || value.items.length>100) throw new Error();
      if (value.budget && (!Number.isSafeInteger(value.budget.referenceCents) || !Number.isSafeInteger(value.budget.ceilingCents)
        || value.budget.ceilingCents <= 0 || value.budget.referenceCents < 0 || value.budget.referenceCents > value.budget.ceilingCents)) throw new Error();
      if (value.review!==undefined && typeof value.review!=="boolean") throw new Error();
      if (value.review && (value.budget || !value.items.length || value.items.some((i:Backlink)=>i?.channel!=="free" || i.category==="gpu" || i.priceCents || !i.profile))) {
        setError("请仅导入已核实免费条件的候选，移除预算、GPU 和收费渠道后再送审。"); return;
      }
      setFile({items:value.items, budget:value.budget, review:value.review});
    } catch {setError("请选择外链 JSON 文件，每次最多 100 条、126 KB。");}
  }
  const alert = error ? <p className={s.error} role="alert">{error}</p> : notice ? <p className={s.success} role="status">{notice}</p> : null;
  const hasFilter = Boolean(queue!=="all" || week!=="all" || ["country","dir0","term","target","reply"].some(k=>params.has(k)) || search || channel || category || status || scopeFilter || discovery!=="all");
  const freeCandidates = rows.filter(freePending);
  const counts = freeReview&&data?.scope ? reviewCounts(filtered,data.scope) : undefined;
  const live = rows.filter(i=>backlinkFlow(i,data?.book.landingChecks?.[i.targetUrl]).bucket==="live");
  const submitted = rows.filter(i=>i.watch);
  const found = submitted.filter(needsAcceptance);
  return <main className={frame.shell}>
    <PageHeader active="backlinks"/>
    <div className={frame.titleRow}>
      <h1 className={frame.title}>外链建设</h1>
      <div className={s.actions}>
        <Button className="ui-button" aria-label="刷新台账" title="刷新台账" disabled={saving} pending={loading} pendingLabel="" onClick={()=>setRefresh(x=>x+1)}><RefreshCw size={15}/></Button>
        <input type="file" hidden accept=".json,application/json" ref={picker} onChange={e=>{const f=e.target.files?.[0];if(f)void parseFile(f);e.target.value="";}}/>
        <Button className="ui-button" disabled={!data||loading} onClick={()=>picker.current?.click()}><FileUp size={15}/>导入名单</Button>
        <Button className="ui-button ui-button-primary" disabled={!data||loading} onClick={()=>createSource()}><Plus size={16}/>新增来源</Button>
      </div>
    </div>
    {!selected&&!file&&alert}
    {loading && !data && <PageLoading label="正在读取外链台账…"/>}
    {error && !data && <Button className="ui-button" onClick={()=>setRefresh(x=>x+1)}>重试</Button>}
    {data && loading && !selected && <PageLoading label="正在刷新台账，仍可筛选和查看来源…" shared/>}
    {data&&<div>
      <div className={s.grid}>
        <section className={s.budget} aria-label="月度预算">
          <div className={s.row}>
            <strong><Wallet size={15}/> 月度预算</strong>
            <div className={s.month}>
              <Button aria-label="上个月" onClick={()=>changeMonth(shiftMonth(month,-1))}><ChevronLeft size={14}/></Button>
              <Button title="返回本月" onClick={()=>changeMonth(today.slice(0,7))}>{month}</Button>
              <Button aria-label="下个月" onClick={()=>changeMonth(shiftMonth(month,1))}><ChevronRight size={14}/></Button>
            </div>
          </div>
          {book.budget ? <>
            <div className={s.amount}><b>{money(budget.used)}</b> / {money(cap)}<span>可用 {money(budget.left)}</span></div>
            <div className={s.bar} aria-label={"月度参考 "+money(base)}>
              <i style={{width:budget.paid/cap*100+"%"}}/><i style={{width:budget.reserved/cap*100+"%"}}/><em style={{left:base/cap*100+"%"}}/>
            </div>
            <small>已付 {money(budget.paid)} · 已承诺 {money(budget.reserved)} · 参考 {money(base)}</small>
          </> : <div className={s.hint}>尚未设置月度预算，导入含预算的名单后可登记报价。</div>}
        </section>
        {([["all","来源总数",rows.length,rows.filter(i=>i.channel==="free").length+" 条免费自荐"],
          ["todo","待审核",rows.filter(pending).length,found.length?found.length+" 条待验收":"当月报价 "+money(budget.pending)],
          ["due","到期跟进",rows.filter(due).length,"含上线后复查"],
          ["live","已验收上线",live.length,new Set(live.map(i=>new URL(i.sourceUrl).hostname.replace(/^www\./,""))).size+" 个来源域名"]] as const).map(([key,label,n,subtitle])=>
          <Button className={s.stat} key={key} aria-pressed={tab===key} onClick={()=>reset(key)}><span>{label}</span><b>{n}</b><small>{subtitle}</small></Button>)}
      </div>
      <BacklinkStats outreach={data.outreach}/>
      <BacklinkPerformancePanel performance={data.performance}/>
      <section className={s.panel}>
        {tab!=="scope"&&<BacklinkTabs active={queue} counts={queueCounts}
          change={next=>selectFilter("stage",next==="all"?"":next)}/>}
        <div className={s.filters}>
          <UiSelect aria-label="台账范围" value={tab==="scope"?"all":tab}
            options={Object.entries(filters).filter(([k])=>k!=="scope").map(([value,label])=>({value,label:
              value==="free-review"?label+" · "+freeCandidates.length:label}))}
            onChange={k=>reset(k as Filter)}/>
          <Button className={s.text} aria-pressed={tab==="scope"} onClick={()=>reset(tab==="scope"?"all":"scope")}>选词与范围</Button>
          {tab==="scope"&&<Button className={s.text} onClick={()=>reset("all")}>返回外链列表</Button>}
        </div>
        {tab==="scope"?<BacklinkScope data={data} onShow={show} onCreate={createSource} save={save} saving={saving} refreshing={loading}/>:<>
        <div className={s.filters}>
          <UiSelect aria-label="选择周次" value={week} onChange={v=>selectFilter("planWeek",v)}
            style={{width:246}} options={[{value:"all",label:"全部周次"},...[...weeks].sort().reverse()
              .map(value=>({value,label:value+" ~ "+shiftDay(value,6)}))]}/>
          <UiSelect aria-label="市场" value={params.get("country")||params.get("dir0")||""}
            options={options("全部市场",markets)} onChange={v=>selectFilter("country",v)}/>
          <UiSelect aria-label="回复情况" value={params.get("reply")||""}
            options={options("回复情况",{human:"人工回复",auto:"自动回复",none:"无回复记录"})} onChange={v=>selectFilter("reply",v)}/>
          <small>{currentWeek} · 当前周 {countOpportunities(book,new Date())} / 2 · {copy.limit}</small>
          {params.get("term")&&<bdi>{params.get("term")}</bdi>}
          {params.get("target")?.startsWith("https://flatkey.ai/")&&<bdi>{params.get("target")?.split(/[?#]/)[0]}</bdi>}
        </div>
        {!freeReview&&<details><summary className={s.hint}>按处理细节筛选{status?" · "+statusLabels[status]:""}</summary>
        <div className={s.statusFilters} role="group" aria-label="按当前状态筛选">
          <Button aria-pressed={!status} onClick={()=>selectStatus("")}>全部 <b>{inQueue.length}</b></Button>
          {statusKeys.filter(k=>totals.has(k)||k===status||tab==="all"&&(k==="bounced"||k==="live")).map(k=>
            <Button key={k} data-state={k} aria-pressed={k===status} onClick={()=>selectStatus(k===status?"":k)}>
              {statusLabels[k]} <b>{totals.get(k)??0}</b>
            </Button>)}
        </div></details>}
        <div className={s.filters}>
          <Input allowClear className={s.search} prefix={<Search size={15} color="#acafb8"/>} value={search} placeholder="搜索来源、关键词、网址、负责人或状态" aria-label="搜索外链" onChange={e=>{setSearch(e.target.value);setPage(1);}}/>
          <UiSelect aria-label="方向" options={options("全部方向",categories)} value={category} onChange={v=>{setCategory(v);setPage(1);}}/>
          {!freeReview&&<UiSelect aria-label="渠道" options={options("全部渠道",channels)} value={channel} onChange={v=>{setChannel(v);setPage(1);}}/>}
          {freeReview&&<UiSelect aria-label="目标范围" options={scopeOptions} value={scopeFilter} onChange={v=>{setScopeFilter(v);setPage(1);}}/>}
          {hasFilter&&<Button className={s.text} onClick={()=>reset()}>清除筛选</Button>}
        </div>
        {freeReview&&<div className={s.discovery} role="group" aria-label="发现方式">
          {(Object.keys(discoveryFilters) as (keyof typeof discoveryFilters)[]).map(key=>
            <Button key={key} aria-pressed={key===discovery} onClick={()=>{setDiscovery(key);setPage(1);}}>
              {discoveryFilters[key]} <b>{discoveryCounts[key]}</b>
            </Button>)}
        </div>}
        <div className={s.caption} ref={caption} tabIndex={-1}><span role="status">{tab==="cost"?month+" · ":""}{status&&statusLabels[status]+" · "}共 {filtered.length} 条
          {freeReview&&(!counts?" · 暂无选词依据":" · 符合范围的去重来源 "+counts.sourceCount+" 个 · 候选匹配 "+counts.wordCount+" 词")}
        </span><span>{data.storage==="local"?"本机独立台账":"Flatkey"} · 仅内部记录，不投稿、发信或付款</span></div>
        {tab==="visits"&&<p className={s.hint}>全部免费投稿 {submitted.length} 条 · 到期回访 {submitted.filter(i=>dueForVisit(i,today)).length} 条 · 待人工验收 {found.length} 条 · 已验收 {submitted.filter(i=>i.publication).length} 条</p>}
        {pagination.rows.length?<table className={freeReview?s.table+" "+s.reviewTable:s.table}>
          <thead><tr><th>来源 / 市场</th><th>{freeReview?"范围 / 原词 / 目标页":"方向 / 关键词"}</th><th>{freeReview?"投稿方式":"渠道"}</th><th>当前状态</th>
            <th>{freeReview?"审核周期":month.slice(5)+" 月费用"}</th><th>{freeReview?"规则核对日":"下次跟进"}</th><th>操作</th></tr></thead>
          <tbody>{pagination.rows.map(i=>{
            const cost=i.expenses.find(e=>e.month===month);
            const current = currentStatus(i);
            const flow = backlinkFlow(i,data.book.landingChecks?.[i.targetUrl]);
            const followUp=publisherFollowUp(i,flow,new Date());
            const reply=replyView(i);
            const quote=flow.bucket==="quote"?currentPrice(i,new Date()):undefined;
            const decision=data.performance?.quotes.find(q=>q.id===i.id&&q.quoteProof===quote?.proof);
            const quality=i.history.find(h=>h.quality?.sourceUrl===i.sourceUrl&&h.quality.target===i.targetUrl)?.quality;
            const href=competitorHref(i);
            const screening=i.profile?.screening;
            const priority=sourcePriority(i,data.scope);
            return <tr key={i.id}>
              <td><Button className={s.name} onClick={()=>show(i)}>{i.name}</Button><small>{markets[i.market]} · <SeoAnchor href={i.sourceUrl} target="_blank" rel="noopener noreferrer">{publisher(i.sourceUrl)} <ArrowUpRight size={12}/></SeoAnchor></small>
                <small dir="auto" title={i.sourceUrl}>{i.sourceUrl.split(/[?#]/)[0]}</small>
                <small>质量 {quality?quality.score+"/100":"待核"}</small>
                {freeReview&&<div className={s.origin}>{i.competitor?<SeoAnchor href={i.competitor.url} target="_blank" rel="noopener noreferrer" title={i.competitor.url}>
                  竞品反查 · 第 {i.competitor.position} 位 <ArrowUpRight size={12}/>
                </SeoAnchor>:"日常发现"}</div>}
                {freeReview&&screening&&<small className={s.screening}>{[
                  screening.industry&&screeningOptions.industry[screening.industry],
                  screening.type&&screeningOptions.type[screening.type],
                  screening.destination&&screeningOptions.destination[screening.destination],
                ].filter(Boolean).join(" · ")}</small>}
              </td>
              <td data-label={freeReview?"范围":"方向"}>{freeReview?<ScopeLabel item={i} scope={data.scope}/>:<>{categories[i.category]}<small dir="auto">{i.keyword}</small>
                <small title={i.targetUrl.split(/[?#]/)[0]}>{i.targetUrl.split(/[?#]/)[0]}</small>
                {href&&<SeoAnchor href={href}>{loopLabels.competitors} <ArrowUpRight size={12}/></SeoAnchor>}
                {cost&&isArticleQuote(i,cost)&&<small>{priority==="P0"?"P0 · 正文优先":priority==="P1"?"P1 · 其他核心":"暂缓核准"}</small>}</>}</td>
              <td data-label={freeReview?"投稿方式":"渠道"}>{freeReview&&i.profile?submissionMethods[i.profile.method]:channels[i.channel]}</td>
              <td data-label="当前状态"><Button className={s.badge} data-state={flow.bucket==="returned"?"bounced":current.key}
                aria-label={i.name+" · "+(flow.bucket?flowTabs[flow.bucket]:statusLabels[current.key])+" · 查看详情"}
                onClick={()=>show(i)}>{flow.bucket?flowTabs[flow.bucket]:statusLabels[current.key]}</Button>
                <small>{flow.step} · {flow.reason}</small>
                {followUp.lastAttempt&&<small>联系或投稿 {followUp.lastAttempt}</small>}
                {current.reason&&<small className={s.reason}>{current.reason}</small>}{i.owner&&<small>{i.owner}</small>}
                {reply&&<>
                  <small>{reply.kind} · {reply.date}</small>
                  <small dir="auto" title={reply.summary}>{reply.summary}</small>
                  {reply.terms&&<small title={reply.terms}>{copy.terms} · <bdi>{reply.terms}</bdi></small>}
                  {reply.quote&&!quote&&<small title={copy.noOrder}>{copy.quote} · {reply.quote} {reply.currency}</small>}
                </>}
                {quote&&<small title={quote.display.excerpt}>{copy.quote} · {quote.quote} ·
                  {decision?.decision==="decline"?"不建议跟进":decision?.decision==="pursue"?"值得跟进":"待补证"}</small>}
                <small>{flow.next}</small></td>
              {freeReview?<><td data-label="审核周期">{i.profile?.turnaround||"未披露"}</td><td data-label="规则核对日">{i.profile?.checkedAt||"待核"}</td></>:<>
                <td data-label="费用">{cost?<Button className={s.text} onClick={()=>show(i,true)}>{money(cost.amountCents+cost.extraCents)} · {cost.state==="pending"&&!isArticleQuote(i,cost)?"历史记录":costStages[cost.state]}</Button>:i.priceCents?<span>历史标价</span>:i.channel==="free"?"免费":"—"}</td>
                <td data-label="跟进" className={due(i)?s.overdue:""}>{followUp.nextCheck||"—"}</td></>}
              <td><Button className={s.text} aria-label={"查看 "+i.name} onClick={()=>show(i,tab==="cost"||tab==="todo"&&!flow.price&&i.stage!=="pending"&&!needsAcceptance(i))}>{needsAcceptance(i)&&tab!=="cost"?"验收":tab==="todo"||freeReview?"审核":"查看"}</Button></td>
            </tr>;
          })}</tbody>
        </table>:<div className={s.empty}>{!rows.length?"导入已整理的候选名单，或新增第一条外链来源。":hasFilter?"没有匹配的来源，请调整筛选条件。":tab==="cost"?"所选月份还没有报价。":"当前没有待处理记录。"}</div>}
        <SeoTablePagination pagination={pagination} onPage={changePage}/>
        </>}
      </section>
    </div>}
    <Drawer title={item?.name??(selected==="_new"?"新增来源":"来源详情")} open={!!selected} onClose={close} size={640} destroyOnHidden mask={{closable:!saving}} keyboard={!saving}>
      {alert}
      {loading && selected && <p className={s.hint} role="status">正在刷新台账，更新完成后可编辑。</p>}
      <fieldset disabled={loading} className={s.detailFrame}>
        {item&&data?<BacklinkDetail key={item.id} {...{data,item,month,save,saving,focusCost}}/>:selected==="_new"?<BacklinkEditor initial={initial} scope={data?.scope} save={save} saving={saving}/>:selected&&!loading?<p role="status">当前来源已不在台账中，请关闭后查看最新列表。</p>:null}
      </fieldset>
    </Drawer>
    <Modal open={!!file} onCancel={close} onOk={()=>file&&save({action:"import",...file})} title="导入外链候选" okButtonProps={{disabled:loading}} okText="确认导入" cancelText="取消" confirmLoading={saving}>
      {alert}<p>文件含 {file?.items.length} 条来源。将按发布方去重，跳过已有记录，保留审核、费用和历史。{file?.budget&&!book.budget?"月度参考 "+money(file.budget.referenceCents)+"，总上限 "+money(file.budget.ceilingCents)+"，首次导入后锁定。":""}</p>
      {file?.review&&<p className={s.hint}>新增来源将直接进入「免费待审」，由你逐条审核。导入和审核通过均不会对外投稿、发信或付款。</p>}
    </Modal>
  </main>;
}
