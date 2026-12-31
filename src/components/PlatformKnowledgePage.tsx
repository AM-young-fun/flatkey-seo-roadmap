"use client";

import { observationDay, observationStamp } from "@/lib/reporting-clock";
import { Fragment, useMemo, useState, type ReactNode } from "react";
import { mergeWindows, type MergeWindow } from "@/lib/merge-observations";
import { MergeComparison } from "./MergeComparison";
import { DailySeoWorkItems } from "./DailySeoWorkItems";
import { useSeoRead } from "./useSeoAnalytics";
import { lifecycleLists } from "@/lib/retirement-view";
import { SeoAnchor } from "./SeoAnchor";
import { brandTerms } from "@/lib/brand-terms";
import { competitorDirectory, competitorLinks, competitorQuery, competitorResearch, matchingCompetitors } from "@/lib/competitor-view";
import { libraryDirectory, librarySites } from "@/lib/keyword-library-sites";
import { ResearchTaskLink } from "./ResearchTaskLink";
import Link from "@/components/AppLink";
import { PageHeader } from "./PageHeader";
import { UiSelect } from "./UiSelect";
import { loopLabels as labels } from "@/lib/loop-labels";
import type { MarketSearchDay, MarketSearchReport } from "../../scripts/lib/gsc-market-pages.cjs";
import type { PlatformKind, PlatformPanel } from "@/lib/platform-snapshot";
import s from "./PlatformKnowledgePage.module.css";

type Row = Record<string, unknown>;
const row = (value: unknown): Row => value && typeof value === "object" && !Array.isArray(value) ? value as Row : {};
const rows = (value: unknown): Row[] => Array.isArray(value) ? value.map(row) : [];
const value = (item: unknown, fallback = "—") => typeof item === "string" && item ? item : fallback;
const number = (item: unknown) => typeof item === "number" && Number.isFinite(item) ? item.toLocaleString("en-US") : "—";
const strings = (item: unknown) => Array.isArray(item) ? item.filter((x): x is string => typeof x === "string") : [];
const statusLabel = (item: unknown) => ({ paused:"已暂停", drift:"配置待核", protected: "已保护", protect: "保留", rewrite: "重写", merge: "合并", "301": "301 跳转", "410": "410 退役", optimize: "优化", redirect: "301 跳转", pending: "待核", hold: "暂缓", planned: "已规划", eligible: "符合条件", verified: "已核验", complete: "已完成", collecting: "采集中", partial: "部分完成", blocked: "已阻塞", missing: "缺失", unknown: "未知", upcoming: "待开始" } as Record<string, string>)[typeof item === "string" ? item : ""] || value(item);

function Card({ title, children }: { title: string; children: ReactNode }) {
  return <section className={s.card}><h2>{title}</h2>{children}</section>;
}
function Metrics({ data, items }: { data: Row; items: [string, string][] }) {
  return <div className={s.metrics}>{items.map(([label, key]) => <div className={s.metric} key={key}><b>{number(data[key])}</b><span>{label}</span></div>)}</div>;
}
type Context = { site: string; country: string; q: string; tab: string; planWeek?: string; record?: string };
const flatkey = "flatkey.ai";

function External({ url, children }: { url: unknown; children?: ReactNode }) {
  const href = value(url, "");
  if (!/^https?:\/\/[^\s/@]+(?:\/|$)/i.test(href)) return <span>{children || "—"}</span>;
  return <SeoAnchor href={href} target="_blank" rel="noreferrer">{children || href}</SeoAnchor>;
}

function Records({ list, render }: { list: Row[]; render: (item: Row, index: number) => ReactNode }) {
  const [page, change] = useState(0);
  const count = Math.ceil(list.length / 20);
  const current = Math.max(0, Math.min(count - 1, page));
  if (!list.length) return <p className={s.empty}>当前条件下没有可核对的记录。</p>;
  return <>
    <div className={s.row}>
      <span className={s.note}>共 {number(list.length)} 条 · 第 {current + 1} / {count} 页</span>
      <div className={s.tabs}>
        <button className={s.button} disabled={!current} onClick={() => change(current - 1)}>上一页</button>
        <button className={s.button} disabled={current + 1 >= count} onClick={() => change(current + 1)}>下一页</button>
      </div>
    </div>
    {list.slice(current * 20, current * 20 + 20).map(render)}
  </>;
}

function SiteTabs({ sites, site, change }: { sites: Row[]; site: string; change: (next: string) => void }) {
  return <div className={s.tabs}>{sites.map(item => {
    const name = value(item.siteDomain);
    return <button className={site === name ? s.tabActive : s.tab} aria-pressed={site === name}
      key={name} onClick={() => change(name)}>{name}</button>;
  })}</div>;
}

export function weeklyPeerChange(input: unknown) {
  const weekly = row(input);
  if (!weekly.from || !weekly.to) return "暂无可比上期";
  const coverage = weekly.added == null || weekly.noLongerListed == null
    ? "目录范围不可比"
    : "新增 " + number(weekly.added) + " · 不再列出 " + number(weekly.noLongerListed);
  const changes = typeof weekly.compared === "number" && weekly.compared > 0
    ? "对照 " + number(weekly.compared) + " 页 · 标题或结构变化 " + number(weekly.changed) + " · 仅检测到文件变化 " + number(weekly.digestOnly)
    : "暂无可比页面";
  return coverage + " · " + changes;
}

const gapLabels: Record<string,string> = {
  "difficulty":"关键词难度","body-evidence":"正文证据","volume":"搜索量","first-five":"前五分析","organic":"自然前十",
  "topic":"话题","keyword-id":"关键词编号","business-value":"业务价值","intent":"搜索意图","target":"目标页",
  "query-evidence":"原词依据","gsc-query-page":"原词与命中页","competitor-samples":"竞品样本","safety-review":"安全审核","verbatim-query":"搜索原词","query-language":"原词语种","target-page":"目标页","local-market-proof":"当地市场证据",
  "independent-intent-and-overlap":"独立意图与重复核查","factual-review":"事实复核","fixed-source-and-local-demand":"固定选题来源与本地需求","review-overlap":"重合复核",
  "ga4-page-registrations":"落地页注册归因","market-ga4":"分国家流量","market-gsc":"分国家搜索","market-pages":"分国家页面",
  "observations":"上线效果与收录","orders":"制作与重写","launches":"模型与工具机会","opportunities":"外链新机会","followups":"外链跟进",
  "unclosed-runs":"未结束的任务","meeting-confirmation":"周会确认","handoff":"任务交接","latest-page-review":"近期页面复核",
  "regression-review":"回归核验","90-day-persistence":"90 天持续表现","non-ad-referrals":"非广告引荐","monthly-activation":"月度激活",
  "mature-paid-or-qualified-inquiry":"已过观察期的付费或有效咨询","monthly-cost":"月度成本","experiment-controls":"实验对照",
  "monthly-keyword-pair":"两期关键词对照","monthly-production-and-review-history":"月度制作与审核历史",
};
function WorkflowEvidence({ data }: {data: PlatformPanel}) {
  const reform=row(data.reform), intake=row(reform.intake), review=row(reform.strategy);
  if(!reform.day) return <p className={s.empty}>未收到当前排期的复核记录。</p>;
  return <>
    <Card title="研究与制作">
      <Metrics data={intake} items={[["正式名额","slots"],["已对上原单","sourceBound"],["可先复核","reviewOnly"],["可再核排期","readyForAgendaRecheck"],["运行待对账","unresolved"]]}/>
      <p className={s.note}>GSC · {value(intake.gscStart)} 至 {value(intake.gscEnd)} · 研究和审核不会自动发布。</p>
      <details className={s.details}><summary>查看证据缺口</summary>
        <div className={s.chips}>{Object.entries(row(intake.gaps)).map(([key,n])=><span key={key}>{gapLabels[key] || key} · {number(n)}</span>)}</div>
      </details>
    </Card>
    <Card title="增长复盘与待确认项">
      {["weekly","monthly"].map((period,i)=>{
        const ranges=rows(review[period+"Periods"]);
        return <details key={period} className={s.details}>
          <summary>{i?"月度变化":"周度变化"} · {ranges.map(r=>value(r.start)+" 至 "+value(r.end)).join(" → ") || "无可比日期"}</summary>
          <Metrics data={row(review[period])} items={[["会话变化","totalSessions"],["自然会话变化","organicSessions"],["注册变化","totalRegistrations"],["自然注册变化","organicRegistrations"]]}/>
        </details>;
      })}
      <div className={s.chips}><span>周会 · {review.meeting==="unconfirmed"?"尚未确认":statusLabel(review.meeting)}</span>
        <span>调研 {number(review.researchCount)}</span><span>建议 {number(review.proposalCount)}</span></div>
      {!!strings(review.gaps).length&&<details className={s.details}><summary>待补证据 · {strings(review.gaps).length}</summary><p>{strings(review.gaps).map(key=>gapLabels[key] || key).join(" / ")}</p></details>}
    </Card>
  </>;
}

