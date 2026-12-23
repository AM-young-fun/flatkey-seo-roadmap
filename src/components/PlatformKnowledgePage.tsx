"use client";

import { useMemo, useState, type ReactNode } from "react";
import { DailySeoWorkItems } from "./DailySeoWorkItems";
import { useSeoRead } from "./useSeoAnalytics";
import { lifecycleLists } from "@/lib/retirement-view";
import { SeoAnchor } from "./SeoAnchor";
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
type Context = { site: string; country: string; q: string; tab: string; planWeek?: string };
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

function MarketNetwork({market}: {market?: Row}) {
  const network=row(market?.network);
  const links=rows(network.suggestions), cases=rows(network.cases);
  const byId=new Map(rows(market?.items).map(t=>[t.id,t]));
  const related=(item:Row)=>!strings(item.ids).some(id=>byId.has(id))
    ? <p className={s.note}>暂无可核对的原单关联。</p>
    : strings(item.ids).map(id=>{
    const t=byId.get(id);
    if(!t)return null;
    const params=new URLSearchParams({site:value(market?.siteDomain),q:value(t.query),country:value(t.country),mode:"research",exact:"1"});
    return <p key={id}><Link href={"/library?"+params}><bdi>{value(t.query)}</bdi> · {value(t.country)}</Link> · <ResearchTaskLink id={id}/></p>;
  });
  const kinds: Record<string,string> = {"related-example":"相关示例","hub-article":"主题聚合页与文章","related-article":"相关文章","article-feature":"文章与功能页","repeat-record":"重复记录","multiple-gsc-pages":"同词多页","distinct-constraints":"需求条件不同","serp-overlap":"搜索结果重合","likely-duplicate-intent":"意图疑似重复","shared-target":"同一目标页"};
  if (!network.asOf) return <p className={s.empty}>缺少当日站点的关联分析。</p>;
  return <Card title="主题与站内链接">
    <Metrics data={network} items={[["主题数","topics"],["已核页面","inspected"],["已见链接","observedLinks"]]}/>
    <details className={s.details}><summary>竞品周度对照 · {number(rows(network.peers).length)} 个站点</summary>
      {rows(network.peers).map(p=><div className={s.tableRow} key={value(p.host)}>
        <b>{value(p.host)}</b><span>{value(p.checkedAt).slice(0,10)}</span>
        <span>{number(p.samples)} 个样本{p.scopePartial===true?" · 覆盖不全":""}</span><span>{weeklyPeerChange(p.weekly)}</span>
      </div>)}
    </details>
    <details className={s.details}><summary>意图和页面重合 · {number(cases.length)} 条待核</summary>
      <Records list={cases} render={(v,i)=><div key={i} className={s.sample}>
        <b>{kinds[value(v.kind)]||value(v.kind)}</b>{related(v)}
      </div>}/>
    </details>
    <details className={s.details}><summary>内链建议 · {number(links.length)} 条待审</summary>
      <p className={s.note}>保留原语言与网址。建议尚未写入线上页面。</p>
      <Records list={links} render={(v,i)=><div key={i} className={s.sample}>
        <b>{kinds[value(v.kind)]||value(v.kind)}</b>
        <p>来源 · <External url={v.from}/></p><p>目标 · <External url={v.to}/></p>{related(v)}
      </div>}/>
    </details>
  </Card>;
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
  const sites = rows(data.research);
  const [site, change] = useState(sites.some(item=>item.siteDomain===initial.site) ? initial.site : flatkey);
  const [q, setQ] = useState(initial.q);
  const [country, setCountry] = useState(initial.country);
  const selection = sites.find(x => x.siteDomain === site);
  const items = rows(selection?.items);
  const [gapsOnly, setGapsOnly] = useState(false);
  const incomplete = (item:Row) => rows(item.organic10).length<10 || typeof item.analysis5!=="number" || item.analysis5<5 || item.volume==null || item.difficulty==null || !item.pageUrl || !!strings(item.gaps).length;
  const term = q.trim().toLowerCase();
  const results = items.filter(item => (!country || item.country === country) && (!gapsOnly || incomplete(item)) && (!term ||
    [item.id, item.query, item.pageUrl, ...rows(item.organic10).map(page => page.url)]
      .some(x => value(x, "").toLowerCase().includes(term))));
  const sources = [...new Map([...rows(selection?.competitors), ...(site===flatkey ? rows(data.sources) : [])]
    .map(item=>[item.name || item.home,item])).values()];
  const [sample, setSample] = useState("");
  const visible = !sample ? sources : sources.filter(item => JSON.stringify(item).toLowerCase().includes(sample.toLowerCase()));
  const query = new URLSearchParams({ site, country, q, mode:"research" });
  return <div className={s.stack}>
    <SiteTabs sites={sites} site={site} change={next => { change(next); setQ(""); setCountry(""); setSample(""); setGapsOnly(false); update?.({site:next,q:"",country:""}); }} />
    <div className={s.tabs}>
      <Link href={"/library?" + query}>查看 TopicMap</Link>
      <Link href={"/knowledge?site=" + encodeURIComponent(site)}>品牌知识库</Link>
      {site === flatkey && <Link href={"/backlinks?" + new URLSearchParams({view:"all",country,term:q})}>外链库</Link>}
    </div>
    <Metrics data={row(selection?.coverage)} items={[["研究记录", "records"], ["有搜索量", "volume"], ["自然前十完整", "organic10"], ["前五已分析", "analysis5"]]} />
    {!items.length && <p className={s.warning}>该站尚无关键词研究记录。{strings(selection?.gaps).map(g=>gapLabels[g]||g).join(" · ")}</p>}
    <Card title="关键词与竞争页面">
      <div className={s.toolbar}>
        <input aria-label="搜索关键词或网址" placeholder="原词、网址或任务编号" value={q} onChange={e => { setQ(e.target.value); update?.({q:e.target.value}); }}/>
        <UiSelect aria-label="国家" value={country} onChange={country=>{setCountry(country);update?.({country});}}
          options={[{value:"",label:"所有国家"}, ...[...new Set([country,...items.map(item => value(item.country, ""))])]
            .filter(Boolean).sort().map(name=>({value:name,label:name}))]}/>
        <button aria-pressed={gapsOnly} onClick={()=>setGapsOnly(!gapsOnly)}>仅看缺项</button>
        <button onClick={() => {setQ("");setCountry("");setGapsOnly(false);update?.({q:"",country:""});}}>重置</button>
      </div>
      <Records key={JSON.stringify([site,country,q,gapsOnly])} list={results} render={(item,i) => {
        const raw = value(item.query,""), market = value(item.country,"");
        const library = new URLSearchParams({site,country:market,q:raw,exact:"1",mode:"research"});
        return <details className={s.details} key={value(item.id) + i}>
          <summary><span className={s.searchRow}>
            <span><strong><bdi>{raw || "原词待核"}</bdi></strong><small>{value(item.queryLanguage,"未知")} / {market || "未知"} · {value(item.pageType)}</small></span>
            <span>{value(item.pageUrl,"缺少目标页").replace(/^https?:\/\//,"")}<small>首位 · {value(rows(item.organic10).find(p=>p.rank===1)?.url).split("/")[2] || "—"}</small></span>
            <span>搜索量 {number(item.volume)}<small>难度 {number(item.difficulty)}</small></span>
            <span>自然结果 {number(rows(item.organic10).length)} / 10<small>已分析 {number(item.analysis5)} / 5</small></span>
            <span>{value(item.metricDate).slice(0,10)}<small>{incomplete(item)?"有缺项":"指标齐全"}</small></span>
          </span></summary>

          <p>指标日期 {value(item.metricDate)} · 复核日期 {value(item.reviewedAt).slice(0,10)} · <ResearchTaskLink id={value(item.id)}/></p>
          <p>目标页 <External url={item.pageUrl}/> · {item.inSitemap===true?"站点地图已收录":item.inSitemap===false?"站点地图未列出":"缺少站点地图记录"}</p>
          <p>话题 {value(item.topicId)} · 冲突记录 {number(item.conflictCount)}</p>
          <div className={s.tabs}><Link href={"/library?" + library}>总词库原词</Link>
            {site === flatkey && raw && <Link href={"/backlinks?" + new URLSearchParams({view:"all",term:raw,country:market})}>核对外链</Link>}</div>
          {rows(item.organic10).map((page,j) => <p key={j}>{number(page.rank)} · <External url={page.url}/></p>)}
          {strings(item.relatedPages).map(url => <p key={url}>相关页 · <External url={url}/></p>)}
          {!!strings(item.gaps).length && <small>待补 · {strings(item.gaps).map(k=>gapLabels[k]||k).join(" / ")}</small>}
        </details>;
      }}/>
    </Card>
    {site === flatkey && <Metrics data={row(data.stats)} items={[["竞品站点", "sites"], ["已读公开样本", "sampleCount"]]} />}
    {site===flatkey && !!rows(data.opportunities).length && <Card title="竞品页面类型与示例">
      <div className={s.competitorGrid}>{rows(data.opportunities).map(item=><details className={s.details} key={value(item.topic)}>
        <summary>{value(item.topic)} · {number(strings(item.examples).length)} 页</summary>
        {strings(item.examples).map(url=><p key={url}><External url={url}/></p>)}
      </details>)}</div>
    </Card>}
    <MarketNetwork key={site} market={selection}/>
    <Card title="竞品公开样本">
      <div className={s.toolbar}><input aria-label="搜索竞品样本" placeholder="竞品、页面类型或标题" value={sample} onChange={e => setSample(e.target.value)}/></div>
      {!visible.length && <p className={s.empty}>当前范围暂无匹配样本。</p>}
      <div className={s.competitorGrid}>{visible.map(source => <article key={value(source.name)} className={s.competitor}>
        <div className={s.row}><h3>{value(source.name)}</h3><span>样本 {number(source.sampleCount)}</span></div>
        {site === flatkey && <p>{source.sitemapUrls==null?"公开导航抽样":"历史样本"} · {value(data.sourceDay,"日期待核")}</p>}
        <div className={s.chips}>{Object.entries(row(source.counts)).map(([type,n]) => <span key={type}>{type} {number(n)}</span>)}</div>
        {rows(source.samples).map((p,i) => <details key={i} className={s.sample}>
          <summary>{value(p.title, value(p.url))}</summary>
          <External url={p.url}/><span>{value(p.type)} · {value(p.checkedAt).slice(0,10)}</span>
          <p>{strings(p.headings).join(" / ") || value(p.angle, "")}</p>
          {typeof p.gap === "string" && <p>{p.gap}</p>}
        </details>)}
      </article>)}</div>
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
      <span>{value(t.dueAt).slice(0,10)}</span>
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
      <small>数据来源 Google Search Console 当前显示数据与此前归档的按页面合计 · {report.verifiedAt}</small>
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
            <details><summary>查看前十来源</summary><small>Google · {x.device==="desktop"?"桌面":"手机"} · {x.country} · {x.searchedAt.slice(0,10)} UTC</small>
              <ol>{x.domains.map((v,i)=><li key={i}>{v}</li>)}</ol>
            </details></div></td>
          <td data-label={labels[3]}><div><b>{ctrDecisions[x.decision]}</b>
            {x.next&&<p>{x.next}</p>}{x.relatedId&&<small>{x.decision==="new_intent_task"?"候选编号":"历史原单"} {x.relatedId}</small>}
            <small>{x.mode==="manual"?"手动核查":"日常核查"} · {x.checkedAt.slice(0,10)} {x.checkedAt.slice(11,16)} UTC</small>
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
    <p className={s.note}>{r.day} · {r.mode==="manual"?"手动复核":"日常采集"} · {r.start} 至 {r.end} · 美国太平洋时间</p>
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
    <p className={s.note}>评分来自单次实验室测试，只对比前一天同来源、同版本的结果。真实体验取最近 28 天第 75 百分位，LCP、INP 和 CLS 分别不超过 2.5 秒、200 毫秒和 0.1 时通过。</p>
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

export function Knowledge({ data, initial, update }: {data: PlatformPanel; initial: Context; update?:(v:Partial<Context>)=>void}) {
  const tab = initial.tab;
  const [site,choose] = useState(rows(data.brands).some(item=>item.siteDomain===initial.site) ? initial.site : flatkey);
  const brand = row(data.brand), rules = row(data.rules);
  const brands = rows(data.brands), selected = brands.find(item=>item.siteDomain===site);
  const pmf = row(selected?.pmf || (site === flatkey ? brand.pmf : undefined));
  const fields = {who:"面向谁", where:"市场", doWhat:"用户任务", how:"实现方式", why:"选择理由"};
  return <div className={s.stack}>
    {tab!=="rules" ? <>
      <SiteTabs sites={brands} site={site} change={site=>{choose(site);update?.({site,q:"",country:""});}}/>
      {site===flatkey && <Card title="已核品牌事实"><div className={s.factGrid}>{rows(brand.facts).map(fact=>
        <article key={value(fact.id)} className={s.fact}>
          <span>{value(fact.label)}</span><strong>{value(fact.value)}</strong>
          <small>{value(fact.source)} · {value(fact.verifiedAt)}</small>
        </article>)}</div></Card>}
      <Card title="PMF 与选题依据">
        <div className={s.pmfGrid}>{Object.entries(fields).map(([id,name])=>
          <div key={id}><span>{name}</span><p>{strings(pmf[id]).join(" · ") || value(pmf[id],"待核")}</p></div>)}</div>
        <div className={s.chips}>
          <Link href={"/library?site="+encodeURIComponent(site)}>查看 TopicMap</Link> ·
          <Link href={"/knowledge?tab=competitors&site="+encodeURIComponent(site)}>关联竞品</Link>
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

const actionTabs = [["301", "301合并"], ["410", "410废弃"], ["model", "模型优化"]] as const;
type ActionTab = typeof actionTabs[number][0];
const languages: Record<string,string> = {en:"英语",es:"西班牙语",pt:"葡萄牙语",zh:"中文",ja:"日语",de:"德语",fr:"法语",ru:"俄语",id:"印尼语",vi:"越南语"};
const states: Record<string,string> = {
  monitor:"持续观察", visibility:"改善可见性", verify_coverage:"核对覆盖", registered:"已登记 301",
  effective:"已处理", pending:"待核查", hold:"暂缓", protect:"保留", eligible:"待验收", review:"待复核",
  observing:"未满 60 天", readonly:"只读监测", cleanup:"待清内链",
};
const languageName = (item: unknown) => languages[value(item)] ? languages[value(item)] + " · " + value(item) : value(item);
const stateName = (item: unknown) => states[value(item)] || statusLabel(item);
const actionName = (item: Row) => {
  switch (item.action) {
    case "301": return "301合并";
    case "optimize": return "优化模型详情";
    default: return value(item.title,"核查废弃条件");
  }
};

const evidenceDate = (stamp:unknown) => typeof stamp==="string" && Number.isFinite(Date.parse(stamp)) ?
  new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Shanghai"}).format(new Date(stamp)) : "未知";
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

function DetailList({ title, list, period, retirement }: { title: string; list: Row[]; period: Row; retirement:boolean }) {
  const [query,setQuery] = useState(""), [language,setLanguage] = useState(""), [state,setState] = useState("");
  const [page,change] = useState(0);
  const options = (key: string) => [...new Set(list.map(item=>value(item[key],"")).filter(Boolean))].sort();
  const term = query.trim().toLowerCase();
  const filtered = list.filter(item => (!language || item.language === language) && (!state || item.state === state) &&
    (!term || [item.path,item.target,languageName(item.language),stateName(item.state),actionName(item),item.next].some(part=>value(part,"").toLowerCase().includes(term))));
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
      <span className={s.note}>{period.start && period.end ? value(period.start) + " 至 " + value(period.end) + (retirement?"（洛杉矶）":"") + " · " : ""}— 表示缺少数据，0 表示已核实为零。</span>
      <div className={s.tabs}>
        <span className={s.note} aria-live="polite">共 {number(filtered.length)} 条{pages > 0 && " · 第 " + (current + 1) + " / " + pages + " 页"}</span>
        {pages>1 && <><UiSelect aria-label="跳至页码" value={String(current)} onChange={p=>change(Number(p))}
          options={Array.from({length:pages},(_,i)=>({value:String(i),label:"第 "+(i+1)+" 页"}))}/><button className={s.button} disabled={current===0} onClick={()=>change(current-1)}>上一页</button>
        <button className={s.button} disabled={current+1>=pages} onClick={()=>change(current+1)}>下一页</button></>}
      </div>
    </div>
    {!filtered.length ? <p className={s.empty}>当前条件下没有可核对的记录。</p> :
    <table className={s.linkTable} aria-label={title}>
      <thead><tr>{["链接","语言","处理方案","处理状态","最新数据"].map(label=><th key={label} scope="col">{label}</th>)}</tr></thead>
      <tbody>{filtered.slice(current*20,current*20+20).map(item=>
        <tr key={value(item.path)}>
          <td data-label="链接"><External url={"https://flatkey.ai"+value(item.path)}>{value(item.path)}</External></td>
          <td data-label="语言">{languageName(item.language)}</td>
          <td data-label="处理方案"><div>{actionName(item)}
            {!!item.next && <small className={s.reason}>下一步 · {value(item.next)}</small>}
            {!!item.target && <div className={s.target}>→ <External url={"https://flatkey.ai"+value(item.target)}>{value(item.target)}</External></div>}
          </div></td>
          <td data-label="处理状态"><span className={item.state==="effective" ? s.done : s.badge}>{stateName(item.state)}</span></td>
          <td data-label="最新数据"><LatestData item={item}/></td>
        </tr>)}</tbody>
    </table>}
  </Card>;
}

export function Retirements({data, initialTab}: {data: PlatformPanel; initialTab?: string}) {
  const [tab,setTab] = useState<ActionTab>(actionTabs.find(([id])=>id===initialTab)?.[0] ?? "301");
  const groups = useMemo(() => lifecycleLists(data),[data]);
  const items = groups[tab];
  const processed = groups["410"].filter(item=>item.state==="effective").length;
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
            const next = ({ArrowLeft:(index+2)%3, ArrowRight:(index+1)%3, Home:0, End:2} as Record<string,number>)[e.key];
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
          id==="301" ? <Card title="301 合并观察 · 7 / 14 / 28 天"><Metrics data={row(row(data.mergeObservations).counts)}
            items={[["未到期","notDue"],["已读回","read"],["待补","pending"],["待核流量","checkTraffic"]]}/></Card> :
          <Card title="模型页优化阶段"><Metrics data={row(data.modelPhases)} items={[["持续观察","monitor"],["改善可见性","visibility"],["核对覆盖","verify_coverage"]]}/></Card>}
        {id==="410" && <p className={s.note}>按网址去重，仅生产核验返回 HTTP 410 才计入已处理。核验日期使用北京时间。
          {!!data.externalCoverage && " 外链根据 Ahrefs 和 GSC 报表核对，未检出仍需确认。"}
        </p>}
        <DetailList title={label+"链接详情"} list={items} period={row(data.window)} retirement={id==="410"}/>
      </div>}
    </div>)}
  </div>;
}

export function PlatformKnowledgePage({ kind, initial }: { kind: PlatformKind; initial: Context }) {
  const [context,setContext] = useState(initial);
  const update = (next:Partial<Context>)=>setContext(prev=>({...prev,...next}));
  const retirement = kind==="retirements";
  const tab = kind==="competitors" ? "competitors" : ["daily","competitors","rules"].includes(context.tab) ? context.tab : "brand";
  const daily = !retirement && tab==="daily";
  const panel = retirement?"retirements":tab==="competitors"?"competitors":"knowledge";
  const {data,error,retry,pending} = useSeoRead<PlatformPanel>("/api/seo/platform/"+panel,{showFeedback:false});
  const title = retirement ? labels.retirements : "SEO 研究与运营";
  const timing = retirement ? "快照日期按北京时间，流量与上线天数按洛杉矶日期" : panel==="knowledge"?labels.saved+" (Asia/Shanghai)":labels.timeNote;
  return <main className={s.root}>
    <PageHeader active={retirement?"retirements":"knowledge"} planWeek={initial.planWeek}/>
    <div className={s.canvas}>
      <header className={s.header}>
        <div><h1>{title}</h1>{!daily && <p>{labels.readOnly} · {timing} · {value(data?.sourceDay,"等待首个已核快照")}</p>}</div>
        {!daily && <span className={s.badge}>{data?statusLabel(data.status):error?labels.failed:labels.loading}</span>}
      </header>
      {!retirement && <nav className={s.sections} aria-label="SEO 研究与运营">
        {Object.entries({brand:"品牌知识库",competitors:"竞品分析",rules:"数据与规范",daily:"每日 SEO 事项"}).map(([id,label])=>{
          const params=new URLSearchParams({tab:id});
          for(const key of ["site","country","q","planWeek"] as const) if(context[key])params.set(key,context[key]);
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
