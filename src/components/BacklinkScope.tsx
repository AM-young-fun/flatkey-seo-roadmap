"use client";

import { useMemo, useState, type FormEvent } from "react";
import { Input } from "antd";
import { ArrowUpRight, Plus, Search } from "lucide-react";
import { classifyBacklink, inFocus, isTopTen, targetCategory, type BacklinkScopeData, type BacklinkTarget } from "@/lib/backlink-scope";
import { stages, type Backlink, type BacklinkResponse } from "@/lib/backlink-types";
import { seoToday } from "@/lib/seo-date-range";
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
  save:(change:Record<string,unknown>)=>Promise<void>;
  onShow: (item:Backlink)=>void;
  onCreate: (defaults:SourceDefaults)=>void;
};
type MatchedSource = { item:Backlink; eligible:boolean; reason:string };
const marketNames = { US:"英语 · 美国", ES:"西语 · 西班牙", BR:"葡语 · 巴西" };
const marketOptions = [
  { value:"main", label:"英语和西语" },
  { value:"", label:"全部语种" },
  ...Object.entries(marketNames).map(([value,label])=>({value,label})),
];
const groupNames = { core:"核心词", token:"Token 核心词", other:"其他核心词", top:"前十词", all:"全部目标" };
type Group = keyof typeof groupNames;
const coverageOptions = [
  { value:"", label:"全部来源状态" },
  { value:"focus", label:"当前建设范围" },
  { value:"missing", label:"缺匹配来源" },
  { value:"matched", label:"有匹配来源" },
  { value:"outside", label:"范围外仅查看" },
  { value:"unranked", label:"缺自然排名" },
];
export const scopeOptions = [
  { value:"", label:"全部目标范围" },
  { value:"eligible", label:"符合范围" },
  { value:"token", label:"Token 核心词" },
  { value:"core", label:"全部核心词" },
  { value:"top", label:"前十词" },
  { value:"outside", label:"范围外或待核" },
];

function referenceReason(t:BacklinkTarget) {
  if (t.market==="BR") return "葡语仅供参考";
  if (targetCategory(t)==="gpu") return "GPU 只备材料";
  if (!t.url) return "目标页待核";
  if (!t.token&&!isTopTen(t)) return "缺前十凭证";
  return "范围外";
}
function inGroup(t:BacklinkTarget, group:string) {
  switch (group) {
    case "token": return t.core && t.token;
    case "other": return t.core && !t.token;
    case "top": return isTopTen(t);
    case "core": return t.core;
    default: return true;
  }
}

export function scopeMatches(item:Backlink, scope:BacklinkScopeData|undefined, filter:string) {
  const {target,eligible}=classifyBacklink(item,scope);
  if (filter==="outside") return !eligible;
  if (filter==="eligible") return eligible;
  return !!target && inGroup(target,filter);
}