export function Competitors({ data, initial, update }: { data: PlatformPanel; initial: Context; update?:(v:Partial<Context>)=>void }) {
  const [scope,setScope]=useState(initial);
  const sites=libraryDirectory(null);
  const scoped=data.kind==="competitors" || rows(data.research).some(m=>sites.some(site=>m.siteDomain===site));
  const site=scoped?scope.site:"";
  const {q,country}=scope;
  const { peers, countries } = useMemo(() => competitorDirectory(data,site), [data,site]);
  const research=useMemo(()=>competitorResearch(data,scope),[data,scope]);
  const links=competitorLinks({...scope,site},!!scope.record || research.some(r=>r.query===q));
  function change(next:Partial<Context>) {
    const changed={...scope,...next,record:""};
    setScope(changed);
    update?.(changed);
  }
  const visible = matchingCompetitors(peers, q, country);
  const samples = visible.reduce((count, peer) => count + peer.samples.size, 0);
  return <div className={s.stack}>
    {scoped && <div className={s.tabs}>{["",...sites].map(domain=>
      <button type="button" key={domain} className={site===domain?s.tabActive:s.tab} aria-pressed={site===domain}
        onClick={()=>change({site:domain,q:"",country:""})}>{domain?librarySites[domain as keyof typeof librarySites]:labels.all}</button>)}</div>}
    <Metrics data={{sites:visible.length, samples}} items={[["竞品站点", "sites"], ["公开样本页", "samples"]]}/>
    <Card title="竞品公开样本">
      <div className={s.toolbar}>
        <input type="search" aria-label="搜索竞品" placeholder="竞品名称、域名、标题或关键词" value={q}
          onChange={e => change({q:e.target.value})}/>
        <UiSelect aria-label="关键词市场" value={country} onChange={country=>change({country})}
          options={[{value:"",label:"所有国家"}, ...[...new Set([...countries,country])].filter(Boolean).map(name=>({value:name,label:name}))]}/>
        <button onClick={() => change({q:"",country:""})}>重置</button>
      </div>
      {links.library && <div className={s.chips}>
        <Link href={links.library} prefetch={false}>总词库</Link>
        {links.topics && <Link href={links.topics} prefetch={false}>查看 TopicMap</Link>}
        {links.plan && <Link href={links.plan} prefetch={false}>{labels.plan}</Link>}
        {links.backlinks && <Link href={links.backlinks} prefetch={false}>外链库</Link>}
      </div>}
      {!!research.length && <details className={s.details}>
        <summary>{labels.query} · {number(research.length)}</summary>
        <Records key={JSON.stringify([site,country,q])} list={research} render={(item,i)=>{
          const query=value(item.query,""), country=value(item.country,"");
          const href=competitorLinks({site,q:query,country,planWeek:scope.planWeek}).library;
          return <div key={i} className={s.sample}>
            <div className={s.chips}>{href&&<Link dir="auto" href={href} prefetch={false}>{query}</Link>}
              <span>{country} · {item.language==="unknown"?"语种待核":value(item.language,"语种待核")}</span></div>
            {item.reviewedAt?<span>{labels.sourceDate} {value(item.reviewedAt)}</span>:null}
            {item.page?<External url={item.page}/>:<span>{labels.destination} · {labels.gap}</span>}
            {item.task?<ResearchTaskLink id={value(item.task)} planWeek={scope.planWeek}/>:null}
          </div>;
        }}/>
      </details>}
      {!visible.length && <p className={s.empty}>当前条件下没有匹配的竞品。</p>}
      <div className={s.competitorGrid}>{visible.map(peer => {
        const pages = [...peer.samples.values()];
        const types = new Map<string, number>();
        for (const page of pages) {
          const type = value(page.type, "");
          if (type) types.set(type, (types.get(type) ?? 0) + 1);
        }
        const weekly = peer.weekly;
        return <article key={peer.host} className={s.competitor}>
          <div className={s.row}><h3>{peer.name}</h3><span>样本 {number(pages.length)}</span></div>
          {peer.host !== peer.name && <small>{peer.host}</small>}
          <div className={s.chips}>{[...types].map(([type,n]) => <span key={type}>{type} {number(n)}</span>)}</div>
          {weekly && <details className={s.sample}>
            <summary>竞品周度对照 · {observationDay(value(weekly.checkedAt))}{weekly.scopePartial===true?" · 覆盖不全":""}</summary>
            <p>{weeklyPeerChange(weekly.weekly)}</p>
          </details>}
          {pages.map(p => <details key={value(p.url)} className={s.sample}>
            <summary>{value(p.title, value(p.url))}</summary>
            <External url={p.url}/><span>{value(p.type)} · {observationDay(value(p.checkedAt))}</span>
            <p>{strings(p.headings).join(" / ") || value(p.angle, "")}</p>
          </details>)}
        </article>;
      })}</div>
      <p className={s.note}>公开样本只说明页面结构和内容。流量、排名和外链以各自的核验记录为准。</p>
    </Card>
  </div>;
}

function Queue({ workflow }: { workflow: Row }) {
  const tasks = rows(row(workflow.queue).rows);
  const [q,setQ] = useState(""), [group,choose] = useState("");
  const modules: Record<string,string> = {delivery:"内容交付",library:"总词库",models:"模型"};
  const visible = tasks.filter(t => (!group || group === t.module) && JSON.stringify(t).toLowerCase().includes(q.toLowerCase()));
  const meeting = row(workflow.meeting);
  return <Card title="原任务与周计划">
    <p>预编排 {value(meeting.preparationDate)} · 更新 {value(meeting.refreshDate)} · 版本 {number(meeting.version)} · {meeting.lock === "unconfirmed" ? "尚未确认锁版" : statusLabel(meeting.lock)}</p>
    <div className={s.toolbar}>
      <input aria-label="搜索内部任务" placeholder="原单、任务编号或目标页" value={q} onChange={e=>setQ(e.target.value)}/>
      <UiSelect aria-label="所属模块" value={group} onChange={choose}
        options={[{value:"",label:"全部模块"},...Object.entries(modules).map(([id,name])=>
          ({value:id,label:name+" · "+tasks.filter(t=>t.module===id).length}))]}/>
    </div>
    <Records list={visible} key={JSON.stringify([q,group])} render={t=><div key={value(t.taskId)} className={s.tableRow}>
      <Link href={"/work/" + encodeURIComponent(value(t.taskId))}>{value(t.taskId)}</Link>
      <span>{modules[value(t.module)] || value(t.module)} · {statusLabel(t.status)}</span>
      <span>{observationDay(value(t.dueAt))}</span>
      <div><External url={t.pageUrl}/>{strings(t.sourceTaskIds).map(id=><p key={id}>{id}</p>)}</div>
    </div>}/>
  </Card>;
}
function RuleGaps({ rule }: {rule: Row}) {
  const legacy = strings(rule.gaps);
  const grouped = rows(rule.gaps).filter(g => typeof g.scope === "string" && strings(g.dates).length);
  if (!legacy.length && !grouped.length) return null;
  return <div className={s.gapList}>
    <b>证据待补</b>
    {legacy.map((gap,i) => <small key={"text-" + i}>{gap}</small>)}
    {rule.id === "ga4-page-registrations" && !!grouped.length && <b>落地页主机名尚未核实，注册事件的主机名无法证明首次落地页</b>}
    {grouped.map((gap,i) => <small key={i}>
      <b>{value(gap.scope)}</b> · {strings(gap.dates).join(" / ")}
    </small>)}
  </div>;
}

