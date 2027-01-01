"use client";

import { observationDay, observationStamp } from "@/lib/reporting-clock";
import { useId, useMemo, useRef, useState, type FormEvent } from "react";
import { Input } from "antd";
import { ArrowUpRight, ChevronDown, Plus, Search } from "lucide-react";
import { classifyBacklink, referenceIssue, inCoverage, paidPriority, landingIssue, isTopTwenty, targetCategory, type BacklinkScopeData, type BacklinkTarget } from "@/lib/backlink-scope";
import { stages, type Backlink, type BacklinkResponse } from "@/lib/backlink-types";
import { seoTablePage } from "@/lib/seo-table-page";
import { FeedbackButton as Button } from "./FeedbackButton";
import { SeoAnchor } from "./SeoAnchor";
import { SeoTablePagination } from "./SeoTablePagination";
import { UiSelect } from "./UiSelect";
import s from "./Backlinks.module.css";
import styles from "./BacklinkScope.module.css";

export type SourceDefaults = Pick<Backlink,"keyword"|"market"|"category"|"targetUrl"> & { draft?:string };
type ScopeProps = {
  data: BacklinkResponse;
  saving:boolean;
  refreshing?:boolean;
  save:(change:Record<string,unknown>)=>Promise<void>;
  onShow: (item:Backlink)=>void;
  onCreate: (defaults:SourceDefaults)=>void;
};
type MatchedSource = { item:Backlink; eligible:boolean; reason:string; related:boolean };
const marketNames = { US:"英语 · 美国", ES:"西语 · 西班牙", BR:"葡语 · 巴西", JP:"日语 · 日本" };
const groupNames = { all:"全部目标", core:"核心词", token:"Token 核心词", other:"其他核心词", top:"本站前20词", priority:"P0 正文询价优先", normal:"P1 其他核心" };
type Group = keyof typeof groupNames;
const coverageOptions = [
  { value:"", label:"全部范围与状态" },
  { value:"focus", label:"当前建设范围" },
  { value:"serp", label:"有自然前十回执" },
  { value:"noSerp", label:"缺自然前十回执" },
  { value:"missing", label:"尚无免费候选或上线" },
  { value:"matched", label:"有匹配免费候选" },
  { value:"live", label:"已验收上线" },
  { value:"noLive", label:"未验收上线" },
  { value:"hold", label:"只备材料或待复核" },
  { value:"outside", label:"范围外仅查看" },
  { value:"unranked", label:"缺自然排名" },
];
export const scopeOptions = [
  { value:"", label:"全部目标范围" },
  { value:"eligible", label:"符合范围" },
  { value:"token", label:"Token 核心词" },
  { value:"core", label:"全部核心词" },
  { value:"top", label:"本站前20词" },
  { value:"outside", label:"范围外或待核" },
];

function referenceReason(t:BacklinkTarget) {
  if (landingIssue(t)) return landingIssue(t);
  if (targetCategory(t)==="gpu") return "GPU 只备材料";
  if (!t.url) return "目标页待核";
  if (!t.core&&!t.categoryKeyword&&!t.brandKeyword&&!isTopTwenty(t)) return "缺前20凭证";
  return "范围外";
}
function inGroup(t:BacklinkTarget, group:string) {
  switch (group) {
    case "priority": return paidPriority(t)==="P0";
    case "normal": return paidPriority(t)==="P1";
    case "token": return t.core && t.token;
    case "other": return t.core && !t.token;
    case "top": return isTopTwenty(t);
    case "core": return t.core;
    default: return true;
  }
}

export function scopeMatches(item:Backlink, scope:BacklinkScopeData|undefined, filter:string) {
  const {targets,eligible}=classifyBacklink(item,scope);
  if (filter==="outside") return !eligible;
  if (filter==="eligible") return eligible;
  return targets.some(t=>inGroup(t,filter));
}