function TargetLink({url}:{url:string}) {
  return <SeoAnchor href={url} target="_blank" rel="noopener noreferrer" className={styles.targetLink}>
    {url.replace(/^https?:\/\//,"")} <ArrowUpRight size={12} aria-hidden="true"/>
  </SeoAnchor>;
}

export function ScopeLabel({item,scope}:{item:Backlink;scope?:BacklinkScopeData}) {
  const {label,language,eligible,reason}=classifyBacklink(item,scope);
  return <>
    <span className={styles.match+" "+(eligible?styles.inScope:styles.gap)}>{eligible?"符合范围":"范围外或待核"} · {language}</span>
    <span className={styles.reason}>{label}</span>
    <span className={styles.keyword}>{item.keyword}</span>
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
    const {target,eligible,reason}=classifyBacklink(item,scope);
    if (!target) continue;
    const key=targetKey(target);
    const matches=sources.get(key)??[];
    matches.push({item,eligible,reason});
    sources.set(key,matches);
  }
  return (scope?.targets??[]).map(target=>{
    const matched=sources.get(targetKey(target))??[];
    return {target,matched,focus:inFocus(target),covered:matched.some(m=>m.eligible)};
  });
}

function Keyword({target}:{target:BacklinkTarget}) {
  return <>
    <span className={styles.keyword} lang={target.language}>{target.keyword}</span>
    <div className={styles.tags}>
      {target.core&&<span data-type={target.token?"token":"core"}>{target.token?"Token 核心词":"其他核心词"}</span>}
      {isTopTen(target)&&<span data-type="rank">前十词</span>}
    </div>
    {target.basis&&<small className={styles.basis}>依据 · {target.basis}</small>}
  </>;
}

function Rank({target:t}:{target:BacklinkTarget}) {
  const date = t.checkedAt && Number.isFinite(Date.parse(t.checkedAt)) ? seoToday(new Date(t.checkedAt)) : undefined;
  return <>
    {t.position!=null?<span className={styles.rank}>第 {t.position} 位</span>:<span className={styles.gap}>未取得</span>}
    {date?<small title={"北京时间 · "+(t.period??"")}><time dateTime={t.checkedAt}>{date}</time></small>:t.position!=null&&<small>日期待核</small>}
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
    <p className={styles.note}>本次外链专项优先西班牙西语核心词，不改变全站正式词库。核心词与自然前十词可能重合。首页品牌曝光、泛词和 GPU 调研单独保留。</p>
    <Button className="ui-button" disabled={saving} onClick={()=>{reset();setOpen(true);}}><Plus size={15}/>添加西语核心词</Button>
  </div>;
  return <form className={styles.importer} onSubmit={submit}>
    <label htmlFor="spanish-core"><strong>添加西语核心词</strong></label>
    <p id="spanish-core-help" className={styles.note}>粘贴 JSON 数组，每批最多 25 条。每项填写西语原词 keyword、正式西语页 url、选词依据 basis 和西语推荐稿 sample。仅新增，同词不可覆盖。保存至内部外链台账，不会对外提交。</p>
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

export function BacklinkScope({data,onShow,onCreate,save,saving}:ScopeProps) {
  const [group,setGroup]=useState<Group>("core");
  const [market,setMarket]=useState("ES");
  const [coverage,setCoverage]=useState("");
  const [search,setSearch]=useState("");
  const [page,setPage]=useState(1);
  const {scope}=data;
  const entries=useMemo(()=>assignments(data),[data]);
  const query=search.trim().toLowerCase();
  const visible=entries.filter(({target:t,matched,covered,focus})=>{
    if (market==="main"?t.market==="BR":market&&t.market!==market) return false;
    if (coverage==="focus"&&!focus || coverage==="outside"&&focus || coverage==="unranked"&&t.position!=null) return false;
    if (coverage==="matched"&&(!focus||!covered) || coverage==="missing"&&(!focus||covered)) return false;
    return !query || [t.keyword,t.url,t.basis,...matched.map(m=>m.item.name)].join(" ").toLowerCase().includes(query);
  });
  const filtered=visible.filter(({target})=>inGroup(target,group));
  const focused=filtered.filter(entry=>entry.focus);
  const coveredCount=focused.filter(entry=>entry.covered).length;
  const pagination=seoTablePage(filtered,page);
  const active=!!search || market!=="ES" || group!=="core" || !!coverage;
  function reset() {
    setGroup("core");setMarket("ES");setCoverage("");setSearch("");setPage(1);
  }
  return <>
    {scope?.warning&&<p role="status" className={styles.warning}>{scope.warning}</p>}
    <div className={styles.scopeHeader}>
      <div className={styles.choices} role="group" aria-label="词类">
        {(Object.keys(groupNames) as Group[]).map(key=><Button key={key} aria-pressed={group===key} onClick={()=>{setGroup(key);setPage(1);}}>
          {groupNames[key]} <b>{visible.filter(({target})=>inGroup(target,key)).length}</b>
        </Button>)}
      </div>
      {scope?.period&&<span className={styles.period}>最近排名周期 {scope.period}</span>}
    </div>
    <SpanishCoreImport key={data.version} save={save} saving={saving} reset={reset}/>
    <div className={styles.tools}>
      <Input allowClear className={styles.search} prefix={<Search size={15} color="#79889e"/>} value={search}
        placeholder="搜索原词、目标网址或来源" aria-label="搜索目标词" onChange={e=>{setSearch(e.target.value);setPage(1);}}/>
      <UiSelect aria-label="语种和市场" options={marketOptions} value={market} onChange={v=>{setMarket(v);setPage(1);}}/>
      <UiSelect aria-label="来源缺口" options={coverageOptions} value={coverage} onChange={v=>{setCoverage(v);setPage(1);}}/>
      {active&&<Button className={s.text} onClick={reset}>恢复西语核心词</Button>}
    </div>
    <div className={styles.coverage}>
      <strong>共 {filtered.length} 项 · 范围内 {focused.length}</strong><span>有匹配来源 {coveredCount}</span>
      <span className={styles.gap}>缺匹配来源 {focused.length-coveredCount}</span>
      <span>仅统计范围内未关闭的来源，匹配不代表已获外链</span>
    </div>
    {pagination.rows.length?<table className={styles.targets} aria-label="外链目标词">
      <thead><tr><th>原词 / 词类 / 依据</th><th>语种 / 国家</th><th>自然排名</th><th>目标页 / 推荐稿</th><th>匹配来源</th><th>操作</th></tr></thead>
      <tbody>{pagination.rows.map(({target:t,matched,covered,focus})=><tr key={targetKey(t)}>
        <td><Keyword target={t}/></td>
        <td data-label="市场">{marketNames[t.market]}</td>
        <td data-label="自然排名"><Rank target={t}/></td>
        <td data-label="目标页">{t.url?<TargetLink url={t.url}/>:<span className={styles.gap}>缺正式目标页</span>}
          {t.sample&&<details className={styles.sample}>
            <summary>查看{marketNames[t.market].split(" · ")[0]}推荐稿</summary>
            <p lang={t.language}>{t.sample}</p>
            <small>供参考，需按渠道改写并审核。</small>
          </details>}
        </td>
        <td data-label="来源">
          {!focus?<span className={styles.period}>{referenceReason(t)}</span>:!covered&&<span className={styles.gap}>缺匹配来源</span>}
          <div className={styles.sources}>{matched.map(({item,eligible,reason})=><div key={item.id}>
            <Button className={s.text} onClick={()=>onShow(item)}>{item.name}</Button>
            <small>{eligible?stages[item.stage]:reason}</small>
          </div>)}</div>
        </td>
        <td>{focus&&t.url?<Button className={s.text} aria-label={"为 "+t.keyword+" 新增来源"}
          onClick={()=>onCreate({keyword:t.keyword,market:t.market,targetUrl:t.url,category:targetCategory(t),draft:t.sample})}>
          <Plus size={14}/>新增来源
        </Button>:<span className={styles.period}>仅查看</span>}</td>
      </tr>)}</tbody>
    </table>:<p className={s.empty}>{!scope?"暂无选词依据，暂时无法判断来源缺口。":!active?"暂未添加西语核心词，可在上方添加。":"没有符合此范围的目标，请调整筛选条件。"}</p>}
    <SeoTablePagination pagination={pagination} onPage={setPage}/>
  </>;
}