type PagePair = "site" | "officialByPage" | "pageView";
const marketColumns = ["市场","页面行数","站点图表点击/展示","归档按页面点击/展示","页面明细点击/展示","点击/展示均一致天数"];
function MarketCells({ label, items, daily = false }: {label:string; items:MarketSearchDay[]; daily?:boolean}) {
  const sums = (key:PagePair) => [0,1].map(i => number(items.reduce((sum,d) => sum+d[key][i],0))).join(" / ");
  const covered = items.filter(d => d.pageView.every((v,i) => v === d.officialByPage[i])).length;
  return <tr>
    <td data-label={daily ? "日期" : marketColumns[0]}><b>{label}</b></td>
    <td data-label={marketColumns[1]}>{number(items.reduce((n,d) => n+d.visibleRows,0))}</td>
    <td data-label={marketColumns[2]}>{sums("site")}</td>
    <td data-label={marketColumns[3]}>{sums("officialByPage")}</td>
    <td data-label={marketColumns[4]}>{sums("pageView")}</td>
    <td data-label={daily ? "处理状态" : marketColumns[5]}>
      {daily ? statusLabel(covered ? "verified" : "partial") : covered + " / " + items.length}
    </td>
  </tr>;
}
function SearchMarkets({report}: {report:MarketSearchReport}) {
  const list = ["US","ES","BR","JP"];
  const [market,select] = useState("US");
  const days = (country:string) => report.days.filter(day=>day.market===country).sort((a,b)=>a.date.localeCompare(b.date));
  const style = s.linkTable + " " + s.marketSearch;
  return <Card title="Flatkey GSC 七天数据">
    <p className={s.note}>{report.start} 至 {report.end} · America/Los_Angeles · {report.type}</p>
    <table className={style}>
      <thead><tr>{marketColumns.map(h=><th key={h} scope="col">{h}</th>)}</tr></thead>
      <tbody>{list.map(m=><MarketCells key={m} label={m} items={days(m)}/>)}</tbody>
    </table>
    <p className={s.note}>站点图表点击/展示与其余两列口径不同，不参与比较。页面覆盖仅比较归档按页面合计与页面明细合计，明细缺失不计为零。页面行数按天累计，同一网址两天记两行。</p>
    <details className={s.details}>
      <summary>展开每日数据</summary>
      <div className={s.toolbar}>
        <UiSelect aria-label="市场" value={market} onChange={select} options={list.map(m=>({value:m,label:m}))}/>
      </div>
      <table className={style}>
        <thead><tr>{["日期",...marketColumns.slice(1,-1),"处理状态"].map(h=><th key={h} scope="col">{h}</th>)}</tr></thead>
        <tbody>{days(market).map(d=><MarketCells key={d.date} label={d.date} items={[d]} daily/>)}</tbody>
      </table>
      <details className={s.note}><summary>日期与来源说明</summary>数据来源 Google Search Console 当前显示数据与此前归档的按页面合计 · {report.verifiedAt}</details>
    </details>
  </Card>;
}

const ctrStages = {
  discovered:"待查前十正文",optimize_original:"沿原网址优化",revise:"退回修改",
  passed:"独立审稿通过",ready_for_original_release:"待原单发布前核验",
} as const;
const ctrDecisions = {
  optimize_original:"建议优化原页",linked_different_intent:"不同意图 · 关联历史单",
  new_intent_task:"不同意图 · 待核新任务",preserve:"保留原页",
} as const;
type CtrView = NonNullable<PlatformPanel["ctr"]>;
type CtrReview = NonNullable<CtrView["reviews"]>[number];
const ctrMatches=(values:string[],term:string)=>values.some(v=>v.toLowerCase().includes(term.trim().toLowerCase()));
function ResearchResults({reviews}:{reviews:CtrReview[]}) {
  const [decision,select]=useState(""),[term,search]=useState("");
  const kinds=Object.entries(ctrDecisions).map(([id,label])=>({value:id,label,count:reviews.filter(x=>x.decision===id).length}))
    .filter(r=>r.count);
  const visible=reviews.filter(x=>(!decision||decision===x.decision)&&ctrMatches([
    x.id,x.country,x.url,x.query,x.leadingQuery,x.relatedId||"",x.finding||"",x.next||"",...x.domains,
  ],term));
  const labels=["实际研究词与页面","该词可见数据","判断依据","处理方案与原单"];
  return <div className={s.ctrReview}>
    <h3>前十结果分析</h3>
    <p className={s.note}>已核对 {reviews.length} 个页面。{kinds.map(x=>x.label+" "+x.count).join(" · ")}。分析结论不计入交付。</p>
    <p className={s.note}>数据只对应实际研究词和该页面。少量展示可以提示内容问题，无法单独解释整页点击率。</p>
    <div className={s.toolbar}>
      <input aria-label="搜索分析结果" placeholder="研究词、页面、域名或原单" value={term} onChange={e=>search(e.target.value)}/>
      <UiSelect aria-label="分析结论" value={decision} onChange={select} options={[{value:"",label:"全部结论"},...kinds]}/>
      <span aria-live="polite">显示 {visible.length} / {reviews.length}</span>
    </div>
    {!visible.length?<p className={s.empty}>没有符合条件的分析记录。</p>:
      <table className={s.linkTable+" "+s.reviewTable}>
        <thead><tr>{labels.map(label=><th key={label} scope="col">{label}</th>)}</tr></thead>
        <tbody>{visible.map(x=><tr key={x.id}>
          <td data-label={labels[0]}><div><b>{x.query}</b><small>{x.country} · 原词 {x.queryLanguage==="unknown"?"待核":x.queryLanguage} · 页面 {x.language}</small>
            <External url={x.url}/>{x.leadingQuery!==x.query&&<small>队列主词另为 {x.leadingQuery}</small>}
          </div></td>
          <td data-label={labels[1]}><div>{number(x.clicks)} 点击 / {number(x.impressions)} 展示
            <small>点击率 {(100*x.clicks/x.impressions).toFixed(2)}%</small><small>平均排名 {x.position.toFixed(2)}</small>
            <small>可见 {x.days} / 28 天</small></div></td>
          <td data-label={labels[2]}><div>{x.finding||"前十结果已核对，分析摘要待核。"}
            <details><summary>查看前十来源</summary><small>Google · {x.device==="desktop"?"桌面":"手机"} · {x.country} · {observationStamp(x.searchedAt)} 洛杉矶时间</small>
              <ol>{x.domains.map((v,i)=><li key={i}>{v}</li>)}</ol>
            </details></div></td>
          <td data-label={labels[3]}><div><b>{ctrDecisions[x.decision]}</b>
            {x.next&&<p>{x.next}</p>}{x.relatedId&&<small>{x.decision==="new_intent_task"?"候选编号":"历史原单"} {x.relatedId}</small>}
            <small>{x.mode==="manual"?"手动核查":"日常核查"} · {observationStamp(x.checkedAt)} 洛杉矶时间</small>
          </div></td>
        </tr>)}</tbody>
      </table>}
  </div>;
}
function CtrDetails({report:r}:{report:NonNullable<PlatformPanel["ctr"]>}) {
  const [filter,choose]=useState(""), [term,search]=useState("");
  const visible=r.rows.filter(x=>(!filter || x.country===filter) && ctrMatches([x.url,x.query,x.id,...x.tasks],term));
  const reviewed=new Map(r.reviews?.map(x=>[x.id,x]));
  const labels=["原词与落点","市场与语种","点击 / 展示","点击率与均位","处理状态与原单"];
  return <Card title="高展示低点击 · 优先优化">
    <details className={s.note}><summary>{r.start} 至 {r.end} · 美国太平洋时间</summary>{r.day} · {r.mode==="manual"?"手动复核":"日常采集"}</details>
    <div className={s.metrics}>{[
      ["发现网址",number(r.pages)],["发现原词",number(r.queries)],["可研究网址",number(r.eligible)],
      ["已交付 / 日目标",number(r.delivered)+" / "+r.target],["还需交付",number(Math.max(0,r.target-r.delivered))],
    ].map(([label,value])=><div key={label} className={s.metric}><b>{value}</b><span>{label}</span></div>)}</div>
    <p className={s.note}>以下为优先核查的原词与页面组合。点击、展示和平均排名仅统计该市场的可见行。候选、审稿通过和正式交付分别计数。原网址发布并读回后才计入增量，不占常规名额。</p>
    {r.rows.length>0 && <div className={s.toolbar}>
      <input aria-label="搜索优先优化" placeholder="原词、网址或复查单号" value={term} onChange={e=>search(e.target.value)}/>
      <UiSelect aria-label="优化市场" value={filter} onChange={choose}
        options={[{label:"全部市场",value:""},...Array.from(new Set(r.rows.map(x=>x.country))).map(value=>({value,label:value}))]}/>
      <span>显示 {visible.length} / {r.rows.length}</span>
    </div>}
    {!visible.length?<p className={s.empty}>{r.rows.length?"未找到匹配的优先项。":r.delivered>=r.target?"本日增量目标已核验。":"暂无证据充分的候选，保留交付缺口。"}</p>:
    <table className={s.linkTable+" "+s.ctr}>
      <thead><tr>{labels.map(v=><th key={v} scope="col">{v}</th>)}</tr></thead>
      <tbody>{visible.map(x=><tr key={x.id}>
        <td data-label={labels[0]}><div><b>{x.query}</b><small><External url={x.url}/></small>
          {x.otherPages>0 && <small>另有 {x.otherPages} 个落点，核对同站竞争</small>}</div></td>
        <td data-label={labels[1]}><div>{x.country} · 页面 {x.language}<small>原词 {x.queryLanguage==="unknown"?"待核":x.queryLanguage}</small></div></td>
        <td data-label={labels[2]}><div>{number(x.clicks)} / {number(x.impressions)}<small>可见 {x.days} / 28 天</small></div></td>
        <td data-label={labels[3]}><div>{(100*x.clicks/x.impressions).toFixed(2)}%<small>均位 {x.position.toFixed(2)}</small></div></td>
        <td data-label={labels[4]}><div>{ctrStages[x.state]}{x.score!==null && <small>独审 {x.score} / 100</small>}
          {reviewed.has(x.id)&&reviewed.get(x.id)?.query!==x.query&&<small>另有研究词 {reviewed.get(x.id)?.query}，本词待核</small>}
          {!x.tasks.length?<small>未关联，先查重</small>:<details><summary>{x.tasks.length} 张复查单</summary>
            {x.tasks.map(id=><small key={id}>{id}</small>)}</details>}</div></td>
      </tr>)}</tbody>
    </table>}
    {!!r.reviews?.length&&<ResearchResults reviews={r.reviews}/>}
  </Card>;
}