const normalize = (s:string)=>s.normalize("NFKC").trim().toLowerCase().replace(/\s+/g," ");
const wordKey = (t:BacklinkTarget)=>[t.market,normalize(t.keyword)].join("\n");
export function reviewCounts(items:Backlink[],scope:BacklinkScopeData) {
  const sources=new Set<string>();
  const words=new Set<string>();
  for (const item of items) {
    const {targets,eligible}=classifyBacklink(item,scope);
    if (!eligible) continue;
    sources.add(item.id);
    for (const t of targets) if (inCoverage(t)) words.add(wordKey(t));
  }
  return {sourceCount:sources.size,wordCount:words.size};
}

function TargetLink({url}:{url:string}) {
  if(!publicPage(url)) return <span className={styles.gap}>网址待核</span>;
  return <SeoAnchor href={url} title={url} target="_blank" rel="noopener noreferrer" className={styles.targetLink}>
    {url.replace(/^https?:\/\//,"")} <ArrowUpRight size={12} aria-hidden="true"/>
  </SeoAnchor>;
}

export function ScopeLabel({item,scope}:{item:Backlink;scope?:BacklinkScopeData}) {
  const {label,language,eligible,reason}=classifyBacklink(item,scope);
  return <>
    <span className={styles.match+" "+(eligible?styles.inScope:styles.gap)}>{eligible?"符合范围":"范围外或待核"} · {language}</span>
    <span className={styles.reason}>{label}</span>
    <span className={styles.keyword}>主词 · {item.keyword}</span>
    {!!item.relatedKeywords?.length&&<span className={styles.secondary}>关联词 · {item.relatedKeywords.join("、")}</span>}
    <TargetLink url={item.targetUrl}/>
    {!eligible&&<span className={styles.reason}>{reason}</span>}
  </>;
}

function targetKey(t:BacklinkTarget) {
  return [t.market,t.keyword,t.url].join("\n");
}

function assignments({scope,book}:BacklinkResponse) {
  const sources = new Map<string, MatchedSource[]>();
  for (const item of book.items) {
    if (item.stage==="closed") continue;
    const {targets,eligible,reason}=classifyBacklink(item,scope);
    for(const target of targets) {
      const key=targetKey(target);
      const matches=sources.get(key)??[];
      if(!matches.some(m=>m.item.id===item.id)) {
        matches.push({item,eligible,reason,related:normalize(target.keyword)!==normalize(item.keyword)});
        sources.set(key,matches);
      }
    }
  }
  return (scope?.targets??[]).map(target=>{
    const matched=sources.get(targetKey(target))??[];
    return {target,matched,serp:completeSerp(target,scope?.period),focus:inCoverage(target),
      live:matched.some(m=>m.item.market===target.market && m.item.stage==="live" && !!m.item.publication),
      covered:matched.some(m=>m.eligible && m.item.stage!=="live")};
  });
}

function Keyword({target}:{target:BacklinkTarget}) {
  return <>
    <span className={styles.keyword} lang={target.language}>{target.keyword}</span>
    <div className={styles.tags}>
      {paidPriority(target)&&<span data-type="paid">{paidPriority(target)==="P0"?"P0 正文询价优先":"P1 其他核心"}</span>}
      {targetCategory(target)==="gpu"&&<span>GPU 仅备料</span>}
      {target.previousRank&&<span>历史前20 · 待复核</span>}
      {target.core&&<span data-type={target.token?"token":"core"}>{target.token?"Token 核心词":"其他核心词"}</span>}
      {target.brandKeyword&&<span>品牌词</span>}
      {target.categoryKeyword&&<span>品类词</span>}
      {isTopTwenty(target)&&<span data-type="rank">本站前20词</span>}
    </div>
    {!target.landing&&<small className={styles.gap}>目标页尚未核验，暂停送审</small>}
    {target.landing&&<small className={landingIssue(target)?styles.gap:styles.basis}>
      {observationDay(target.landing.checkedAt)} · {landingIssue(target)?landingIssue(target)+"，暂停送审":"原页检查通过"}
    </small>}
    {target.basis&&<small className={styles.basis}>依据 · {target.basis}</small>}
  </>;
}

function publicPage(raw:string) {
  try {
    const url=new URL(raw);
    if ((url.protocol==="https:"||url.protocol==="http:")&&!url.username&&!url.password) return url;
  } catch { return undefined; }
}

function completeSerp(t:BacklinkTarget,period?:string) {
  const serp=t.serp;
  if (!serp?.period || (period&&period!==serp.period) || !serp.evidenceId || !Number.isFinite(Date.parse(serp.checkedAt)) ||
    !Array.isArray(serp.pages) || serp.pages.length!==10) return;
  const pages=[...serp.pages].sort((a,b)=>a.position-b.position);
  if (pages.some((page,i)=>page.position!==i+1||!publicPage(page.url))) return;
  return {...serp,pages};
}

type Entry = ReturnType<typeof assignments>[number];
type ResultPage = NonNullable<BacklinkTarget["serp"]>["pages"][number];

function isFlatkey(page:ResultPage) {
  return /(^|\.)flatkey\.ai\.?$/i.test(new URL(page.url).hostname);
}

function Comparison({page}:{page:ResultPage}) {
  const {comparison:c}=page;
  const [expanded,setExpanded]=useState(false);
  if(!c) return <span className={styles.gap}>待反查</span>;
  return <div>
    <strong>抽样 {c.sampled} 条 · 同页命中 {c.exact} 条 · 来源域 {c.domains} 个</strong>
    <small>核对日期 {Number.isFinite(Date.parse(c.checkedAt))?observationDay(c.checkedAt):"待核"}</small>
    {c.note&&<div className={styles.reason}>{c.note}</div>}
    {c.sources.length<c.exact&&<small className={styles.gap}>待补来源明细 {c.exact-c.sources.length} 条</small>}
    {c.sources.length>0&&<details className={styles.sample} onToggle={e=>setExpanded(e.currentTarget.open)}>
      <summary>查看引用明细（{c.sources.length} / {c.exact}）</summary>
      {expanded&&<ul className={styles.examples}>{c.sources.map((source,i)=>{
        const issue=referenceIssue(source,page.url,true);
        return <li key={i}>
        <TargetLink url={source.url}/>
        <div><span className={issue?styles.gap:styles.inScope}>{issue || (source.kind==="unknown"?"链接已核实，作者待核":"已现场核实")}</span>
          {" · "+(source.rel||"链接属性待核")+" · "+(source.anchor||"未取得锚文本")}</div>
        <small>核对日期 {observationDay(source.observedAt??c.checkedAt)}</small>
      </li>;})}</ul>}
    </details>}
  </div>;
}

function Results({entry,onShow}:{entry:Entry;onShow:ScopeProps["onShow"]}) {
  const {target,serp,matched}=entry;
  if(!serp) return null;
  const other=serp.pages.filter(p=>!isFlatkey(p));
  return <div className={styles.results}>
    <div className={styles.summary}>
      <strong>{target.keyword} · {marketNames[target.market]} · 自然前十</strong>
      <span>{serp.source === "google-free" ? "Google 免费补查" : "当期排名采集"} · <time dateTime={serp.checkedAt}>
        {observationStamp(serp.checkedAt)}
      </time>（洛杉矶时间） · 期次 {serp.period}</span>
      {serp.queryUrl && <SeoAnchor href={serp.queryUrl} target="_blank" rel="noopener noreferrer">打开原词搜索</SeoAnchor>}
      <span>站外 {other.length} 页 · 已反查 {other.filter(p=>p.comparison).length} 页</span>
    </div>
    <ol className={styles.resultList}>{serp.pages.map(p=>{
      const own=isFlatkey(p);
      const linked=matched.filter(({item})=>item.competitor?.url===p.url && item.competitor.checkedAt===serp.checkedAt &&
        item.competitor.position===p.position && item.competitor.period===serp.period &&
        normalize(item.competitor.keyword)===normalize(target.keyword));
      return <li key={p.position} className={styles.resultRow}>
        <span className={styles.place}>#{p.position}</span>
        <div>{own&&<span className={styles.own}>本站</span>}<TargetLink url={p.url}/></div>
        <div>
          {own?<span className={styles.period}>本站页面，跳过竞品反查</span>:<Comparison page={p}/>}
          {!own&&linked.map(({item})=><Button key={item.id} className={s.text} onClick={()=>onShow(item)}>台账来源 · {item.name}</Button>)}
        </div>
      </li>;
    })}</ol>
  </div>;
}

function Rank({target:t}:{target:BacklinkTarget}) {
  if (t.previousRank) return <small>上次第 {t.previousRank.position} 位 · {observationDay(t.previousRank.checkedAt)}，当前待核</small>;
  const date = t.checkedAt && Number.isFinite(Date.parse(t.checkedAt)) ? observationDay(t.checkedAt) : undefined;
  return <>
    {t.position!=null?<span className={styles.rank}>第 {t.position} 位</span>:<span className={styles.gap}>未取得</span>}
    {date?<small title={"洛杉矶时间 · "+(t.period??"")}><time dateTime={t.checkedAt}>{date}</time></small>:t.position!=null&&<small>日期待核</small>}
  </>;
}

function TargetRow({entry,onCreate,onShow,refreshing}:{entry:Entry}&Pick<ScopeProps,"onCreate"|"onShow"|"refreshing">) {
  const {target:t,matched,covered,focus,serp,live}=entry;
  const [open,setOpen]=useState(false);
  const id=useId();
  const external=serp?.pages.filter(p=>!isFlatkey(p));
  return <>
    <tr>
      <td><Keyword target={t}/></td>
      <td data-label="市场">{marketNames[t.market]}</td>
      <td data-label="本站排名"><Rank target={t}/>
        {serp?<Button className={s.text+" "+styles.expand} aria-expanded={open} aria-controls={open?id:undefined}
          aria-label={(open?"收起":"查看")+" "+t.keyword+" 自然前十"} onClick={()=>setOpen(!open)}>
          {open?"收起前十":"查看前十"}<ChevronDown size={14}/>
        </Button>:<small className={styles.noReceipt}>缺完整前十回执</small>}
        {serp?.source === "google-free" && <small>Google 免费补查 · {observationDay(serp.checkedAt)}</small>}
        {external&&<small>已反查 {external.filter(p=>p.comparison).length} / {external.length} 页</small>}
      </td>
      <td data-label="目标页">{t.url?<TargetLink url={t.url}/>:<span className={styles.gap}>缺正式目标页</span>}
        {t.sample&&<details className={styles.sample}>
          <summary>查看{marketNames[t.market].split(" · ")[0]}推荐稿</summary>
          <p lang={t.language}>{t.sample}</p>
          <small>供参考，需按渠道改写并审核。</small>
        </details>}
      </td>
      <td data-label="来源">
        {!focus?<span className={styles.period}>{referenceReason(t)}</span>:live?<span className={styles.inScope}>已验收上线</span>:!covered&&<span className={styles.gap}>暂无匹配免费候选</span>}
        <div className={styles.sources}>{matched.map(({item,eligible,reason,related})=><div key={item.id}>
          <Button className={s.text} onClick={()=>onShow(item)}>{item.name}</Button>
          <small>{item.competitor?"竞品反查":"日常发现"} · {related?"关联词":"主词"} · {eligible||item.publication?stages[item.stage]:reason}</small>
        </div>)}</div>
      </td>
      <td>{focus&&t.url&&!t.previousRank&&!landingIssue(t)?<Button disabled={refreshing} className={s.text} aria-label={"为 "+t.keyword+" 新增来源"}
        onClick={()=>onCreate({keyword:t.keyword,market:t.market,targetUrl:t.url,category:targetCategory(t),draft:t.sample})}>
        <Plus size={14}/>新增来源
      </Button>:<span className={styles.period}>仅查看</span>}</td>
    </tr>
    {open&&serp&&<tr className={styles.expanded}><td id={id} colSpan={6}><Results entry={entry} onShow={onShow}/></td></tr>}
  </>;
}

function SpanishCoreImport({save,saving,reset}:Pick<ScopeProps,"save"|"saving">&{reset:()=>void}) {
  const [open,setOpen]=useState(false);
  const [error,setError]=useState("");
  function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const value=new FormData(event.currentTarget).get("spanishCore");
    let items:unknown;
    try {
      items=JSON.parse(String(value));
    } catch {
      setError("JSON 格式有误，请检查方括号、逗号和双引号。");return;
    }
    if (!Array.isArray(items)||items.length<1||items.length>25) {
      setError("请粘贴含 1 至 25 条西语核心词的 JSON 数组。");return;
    }
    const fields=["keyword","url","basis","sample"];
    const invalid=items.findIndex(row=>!row||typeof row!=="object"||Object.keys(row).length!==fields.length||
      fields.some(key=>typeof row[key]!=="string"||!row[key].trim()));
    if (invalid!==-1) {
      setError("第 "+(invalid+1)+" 条应只包含 keyword、url、basis、sample 四个非空文本字段。");return;
    }
    setError("");
    void save({action:"addSpanishCore",items});
  }
  if (!open) return <div className={styles.addRow}>
    <p className={styles.note}>目标市场为美国、西班牙、巴西和日本。免费渠道先核实原词和目标页。无自助投稿入口时，仅向编辑询问单条正文链接费用，优先 Token 核心词与本站前十词。排除广告。GPU 只备料。排名换期保留原记录，历史名次不参与本期优先级。</p>
    <Button className="ui-button" disabled={saving} onClick={()=>{reset();setOpen(true);}}><Plus size={15}/>添加西语核心词</Button>
  </div>;
  return <form className={styles.importer} onSubmit={submit}>
    <label htmlFor="spanish-core"><strong>添加西语核心词</strong></label>
    <p id="spanish-core-help" className={styles.note}>粘贴 JSON 数组，每批最多 25 条。每项填写西语原词 keyword、正式西语页 url、选词依据 basis 和西语推荐稿 sample。支持西语费用词和已核实的网关品类词。原词重复时保留原绑定。</p>
    <Input.TextArea id="spanish-core" aria-label="西语核心词 JSON 数组" aria-describedby="spanish-core-help" name="spanishCore"
      placeholder='[{"keyword":"…","url":"…","basis":"…","sample":"…"}]' rows={6} spellCheck={false} autoComplete="off" required readOnly={saving}
      onChange={()=>setError("")}/>
    {error&&<p role="alert" className={s.error}>{error}</p>}
    <div className={s.actions}>
      <Button className="ui-button ui-button-primary" type="submit" pending={saving}>确认添加</Button>
      <Button className="ui-button" disabled={saving} onClick={()=>{setOpen(false);setError("");}}>取消</Button>
    </div>
  </form>;
}

export function BacklinkScope({data,onShow,onCreate,save,saving,refreshing}:ScopeProps) {
  const [group,setGroup]=useState<Group>("all");
  const [coverage,setCoverage]=useState("focus");
  const [search,setSearch]=useState("");
  const [page,setPage]=useState(1);
  const coverageSummary=useRef<HTMLDivElement>(null);
  function changePage(next: number) {
    setPage(next);
    coverageSummary.current?.focus({preventScroll:true});
    coverageSummary.current?.scrollIntoView({block:"start"});
  }
  const {scope}=data;
  const entries=useMemo(()=>assignments(data),[data]);
  const query=search.trim().toLowerCase();
  const visible=entries.filter(({target:t,matched,covered,focus,serp,live})=>{
    if (coverage==="focus"&&!focus || coverage==="outside"&&focus || coverage==="unranked"&&t.position!=null) return false;
    if (coverage==="serp"&&(!focus||!serp) || coverage==="noSerp"&&(!focus||serp)) return false;
    if (coverage==="matched"&&(!focus||!covered) || coverage==="missing"&&(!focus||covered||live)) return false;
    if (coverage==="live"&&(!focus||!live) || coverage==="noLive"&&(!focus||live)) return false;
    if (coverage==="hold"&&(!focus || !(t.previousRank || targetCategory(t)==="gpu" || landingIssue(t)))) return false;
    return !query || [t.keyword,t.url,t.basis,...matched.map(m=>m.item.name),...(serp?.pages.map(p=>p.url)??[])].join(" ").toLowerCase().includes(query);
  });
  const filtered=visible.filter(({target})=>inGroup(target,group));
  const focused=filtered.filter(entry=>entry.focus);
  const words=new Set(focused.map(e=>wordKey(e.target)));
  const coveredWords=new Set(focused.filter(e=>e.covered).map(e=>wordKey(e.target)));
  const withSerp=new Set(focused.filter(e=>e.serp).map(e=>wordKey(e.target)));
  const sources=new Set(focused.flatMap(e=>e.matched.filter(m=>m.eligible).map(m=>m.item.id)));
  const liveWords=new Set(focused.filter(e=>e.live).map(e=>wordKey(e.target)));
  const missing=[...words].filter(k=>!liveWords.has(k)&&!coveredWords.has(k)).length;
  const pagination=seoTablePage(filtered,page);
  const active=!!search || group!=="all" || coverage!=="focus";
  function reset() {
    setGroup("all");setCoverage("focus");setSearch("");setPage(1);
  }
  return <>
    {scope?.warning&&<p role="status" className={styles.warning}>{scope.warning}</p>}
    <div className={styles.scopeHeader}>
      <div className={styles.choices} role="group" aria-label="词类">
        {(Object.keys(groupNames) as Group[]).map(key=><Button key={key} aria-pressed={group===key} onClick={()=>{setGroup(key);setPage(1);}}>
          {groupNames[key]} <b>{new Set(visible.filter(({target})=>inGroup(target,key)).map(e=>wordKey(e.target))).size}</b>
        </Button>)}
      </div>
      {scope?.period&&<span className={styles.period}>最近排名周期 {scope.period}</span>}
    </div>
    <fieldset disabled={refreshing} className={s.detailFrame}>
      <SpanishCoreImport key={data.version} save={save} saving={saving} reset={()=>{reset();setGroup("core");setCoverage("");}}/>
    </fieldset>
    <div className={styles.tools}>
      <Input allowClear className={styles.search} prefix={<Search size={15} color="#acafb8"/>} value={search}
        placeholder="搜索原词、目标网址或来源" aria-label="搜索目标词" onChange={e=>{setSearch(e.target.value);setPage(1);}}/>
      <UiSelect aria-label="来源缺口" options={coverageOptions} value={coverage} onChange={v=>{setCoverage(v);setPage(1);}}/>
      {active&&<Button className={s.text} onClick={reset}>恢复默认范围</Button>}
    </div>
    <div className={styles.coverage} ref={coverageSummary} tabIndex={-1}>
      <strong>共 {filtered.length} 项 · 范围内 {words.size} 词</strong><span>匹配免费候选 {coveredWords.size} 词</span>
      <span className={styles.gap}>仍缺来源 {missing} 词</span>
      <span>匹配免费来源 {sources.size} 个</span><span>已验收上线 {liveWords.size} / {words.size} 词</span><span className={styles.gap}>缺完整前十 {words.size-withSerp.size} 词</span>
    </div>
    {pagination.rows.length?<table className={styles.targets} aria-label="外链目标词">
      <thead><tr><th>原词 / 词类 / 依据</th><th>语种 / 国家</th><th>本站排名</th><th>目标页 / 推荐稿</th><th>匹配来源</th><th>操作</th></tr></thead>
      <tbody>{pagination.rows.map(entry=><TargetRow key={targetKey(entry.target)} {...{entry,onCreate,onShow,refreshing}}/>)}</tbody>
    </table>:<p className={s.empty}>{!scope?"暂无选词依据，暂时无法判断来源缺口。":"没有符合此范围的目标，请调整筛选条件。"}</p>}
    <SeoTablePagination pagination={pagination} onPage={changePage}/>
  </>;
}