const perfActions = {
  retry:"重新采集", lcp:"加快主内容加载", fcp:"提前首屏绘制", inp:"缩短交互延迟", cls:"固定内容尺寸",
  tbt:"减少主线程阻塞", images:"压缩并适配图片", blocking:"减少阻塞渲染的资源", scripts:"减少脚本开销",
  cache:"核查缓存策略", response:"缩短首字节时间", review:"复测性能变化",
} as const;
const speedSections:Record<string,string>={compute:"GPU",models:"模型",prompts:"Prompt",docs:"文档",compare:"对比",
  blog:"博客",pricing:"定价",tools:"工具",other:"其他"};
const speedState={ok:"已测",held:"地址待核",retest:"待复测",stale:"报告过期",missing:"缺少报告",failed:"检测失败"};
function PendingPages({report}:{report:NonNullable<PlatformPanel["siteSpeed"]>}) {
  const [query,setQuery]=useState(""),[filter,setFilter]=useState(""),[page,setPage]=useState(0);
  const list=report.missing.filter(r=>r.path.toLowerCase().includes(query.trim().toLowerCase())&&
    (!filter||r.mobile===filter||r.desktop===filter));
  const limit=12, pages=Math.ceil(list.length/limit),current=Math.min(page,Math.max(0,pages-1));
  if(!report.pending)return null;
  return <details className={s.details}>
    <summary>待核对或复测的页面 · {number(report.pending)}</summary>
    {report.pending>report.missing.length&&<p className={s.note}>这里只列出可安全展示的公开路径，最多 5,000 条。另有 {number(report.pending-report.missing.length)} 条未列出。</p>}
    {report.missing.length>0&&<>
      <div className={s.toolbar}>
        <input type="search" aria-label="搜索待核对的路径" placeholder="搜索页面路径" value={query} onChange={e=>{setQuery(e.target.value);setPage(0);}}/>
        <UiSelect aria-label="按设备状态筛选" value={filter} onChange={v=>{setFilter(v);setPage(0);}}
          options={[{value:"",label:"全部状态"},...Object.entries(speedState).filter(([k])=>k!=="ok").map(([value,label])=>({value,label}))]}/>
        <span aria-live="polite">{number(list.length)} 条</span>
        {pages>1&&<><button disabled={!current} onClick={()=>setPage(current-1)}>上一页</button><span>{current+1} / {pages}</span>
          <button disabled={current+1>=pages} onClick={()=>setPage(current+1)}>下一页</button></>}
      </div>
      {list.length?<table className={s.linkTable+" "+s.registrations}>
        <thead><tr><th>页面路径</th><th>语言</th><th>手机</th><th>桌面</th></tr></thead>
        <tbody>{list.slice(current*limit,(current+1)*limit).map(r=><tr key={r.path}>
          <td data-label="页面路径">{r.path}</td><td data-label="语言">{r.locale==="other"?"其他":r.locale.toUpperCase()}</td>
          <td data-label="手机">{speedState[r.mobile]}</td><td data-label="桌面">{speedState[r.desktop]}</td>
        </tr>)}</tbody>
      </table>:<p className={s.note}>没有符合条件的页面。</p>}
    </>}
  </details>;
}
const toolReasons={locale_not_yet_supported:"暂不支持该语言",target_url_missing:"缺少目标地址",target_url_scope_invalid:"目标地址待核",
  version_stale:"页面版本已变更",source_pair_mismatch:"任务来源不一致",availability_readback_incomplete:"功能验收未完成",
  original_query_language_missing:"原始关键词语言待核",language_inventory_missing:"缺少语言清单",existing_reservation:"已占用制作名额",
  local_demand_missing:"当地需求待核",version_not_verified:"待核实版本"};
const toolStates={pending:"待制作",available:"已验证可用",blocked:"待补充",unsupported:"暂不支持"};
export function ToolCoverage({report,day}:{report:PlatformPanel["toolLanguages"];day?:string|null}) {
  return <Card title="工具页多语言进度">
    {!report?<p className={s.note}>等待原排期和各语种验收记录。</p>:<>
      <p className={s.note}>{observationStamp(report.at)} · {report.day!==day?"上次记录":"本次记录"} · 仅已验证可用的语种可出现在官网语言菜单。</p>
      {!report.items.length&&<p>本周未发现工具页任务。</p>}
      {report.items.map(t=><details className={s.details} key={t.path}>
        <summary>{t.path} · 第 {t.version} 版 · 已验证 {t.rows.filter(r=>r.status==="available").length} / {t.rows.length} 种语言</summary>
        <table className={s.linkTable+" "+s.registrations}>
          <thead><tr><th>语言</th><th>进度</th><th>待核事项</th></tr></thead>
          <tbody>{t.rows.map(r=><tr key={r.locale}><td data-label="语言">{r.locale.toUpperCase()}</td>
            <td data-label="进度">{toolStates[r.status]}</td><td data-label="待核事项">{r.reason?toolReasons[r.reason]:"—"}</td></tr>)}</tbody>
        </table>
      </details>)}
    </>}
  </Card>;
}
export function SiteSpeedCoverage({report,day}:{report:PlatformPanel["siteSpeed"];day?:string|null}) {
  if(!report)return <Card title="官网子页面性能"><p className={s.note}>等待核对站内导航、站点地图和公开路由。首页测试单独统计。</p></Card>;
  const total=report.total;
  const title=total.pages ? number(total.paired)+" / "+number(total.pages)+" 页 · "+(100*total.paired/total.pages).toFixed(1)+"%" : "待核对页面清单";
  const table=(locale:boolean)=>{
    const headings=[locale?"语言":"栏目","发现页数","手机已测","桌面已测","双端已测","待核地址","异常项"];
    return <table className={s.linkTable+" "+s.vitals}>
      <thead><tr>{headings.map(label=><th scope="col" key={label}>{label}</th>)}</tr></thead>
      <tbody>{(locale?report.locales:report.sections).map(r=><tr key={r.name}>
        {[speedSections[r.name]??r.name.toUpperCase(),r.pages,r.mobile,r.desktop,r.paired,r.unresolved,r.alerts].map((v,i)=>
          <td key={headings[i]} data-label={headings[i]}>{typeof v==="string"?v:number(v)}</td>)}
      </tr>)}</tbody>
    </table>;
  };
  return <Card title="官网子页面性能">
    <p className={s.note}>{observationStamp(report.at)} · {day!==report.day?"上次记录":report.status==="complete"?"本次巡检已覆盖":"本次巡检未完成"}</p>
    <p><strong>双端覆盖 {title}</strong> · 还有 {number(total.pages-total.paired)} 页缺少手机或桌面报告</p>
    {!report.reconciled && <p className={s.warning}>页面清单尚未核全，覆盖率只按已发现的子页面计算。</p>}
    {total.pages>0&&<>{table(false)}<details className={s.details}><summary>按语言查看</summary>{table(true)}</details></>}
    <PendingPages key={report.source} report={report}/>
    <p className={s.note}>每页每种设备分别计数。检测失败 {number(total.failed)} 项，发现异常 {number(total.alerts)} 项。真实用户样本覆盖 {number(total.field)} 项，另有 {number(total.origin)} 项仅有整站样本。</p>
    <p className={s.note}>排查组 {number(report.groups)} · 待复测 {number(report.retests)} · 复测未通过 {number(report.reopened)} · 观察 28 天 {number(report.observing)} · 真实体验通过 {number(report.verified)}</p>
  </Card>;
}
function WebVitals({report}:{report:NonNullable<PlatformPanel["performance"]>}) {
  const headings=["首页与设备","实验室评分","较前一天","真实用户体验 · P75","排查项"];
  const duration=(n:number|null)=>n===null?"—":n<1000?number(n)+" ms":number(n/1000)+" s";
  const labs=report.rows.filter(r=>r.lab).length,fields=report.rows.filter(r=>r.field).length;
  return <Card title="首页性能与真实用户体验">
    <p className={s.note}>{report.day} · 4 个站点 · Lighthouse {labs} / 8 · Chrome 用户体验报告 {fields} / 8</p>
    <table className={s.linkTable+" "+s.vitals}>
      <thead><tr>{headings.map(label=><th key={label} scope="col">{label}</th>)}</tr></thead>
      <tbody>{report.rows.map(r=>{
        const {lab,field:f}=r;
        const label=!f || f.lcp===null || f.inp===null || f.cls===null ? "指标待补" :
          f.lcp<=2500 && f.inp<=200 && f.cls<=.1 ? "通过" : "需改善";
        return <tr key={r.site+r.device}>
          <td data-label={headings[0]}><div><External url={"https://"+r.site+"/"}>{r.site}</External>
            <small>{r.device==="mobile"?"手机":"桌面"}</small></div></td>
          <td data-label={headings[1]}>{lab?<div><b>{number(lab.score)}</b>
            <small>{lab.source==="local"?"本机":"PageSpeed"} · {lab.version}</small></div>:"待采集"}</td>
          <td data-label={headings[2]}>{r.delta===null?"无可比数据":(r.delta>0?"+":"")+number(r.delta)}</td>
          <td data-label={headings[3]}>{f?<div><b>{f.scope==="url"?"当前网址":"整个来源站"} · {label}</b>
            <small>LCP {duration(f.lcp)} · INP {duration(f.inp)} · CLS {number(f.cls)}</small>
            <small>FCP {duration(f.fcp)} · TTFB {duration(f.ttfb)}</small></div>:"暂无可核实样本"}</td>
          <td data-label={headings[4]}>{r.actions.length?<details>
            <summary>{r.actions.length} 项{r.recurring.length?" · 连续两天 "+r.recurring.length+" 项":""}</summary>
            <ul>{r.actions.map(a=><li key={a}>{perfActions[a]}{r.recurring.includes(a)?"（连续两天）":""}</li>)}</ul>
          </details>:"暂无异常项"}</td>
        </tr>;
      })}</tbody>
    </table>
    <details className={s.note}><summary>统计口径说明</summary>评分来自单次实验室测试，只对比前一天同来源、同版本的结果。真实体验取最近 28 天第 75 百分位，LCP、INP 和 CLS 分别不超过 2.5 秒、200 毫秒和 0.1 时通过。</details>
  </Card>;
}

function SourceDetails({report}:{report:NonNullable<PlatformPanel["sourceCoverage"]>}) {
  const [market, setMarket]=useState("US"), [domain, setDomain]=useState(flatkey);
  const sites=Array.from(new Set(report.pages.map(p=>p.site)));
  const markets=["US","ES","BR","JP"];
  const controls=report.pages.filter(r=>r.site===domain && r.market===market).sort((a,b)=>b.date.localeCompare(a.date));
  const sums=controls.reduce((s,r)=>[s[0]+r.clicks,s[1]+r.impressions,s[2]+r.visibleClicks,s[3]+r.visibleImpressions],[0,0,0,0]);
  const [region, setRegion]=useState("all");
  const list=report.paths.filter(p=>p.market===region).sort((a,b)=>b.date.localeCompare(a.date));
  const days=report.registrations.filter(r=>r.market===region).sort((a,b)=>b.date.localeCompare(a.date));
  const total=report.totals?.find(r=>r.market===region);
  const options=(a:string[])=>a.map(value=>({value,label:value==="all"?"全球":value}));
  return <>
    <Card title="GA4 自然搜索注册量（按着陆页路径，7 天）">
      <div className={s.toolbar}>
        <UiSelect aria-label="市场" value={region} onChange={setRegion} options={options(["all",...markets])}/>
        <span>{days.at(-1)?.date} 至 {report.end} · America/Los_Angeles</span>
      </div>
      {total && <p>{region==="all"?"全球":region} 7 天共 <b>{number(total.events)}</b> 次注册事件，去重后 <b>{number(total.users)}</b> 名用户。</p>}
      <p className={s.note}>着陆页主机名待核实。各行独立用户数不可相加。无维度行的日期由另一组 GA4 每日总计独立核实。</p>
      {days.map(d=><details className={s.details} key={d.date}>
        <summary>{d.date} · 注册事件数 {number(d.events)} · 独立用户数 {number(d.users)} · {d.scalar?"GA4 每日总计":"GA4"}</summary>
        {list.filter(p=>p.date===d.date).map((p,i)=><div className={s.sample} key={i}>
          <b>{p.path??"—"}</b><span>注册事件数 {number(p.events)} · 独立用户数 {number(p.users)}</span>
        </div>)}
      </details>)}
    </Card>
    {!!report.revisions?.length && <Card title="GA4 自然搜索会话复核">
      <p className={s.note}>以下 {number(report.revisions.length)} 项与归档值不同。保留原记录，单列复核值。会话数与注册人数分开统计。</p>
      <table className={s.linkTable+" "+s.registrations}>
        <thead><tr>{["日期","市场","归档会话数","复核会话数"].map(h=><th key={h} scope="col">{h}</th>)}</tr></thead>
        <tbody>{report.revisions.map(r=><tr key={r.market+r.date}>
          <td data-label="日期">{r.date}</td><td data-label="市场">{r.market==="all"?"全球":r.market}</td>
          <td data-label="归档会话数">{number(r.archived)}</td><td data-label="复核会话数">{number(r.current)}</td>
        </tr>)}</tbody>
      </table>
    </Card>}
    <Card title="GSC 页面明细覆盖情况（按站点与国家/地区）">
      <div className={s.toolbar}>
        <UiSelect aria-label="站点" value={domain} onChange={setDomain} options={options(sites)}/>
        <UiSelect aria-label="市场" value={market} onChange={setMarket} options={options(markets)}/>
        <span>{report.start} 至 {report.end}</span>
      </div>
      <div className={s.metrics}>{[["byPage",sums[0],sums[1]],["已披露明细",sums[2],sums[3]],["未分配的点击与展示次数",sums[0]-sums[2],sums[1]-sums[3]]].map(([label,c,i])=>
        <div className={s.metric} key={label}><b>{number(c)} / {number(i)}</b><span>{label}</span></div>)}</div>
      <p className={s.note}>数据为官方 byPage 总计与已披露的 URL 行，差值不要分配到任何 URL。</p>
      <details className={s.details}><summary>展开每日数据</summary>
        {controls.map(d=><div key={d.date} className={s.sample}><b>{d.date} · {number(d.visibleRows)} URL</b>
          <span>byPage {number(d.clicks)} / {number(d.impressions)} · 已披露明细 {number(d.visibleClicks)} / {number(d.visibleImpressions)}</span>
        </div>)}
      </details>
    </Card>
  </>;
}

function RegistrationReport({ report }: {report: Row}) {
  const start = value(report.start, "");
  const markets = rows(report.markets), days = rows(report.days);
  if (!markets.length || !Number.isFinite(Date.parse(start))) return null;
  const dates = Array.from({ length:7 }, (_,i) =>
    new Date(Date.parse(start) + i * 86400000).toISOString().slice(0,10));
  const daily = new Map(days.map(d => [value(d.date) + value(d.market), d]));
  return <Card title="Flatkey · GA4 自然搜索注册统计口径">
    <p className={s.note}>{start} 至 {value(report.end)} · {value(report.timeZone)} · {value(report.reportedEvent)}</p>
    <table className={s.linkTable + " " + s.registrations}>
      <thead><tr>{["市场","注册事件数","独立用户数","有数据天数"].map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
      <tbody>{markets.map(m => <tr key={value(m.market)}>
        <td data-label="市场"><b>{value(m.market)}</b></td>
        <td data-label="注册事件数">{number(m.events)}</td>
        <td data-label="独立用户数">{number(m.users)}</td>
        <td data-label="有数据天数">{days.filter(d => d.market === m.market).length} / 7</td>
      </tr>)}
        <tr>
          <td data-label="市场"><b>所列市场合计（用户跨市场去重）</b></td>
          <td data-label="注册事件数"><b>{number(report.events)}</b></td>
          <td data-label="独立用户数"><b>{number(report.users)}</b></td>
          <td data-label="市场 × 日期">{days.length} / {markets.length * dates.length} <small>市场 × 日期</small></td>
        </tr>
      </tbody>
    </table>
    <details className={s.details}>
      <summary>所选全部市场 · 每日单元格显示注册事件数 / 独立用户数</summary>
      <p className={s.note}>短横线表示该日缺少数据行，不代表计数为零</p>
      <table className={s.linkTable + " " + s.registrations}>
        <thead><tr><th scope="col">日期</th>{markets.map(m => <th scope="col" key={value(m.market)}>{value(m.market)}</th>)}</tr></thead>
        <tbody>{dates.map(date => <tr key={date}>
          <td data-label="日期"><b>{date}</b></td>
          {markets.map(m => {
            const name = value(m.market), entry = daily.get(date + name);
            return <td data-label={name} key={name}>{entry ? number(entry.events) + " / " + number(entry.users) : "—"}</td>;
          })}
        </tr>)}</tbody>
      </table>
      <small>来源 · {value(report.source)} · {value(report.observedAt)}</small>
    </details>
  </Card>;
}

function BrandTerms({ site, data }: { site: string; data: PlatformPanel }) {
  const spanish = Array.isArray(data.spanish)
    ? rows(data.spanish).map(item => ({ keyword: value(item.keyword, ""), url: value(item.url, "") })) : null;
  const { brand, category, core, spanishUnavailable } = brandTerms(site, spanish);
  const groups = new Map<string, typeof core>();
  for (const term of core) {
    const market = term.country + " · " + term.language;
    groups.set(market, [...(groups.get(market) ?? []), term]);
  }
  return <section className={s.card} aria-label="品牌关键词">
    <div className={s.termGrid}>
      <div><h3>品牌词</h3><div className={s.chips}>{brand.map(word => <span key={word}>{word}</span>)}</div></div>
      <div><h3>品类词</h3><div className={s.chips}>{category.map(word => <span key={word}>{word}</span>)}</div></div>
    </div>
    <div className={s.coreTerms}>
      <h3>核心词</h3>
      {core.length ? <small>市场计划与季度目标 · 点击原词查看目标页</small> : <small>暂无已确认的核心词。</small>}
      {[...groups].map(([market, words]) => <div key={market} className={s.marketTerms}>
        <b>{market}</b>
        <div>{words.map(word => <External key={word.keyword} url={word.url}><bdi>{word.keyword}</bdi></External>)}</div>
      </div>)}
      {spanishUnavailable && <p className={s.note}>西语核心词绑定读取不完整。</p>}
    </div>
  </section>;
}

export function Knowledge({ data, initial, update }: {data: PlatformPanel; initial: Context; update?:(v:Partial<Context>)=>void}) {
  const tab = initial.tab;
  const [site,choose] = useState(rows(data.brands).some(item=>item.siteDomain===initial.site) ? initial.site : flatkey);
  const brand = row(data.brand), rules = row(data.rules);
  const brands = rows(data.brands), selected = brands.find(item=>item.siteDomain===site);
  const pmf = row(selected?.pmf || (site === flatkey ? brand.pmf : undefined));
  const fields = {who:"面向谁", where:"市场", doWhat:"用户任务", how:"实现方式", why:"选择理由"};
  return <div className={s.stack}>
    {tab!=="rules" ? <>
      <SiteTabs sites={brands} site={site} change={site=>{choose(site);update?.({site,q:"",country:"",record:""});}}/>
      <BrandTerms site={site} data={data}/>
      {site===flatkey && <Card title="已核品牌事实"><div className={s.factGrid}>{rows(brand.facts).map(fact=>
        <article key={value(fact.id)} className={s.fact}>
          <span>{value(fact.label)}</span><strong>{value(fact.value)}</strong>
          <small>{value(fact.source)} · {value(fact.verifiedAt)}</small>
        </article>)}</div></Card>}
      <Card title="PMF 与选题依据">
        <div className={s.pmfGrid}>{Object.entries(fields).map(([id,name])=>
          <div key={id}><span>{name}</span><p>{strings(pmf[id]).join(" · ") || value(pmf[id],"待核")}</p></div>)}</div>
        <div className={s.chips}>
          <Link href={competitorLinks({...initial,site,q:"",country:""}).topics||"/library?site="+encodeURIComponent(site)}>查看 TopicMap</Link> ·
          <Link href={"/knowledge?tab=competitors&"+competitorQuery({...initial,site,q:initial.q||"",country:initial.country||""})}>竞品分析</Link>
        </div>
        <p className={s.note}>来源 · {value(pmf.source,site===flatkey?"品牌资料与官网目录":"待核")}</p>
        {rows(selected?.sources).map((src,i)=><details key={i} className={s.details}>
          <summary>{value(src.name)} · {strings(src.date).join(" – ")||value(src.date)}</summary><small>SHA-256 · {value(src.sha256)}</small>
        </details>)}
        {!!strings(selected?.gaps).length && <p className={s.warning}>证据待补 · {strings(selected?.gaps).join(" / ")}</p>}
      </Card>
      {site===flatkey && <Card title="各市场的文章库存">
        {rows(data.markets).map(market=><div key={value(market.country)} className={s.sample}>
          <b>{value(market.country)} · {value(market.locale)} · 已上线 {number(market.live)}</b>
          <div className={s.chips}>{rows(market.priorities).map(p=><span key={value(p.type)}>
            {value(p.type)} · 库存 {number(p.inventoryFamilyHint)} · 新排 {number(p.plannedNew)}</span>)}</div>
        </div>)}
      </Card>}
    </> : <>
      {data.ctr && <CtrDetails report={data.ctr}/>}
      <ToolCoverage report={data.toolLanguages} day={data.sourceDay}/>
      <SiteSpeedCoverage report={data.siteSpeed} day={data.sourceDay}/>
      {data.performance && <WebVitals report={data.performance}/>}
      <RegistrationReport report={row(data.browserGa4)}/>
      {data.sourceCoverage && <SourceDetails report={data.sourceCoverage}/>}
      {data.browserGscPages && <SearchMarkets report={data.browserGscPages}/>}
      <Card title="现有定时任务">
        {rows(rules.jobs).map(job=><div key={value(job.id)} className={s.tableRow}>
          <b>{value(job.label)}</b><span>{value(job.frequency)}</span>
          <span>{statusLabel(job.status)}</span><small>{value(job.repair,"配置核验与当次执行结果分别记录")}</small>
        </div>)}
      </Card>
      <Card title="规范字段与恢复规则">
        {rows(rules.rules).map(rule=><div key={value(rule.id)} className={s.tableRow}>
          <b>{value(rule.label)}</b><span>{statusLabel(rule.status)} · {value(rule.lastVerified)}</span>
          <p>{value(rule.fields)}</p><div>{value(rule.repair)}<p><small>{value(rule.source)}</small></p><RuleGaps rule={rule}/></div>
        </div>)}
      </Card>
      <WorkflowEvidence data={data}/>
      <Queue workflow={row(data.workflow)}/>
    </>}
  </div>;
}

const actionTabs = [["301", "301合并"], ["410", "410废弃"]] as const;
type ActionTab = typeof actionTabs[number][0];
const languages: Record<string,string> = {en:"英语",es:"西班牙语",pt:"葡萄牙语",zh:"中文",ja:"日语",de:"德语",fr:"法语",ru:"俄语",id:"印尼语",vi:"越南语"};
const states: Record<string,string> = {
  registered:"已登记 301",
  effective:"已处理", pending:"待核查", hold:"暂缓", protect:"保留", eligible:"待验收", review:"待复核",
  observing:"未满 60 天", readonly:"只读监测", cleanup:"待清内链",
};
const languageName = (item: unknown) => languages[value(item)] ? languages[value(item)] + " · " + value(item) : value(item);
const stateName = (item: unknown) => states[value(item)] || statusLabel(item);
const actionName = (item: Row) => {
  switch (item.action) {
    case "301": return "301合并";
    default: return value(item.title,"核查废弃条件");
  }
};

const evidenceDate = (stamp:unknown) => typeof stamp==="string" && Number.isFinite(Date.parse(stamp)) ?
  observationDay(stamp,"未知") : "未知";
const measured = (v:unknown) => typeof v==="number" ? number(v) : "未知";

function LatestData({ item }: {item: Row}) {
  const proof = row(item.evidence);
  const measures = [["浏览",item.views],["点击",item.clicks],["展示",item.impressions]] as const;
  return <div className={s.latest}>
    {typeof proof.http === "number" && <small>{item.evidenceType==="production"?"生产核验":"历史抽查"} · HTTP {number(proof.http)} · {evidenceDate(proof.checkedAt)}</small>}
    {proof.conflict===true && <small>生产核验记录不一致，需复查</small>}
    <div>{measures.map(([label,n]) => <span key={label}>{label} <b>{number(n)}</b></span>)}</div>
    {(!!item.next || typeof item.conversions === "number") && <small>转化 {measured(item.conversions)}</small>}
    {!!item.next && <>
      <small>首发 {value(item.first,"未知")} · {typeof item.age==="number"?"上线 "+number(item.age)+" 天":"上线天数未知"}</small>
      <small>外部入链 {item.reported && item.inbound===0?"报表未检出":measured(item.inbound)} · 站内来源页 {measured(item.internal)}</small>
      {!proof.http && <small>数据核对 {evidenceDate(item.snapshot)}</small>}
    </>}
  </div>;
}

function DetailList({ title, list, period, retirement, comparisons = [] }: { title: string; list: Row[]; period: Row; retirement:boolean; comparisons?:MergeWindow[] }) {
  const [expanded, expand] = useState("");
  const [query,setQuery] = useState(""), [language,setLanguage] = useState(""), [state,setState] = useState("");
  const [page,change] = useState(0);
  const options = (key: string) => [...new Set(list.map(item=>value(item[key],"")).filter(Boolean))].sort();
  const term = query.trim().toLowerCase();
  const filtered = list.filter(item => (!language || item.language === language) && (!state || item.state === state) &&
    (!term || [item.path,item.target,languageName(item.language),stateName(item.state),actionName(item),item.next].some(part=>value(part,"").toLowerCase().includes(term))));
  const showLatest = !retirement || filtered.some(item => item.state !== "effective");
  const columns = ["链接", "语言", "处理方案", "处理状态"];
  if (showLatest) columns.push("最新数据");
  const pages = Math.ceil(filtered.length / 20);
  const current = Math.max(0,Math.min(pages-1,page));
  return <Card title={title}>
    <div className={s.filters} role="group" aria-label="按状态查看">
      {["",...options("state")].map(id=><button key={id} className={state===id?s.tabActive:s.tab}
        aria-pressed={state===id} onClick={()=>{setState(id);change(0);}}>
        {id?stateName(id):"全部"} <b>{number(id?list.filter(r=>r.state===id).length:list.length)}</b>
      </button>)}
    </div>
    <div className={s.toolbar}>
      <input aria-label="搜索链接详情" type="search" placeholder="搜索链接、目标页或处理方案" value={query} onChange={e=>{setQuery(e.target.value);change(0);}}/>
      <UiSelect aria-label="语言" value={language} onChange={id=>{setLanguage(id);change(0);}}
        options={[{value:"",label:"全部语言"},...options("language").map(id=>({value:id,label:languageName(id)}))]}/>
      <UiSelect aria-label="处理状态" value={state} onChange={id=>{setState(id);change(0);}}
        options={[{value:"",label:"全部状态"},...options("state").map(id=>({value:id,label:stateName(id)}))]}/>
      <button onClick={()=>{setQuery("");setLanguage("");setState("");change(0);}}>重置</button>
    </div>
    <div className={s.row}>
      {showLatest && <span className={s.note}>{period.start && period.end ? value(period.start) + " 至 " + value(period.end) + (retirement?"（洛杉矶）":"") + " · " : ""}— 表示缺少数据，0 表示已核实为零。</span>}
      <div className={s.tabs}>
        <span className={s.note} aria-live="polite">共 {number(filtered.length)} 条{pages > 0 && " · 第 " + (current + 1) + " / " + pages + " 页"}</span>
        {pages>1 && <><UiSelect aria-label="跳至页码" value={String(current)} onChange={p=>change(Number(p))}
          options={Array.from({length:pages},(_,i)=>({value:String(i),label:"第 "+(i+1)+" 页"}))}/><button className={s.button} disabled={current===0} onClick={()=>change(current-1)}>上一页</button>
        <button className={s.button} disabled={current+1>=pages} onClick={()=>change(current+1)}>下一页</button></>}
      </div>
    </div>
    {!filtered.length ? <p className={s.empty}>当前条件下没有可核对的记录。</p> :
    <table className={showLatest ? s.linkTable : `${s.linkTable} ${s.processed}`} aria-label={title}>
      <thead><tr>{columns.map(label=><th key={label} scope="col">{label}</th>)}</tr></thead>
      <tbody>{filtered.slice(current*20,current*20+20).map(item=>{
        const path = value(item.path);
        const windows = comparisons.filter(v => v.old === path && v.target === item.target && v.language === item.language);
        const open = expanded === path;
        return <Fragment key={path}><tr>
          <td data-label="链接"><External url={"https://flatkey.ai"+value(item.path)}>{value(item.path)}</External></td>
          <td data-label="语言">{languageName(item.language)}</td>
          <td data-label="处理方案"><div>{actionName(item)}
            {!!item.next && <small className={s.reason}>下一步 · {value(item.next)}</small>}
            {!!item.target && <div className={s.target}>→ <External url={"https://flatkey.ai"+value(item.target)}>{value(item.target)}</External></div>}
          </div></td>
          <td data-label="处理状态"><span className={item.state==="effective" ? s.done : s.badge}>{stateName(item.state)}</span></td>
          {showLatest && <td data-label="最新数据"><div>
            {(!retirement || item.state !== "effective") && <LatestData item={item}/>}
            {!!windows.length && <button type="button" className={s.button} aria-expanded={open}
              onClick={()=>expand(open?"":path)}>{open?"收起":"查看"}合并前后对比</button>}
          </div></td>}
        </tr>
        {open && !!windows.length && <tr className={s.windowRow}><td colSpan={columns.length}>
          {windows.map(w=><MergeComparison key={w.receipt} item={w}/>)}
        </td></tr>}
        </Fragment>;
      })}</tbody>
    </table>}
  </Card>;
}

export function Retirements({data, initialTab}: {data: PlatformPanel; initialTab?: string}) {
  const [tab,setTab] = useState<ActionTab>(actionTabs.find(([id])=>id===initialTab)?.[0] ?? "301");
  const groups = useMemo(() => lifecycleLists(data),[data]);
  const items = groups[tab];
  const processed = groups["410"].filter(item=>item.state==="effective").length;
  const observations = row(data.mergeObservations);
  const observedAt = observationStamp(value(observations.checkedAt, ""), "");
  const activate = (id: ActionTab) => {
    setTab(id);
    const url = new URL(location.href);
    url.searchParams.set("tab",id);
    window.history.replaceState(window.history.state,"",url);
  };
  return <div className={s.stack}>
    <div className={s.actionTabs} role="tablist" aria-label="页面处理类型">
      {actionTabs.map(([id,label],index)=>
        <button key={id} role="tab" id={"tab-"+id} aria-selected={tab===id} tabIndex={tab===id?0:-1}
          aria-controls={"panel-"+id} className={tab===id?s.tabActive:s.tab} onClick={()=>activate(id)}
          onKeyDown={e=>{
            const next = ({ArrowLeft:1-index, ArrowRight:1-index, Home:0, End:1} as Record<string,number>)[e.key];
            if(next===undefined) return;
            e.preventDefault();
            const dest=actionTabs[next][0];
            activate(dest);
            document.getElementById("tab-"+dest)?.focus();
          }}>{label} <small>{number(groups[id].length)}</small></button>)}
    </div>
    {actionTabs.map(([id,label])=><div key={id} hidden={tab!==id} role="tabpanel" id={"panel-"+id} aria-labelledby={"tab-"+id}>
      {tab===id && <div className={s.stack}>
        {id==="410" ? <Metrics data={{total:items.length,pending:items.length-processed,done:processed}} items={[["总量","total"],["待处理","pending"],["已处理","done"]]}/> :
          <Card title="301 合并观察 · 7 / 14 / 28 天">
            <p className={s.note}>{observedAt ? "观察时间 · 洛杉矶 " + observedAt : "观察时间待核"}
              {data.issues?.includes("stale") && " · 快照已过期，当前到期状态待核"}</p>
            <Metrics data={row(observations.counts)}
              items={[["观察时未到期","notDue"],["已读回","read"],["待补","pending"],["待核流量","checkTraffic"]]}/>
          </Card>}
        {id==="410" && <p className={s.note}>按网址去重，仅生产核验返回 HTTP 410 才计入已处理。核验日期使用洛杉矶时间。
          {!!data.externalCoverage && " 外链根据 Ahrefs 和 GSC 报表核对，未检出仍需确认。"}
        </p>}
        <DetailList title={label+"链接详情"} list={items} period={row(data.window)} retirement={id==="410"}
          comparisons={id==="301" ? mergeWindows(data) : undefined}/>
      </div>}
    </div>)}
  </div>;
}

export function PlatformKnowledgePage({ kind, initial }: { kind: PlatformKind; initial: Context }) {
  const [context,setContext] = useState(initial);
  const update = (next:Partial<Context>)=>{
    const scope={...context,...next};
    setContext(scope);
    const params=competitorQuery(scope);
    params.set("tab",tab);
    window.history.replaceState(null,"","/knowledge?"+params);
  };
  const retirement = kind==="retirements";
  const tab = kind==="competitors" ? "competitors" : ["daily","competitors","rules"].includes(context.tab) ? context.tab : "brand";
  const daily = !retirement && tab==="daily";
  const panel = retirement?"retirements":tab==="competitors"?"competitors":"knowledge";
  const {data,error,retry,pending} = useSeoRead<PlatformPanel>("/api/seo/platform/"+panel+(panel==="knowledge" && tab==="brand" ? "?view=brand" : ""),{showFeedback:false});
  const title = retirement ? labels.retirements : "SEO 研究与运营";
  const timing = retirement ? "按洛杉矶时间核查流量与上线天数 · 快照归档日" : panel==="knowledge"?labels.saved+" · 归档日":labels.timeNote;
  return <main className={s.root}>
    <PageHeader active={retirement?"retirements":"knowledge"} planWeek={initial.planWeek}/>
    <div className={s.canvas}>
      <header className={s.header}>
        <div><h1>{title}</h1>{!daily && <p>{labels.readOnly} · {timing} · {value(data?.sourceDay,"等待首个已核快照")}</p>}</div>
        {!daily && <span className={s.badge}>{data?statusLabel(data.status):error?labels.failed:labels.loading}</span>}
      </header>
      {!retirement && <nav className={s.sections} aria-label="SEO 研究与运营">
        {Object.entries({brand:"品牌知识库",competitors:"竞品分析",rules:"数据与规范",daily:"每日 SEO 事项"}).map(([id,label])=>{
          const params=competitorQuery(context);
          params.set("tab",id);
          return <Link key={id} href={"/knowledge?"+params} aria-current={tab===id?"page":undefined}>{label}</Link>;
        })}
      </nav>}
      {daily ? <DailySeoWorkItems checkedDay={value(data?.sourceDay,"")}
        jobs={rows(row(data?.rules).jobs).map(j=>({label:value(j.label),status:value(j.status)}))}/> : !data || data.status==="absent" ?
        <Card title={pending?labels.loading:"暂无可展示快照"}>
          <p>{strings(data?.issues).join(" · ")}</p>
          {error&&<button onClick={retry} className={s.button}>重新加载</button>}
        </Card> : retirement ? <Retirements data={data} initialTab={initial.tab}/> :
          panel==="competitors" ? <Competitors data={data} initial={context} update={update}/> :
          <Knowledge data={data} initial={context} update={update}/>}
    </div>
  </main>;
}
