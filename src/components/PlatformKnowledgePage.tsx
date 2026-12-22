"use client";

import { useEffect, useState, type ReactNode } from "react";
import { SeoAnchor } from "./SeoAnchor";
import Link from "@/components/AppLink";
import { PageHeader } from "./PageHeader";
import { loopLabels as labels } from "@/lib/loop-labels";
import type { PlatformKind, PlatformPanel } from "@/lib/platform-snapshot";
import s from "./PlatformKnowledgePage.module.css";

type Row = Record<string, unknown>;
const row = (value: unknown): Row => value && typeof value === "object" && !Array.isArray(value) ? value as Row : {};
const rows = (value: unknown): Row[] => Array.isArray(value) ? value.map(row) : [];
const value = (item: unknown, fallback = "—") => typeof item === "string" && item ? item : fallback;
const number = (item: unknown) => typeof item === "number" && Number.isFinite(item) ? item.toLocaleString("en-US") : "—";
const strings = (item: unknown) => Array.isArray(item) ? item.filter((x): x is string => typeof x === "string") : [];
const statusLabel = (item: unknown) => ({ protected: "已保护", protect: "保留", rewrite: "重写", merge: "合并", "301": "301 跳转", "410": "410 退役", optimize: "优化", redirect: "301 跳转", pending: "待核", hold: "暂缓", planned: "已规划", eligible: "符合条件", verified: "已核验", complete: "已完成", collecting: "采集中", partial: "部分完成", blocked: "已阻塞", missing: "缺失", unknown: "未知", upcoming: "待开始" } as Record<string, string>)[typeof item === "string" ? item : ""] || value(item);
const batchStatusLabel = (item: unknown) => ({ planned_review_only: "计划核验", in_review: "核验中", staged: "待 staging 审批", approved: "已批准", held: "已暂缓" } as Record<string, string>)[typeof item === "string" ? item : ""] || value(item);

function Card({ title, children }: { title: string; children: ReactNode }) {
  return <section className={s.card}><h2>{title}</h2>{children}</section>;
}
function Metrics({ data, items }: { data: Row; items: [string, string][] }) {
  return <div className={s.metrics}>{items.map(([label, key]) => <div className={s.metric} key={key}><b>{number(data[key])}</b><span>{label}</span></div>)}</div>;
}
type Context = { site: string; country: string; q: string; tab: string };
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
    return <p key={id}><Link href={"/library?"+params}><bdi>{value(t.query)}</bdi> · {value(t.country)}</Link> · {id}</p>;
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
  "verbatim-query":"搜索原词","query-language":"原词语种","target-page":"目标页","local-market-proof":"当地市场证据",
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

function Competitors({ data, initial }: { data: PlatformPanel; initial: Context }) {
  const sites = rows(data.research);
  const [site, change] = useState(sites.some(item=>item.siteDomain===initial.site) ? initial.site : flatkey);
  const [q, setQ] = useState(initial.q);
  const [country, setCountry] = useState(initial.country);
  const selection = sites.find(x => x.siteDomain === site);
  const items = rows(selection?.items);
  const results = items.filter(item => (!country || item.country === country) &&
    [item.id, item.query, item.pageUrl, ...rows(item.organic10).map(page => page.url)]
      .some(x => value(x, "").toLowerCase().includes(q.toLowerCase())));
  const sources = site === flatkey ? rows(data.sources) : rows(selection?.competitors);
  const [sample, setSample] = useState("");
  const visible = sources.filter(item => JSON.stringify(item).toLowerCase().includes(sample.toLowerCase()));
  const query = new URLSearchParams({ site, country, q, mode:"research" });
  return <div className={s.stack}>
    <SiteTabs sites={sites} site={site} change={next => { change(next); setQ(""); setCountry(""); setSample(""); }} />
    <div className={s.tabs}>
      <Link href={"/library?" + query}>查看 TopicMap</Link>
      <Link href={"/knowledge?site=" + encodeURIComponent(site)}>品牌知识库</Link>
      {site === flatkey && <Link href={"/backlinks?" + new URLSearchParams({view:"all",country,term:q})}>外链库</Link>}
    </div>
    <Metrics data={row(selection?.coverage)} items={[["研究记录", "records"], ["有搜索量", "volume"], ["自然前十完整", "organic10"], ["前五已分析", "analysis5"]]} />
    <Card title="关键词与竞争页面">
      <div className={s.toolbar}>
        <input aria-label="搜索关键词或网址" placeholder="原词、网址或任务编号" value={q} onChange={e => setQ(e.target.value)}/>
        <select aria-label="国家" value={country} onChange={e => setCountry(e.target.value)}>
          <option value="">所有国家</option>
          {[...new Set([country,...items.map(item => value(item.country, ""))])].filter(Boolean).sort().map(name => <option key={name}>{name}</option>)}
        </select>
        <button onClick={() => {setQ("");setCountry("");}}>重置</button>
      </div>
      <Records key={JSON.stringify([site,country,q])} list={results} render={(item,i) => {
        const raw = value(item.query,""), market = value(item.country,"");
        const library = new URLSearchParams({site,country:market,q:raw,exact:"1",mode:"research"});
        return <details className={s.details} key={value(item.id) + i}>
          <summary><strong><bdi>{raw || "原词待核"}</bdi></strong> · {value(item.queryLanguage,"未知")} / {market || "未知"} · {value(item.pageType)}</summary>
          <div className={s.chips}>
            <span>搜索量 {number(item.volume)}</span><span>难度 {number(item.difficulty)}</span>
            <span>自然结果 {number(rows(item.organic10).length)} / 10</span><span>分析 {number(item.analysis5)} / 5</span>
          </div>
          <p>来源日期 {value(item.metricDate)} · {value(item.id)}</p>
          <p>目标页 <External url={item.pageUrl}/></p>
          <div className={s.tabs}><Link href={"/library?" + library}>总词库原词</Link>
            {site === flatkey && raw && <Link href={"/backlinks?" + new URLSearchParams({view:"all",term:raw,country:market})}>核对外链</Link>}</div>
          {rows(item.organic10).map((page,j) => <p key={j}>{number(page.rank)} · <External url={page.url}/></p>)}
          {strings(item.relatedPages).map(url => <p key={url}>相关页 · <External url={url}/></p>)}
          {!!strings(item.gaps).length && <small>待核 · {strings(item.gaps).join(" / ")}</small>}
        </details>;
      }}/>
    </Card>
    {site === flatkey && <Metrics data={row(data.stats)} items={[["竞品站点", "sites"], ["站点地图页面", "sitemapUrls"], ["已读公开样本", "sampleCount"]]} />}
    <MarketNetwork key={site} market={selection}/>
    <Card title="竞品公开样本">
      <div className={s.toolbar}><input aria-label="搜索竞品样本" placeholder="竞品、页面类型或标题" value={sample} onChange={e => setSample(e.target.value)}/></div>
      {!visible.length && <p className={s.empty}>当前范围暂无匹配样本。</p>}
      <div className={s.competitorGrid}>{visible.map(source => <article key={value(source.name)} className={s.competitor}>
        <div className={s.row}><h3>{value(source.name)}</h3><span>样本 {number(source.sampleCount)}</span></div>
        {site === flatkey && <p>站点地图 {number(source.sitemapUrls)} · {source.delta == null ? "暂无可比上周" : "变动 " + number(source.delta)}</p>}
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
      <select aria-label="所属模块" value={group} onChange={e=>choose(e.target.value)}>
        <option value="">全部模块</option>
        {Object.entries(modules).map(([id,name])=><option key={id} value={id}>{name} · {tasks.filter(t=>t.module===id).length}</option>)}
      </select>
    </div>
    <Records list={visible} key={JSON.stringify([q,group])} render={t=><div key={value(t.taskId)} className={s.tableRow}>
      <Link href={"/work/" + encodeURIComponent(value(t.taskId))}>{value(t.taskId)}</Link>
      <span>{modules[value(t.module)] || value(t.module)} · {statusLabel(t.status)}</span>
      <span>{value(t.dueAt).slice(0,10)}</span>
      <div><External url={t.pageUrl}/>{strings(t.sourceTaskIds).map(id=><p key={id}>{id}</p>)}</div>
    </div>}/>
  </Card>;
}
function Knowledge({ data, initial }: {data: PlatformPanel; initial: Context}) {
  const [tab,setTab] = useState(initial.tab === "rules" ? "rules" : "brand");
  const [site,choose] = useState(rows(data.brands).some(item=>item.siteDomain===initial.site) ? initial.site : flatkey);
  const brand = row(data.brand), rules = row(data.rules);
  const brands = rows(data.brands), selected = brands.find(item=>item.siteDomain===site);
  const pmf = row(selected?.pmf || (site === flatkey ? brand.pmf : undefined));
  const fields = {who:"面向谁", where:"市场", doWhat:"用户任务", how:"实现方式", why:"选择理由"};
  return <div className={s.stack}>
    <div className={s.tabs}>
      {Object.entries({brand:"品牌知识库",rules:"规范知识库"}).map(([id,title])=>
        <button key={id} aria-pressed={id===tab} className={id===tab?s.tabActive:s.tab} onClick={()=>setTab(id)}>{title}</button>)}
    </div>
    {tab==="brand" ? <>
      <SiteTabs sites={brands} site={site} change={choose}/>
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
          <Link href={"/competitors?site="+encodeURIComponent(site)}>关联竞品</Link>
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
      <Card title="现有定时任务">
        {rows(rules.jobs).map(job=><div key={value(job.id)} className={s.tableRow}>
          <b>{value(job.label)}</b><span>{value(job.frequency)}</span>
          <span>{statusLabel(job.status)}</span><small>{value(job.repair,"配置核验与当次执行结果分别记录")}</small>
        </div>)}
      </Card>
      <Card title="规范字段与恢复规则">
        {rows(rules.rules).map(rule=><div key={value(rule.id)} className={s.tableRow}>
          <b>{value(rule.label)}</b><span>{statusLabel(rule.status)} · {value(rule.lastVerified)}</span>
          <p>{value(rule.fields)}</p><div>{value(rule.repair)}<p><small>{value(rule.source)} · {strings(rule.gaps).join(" / ")}</small></p></div>
        </div>)}
      </Card>
      <WorkflowEvidence data={data}/>
      <Queue workflow={row(data.workflow)}/>
    </>}
  </div>;
}

function Batches({data}: {data: PlatformPanel}) {
  const plans = rows(data.batchPlans);
  const [selected,choose] = useState("");
  const plan = plans.find(p=>p.cohortId===selected) || row(data.batchPlan);
  return <Card title="分批核验">
    {plans.length>1 && <div className={s.toolbar}><select aria-label="选择批次" value={value(plan.cohortId)} onChange={e=>choose(e.target.value)}>
      {plans.map(p=><option key={value(p.cohortId)} value={value(p.cohortId)}>{value(p.sourceDay)} · {number(p.plannedCount)} 页</option>)}
    </select></div>}
    <div className={s.batchIntro}>
      <strong>共 {number(plan.plannedCount)} 页 · 已核 {number(plan.reviewedCount)} 页</strong>
      <span>后续每轮不足 40 页当天核验，达到 40 页分五个工作日。按原批次保留每页证据。</span>
      <span className={s.warning}>此处只读。301 和 410 都需核实流量、链接、转化及恢复方案，经预发验收和批准后才能执行。</span>
    </div>
    <div className={s.batchGrid}>{rows(plan.batches).map(batch=>
      <details className={s.batchCard} key={value(batch.batchId)}>
        <summary><span>{value(batch.scheduledDate)}</span><b>{number(batch.plannedCount)} 页</b><em>{batchStatusLabel(batch.status)}</em></summary>
        <div className={s.batchMeta}><span>已核 {number(batch.reviewedCount)}</span><span>保护 {number(batch.protectedCount)}</span><span>待核 {number(batch.pendingCount)}</span></div>
        <div className={s.batchItems}>{rows(batch.items).map(item=>{
          const proof=row(item.evidence);
          return <div key={value(item.path)}>
            <External url={item.url}>{value(item.path)}</External>
            <small>{item.evidenceCurrent===true?statusLabel(item.decision):"待核"} · {value(item.reviewedAt).slice(0,10)}</small>
            {proof.http!=null && <small>HTTP {number(proof.http)} · {Object.entries(row(proof.flags)).filter(([,ok])=>ok===true).map(([key])=>key).join(" / ")}</small>}
            {!!strings(proof.gaps).length && <small>缺项 · {strings(proof.gaps).join(" / ")}</small>}
          </div>;
        })}</div>
      </details>)}</div>
  </Card>;
}

function DetailList({ title, list, action }: { title: string; list: Row[]; action: string }) {
  const [query, setQuery] = useState("");
  const visible = list.filter(item => JSON.stringify(item).toLowerCase().includes(query.toLowerCase()));
  const latest = (item: Row) => {
    const evidence = row(item.evidence);
    const date = value(evidence.checkedAt || item.reviewedAt || item.updatedAt).slice(0, 10);
    const metrics = [["浏览", item.views], ["点击", item.clicks], ["展示", item.impressions], ["转化", item.conversions], ["HTTP", evidence.http]]
      .filter(([, count]) => count != null).map(([label, count]) => `${label} ${number(count)}`);
    return [date && `核验 ${date}`, ...metrics].filter(Boolean).join(" · ") || "暂无最新数据";
  };
  return <Card title={title}>
    <div className={s.toolbar}><input aria-label="搜索链接详情" placeholder="搜索链接、语言或处理状态" value={query} onChange={e => setQuery(e.target.value)} /></div>
    <Records list={visible} render={(item, index) => {
      const href = item.url || item.path;
      const path = value(item.path || item.url);
      const plan = item.action || item.recommendation || item.decision || action;
      const state = item.status || (item.evidenceCurrent === true ? "verified" : "pending");
      return <details className={s.details} key={path + index}>
        <summary><External url={href}>{path}</External></summary>
        <div className={s.detailGrid}>
          <span>链接</span><External url={href}>{path}</External>
          <span>语言</span><b>{value(item.language || item.locale)}</b>
          <span>处理方案</span><b>{statusLabel(plan)}</b>
          <span>处理状态</span><b>{statusLabel(state)}</b>
          <span>最新数据</span><b>{latest(item)}</b>
        </div>
        {value(item.reason, "") !== "—" && <p>原因 · {value(item.reason)}</p>}
        {value(item.target, "") !== "—" && <p>目标页 · <External url={item.target} /></p>}
      </details>;
    }} />
  </Card>;
}

function RetirementsLegacy({data}: {data: PlatformPanel}) {
  const [kind,setKind]=useState(""), [state,setState]=useState(""), [query,setQuery]=useState("");
  const [language,setLanguage]=useState("");
  const list=rows(data.rows);
  const options = {blog:"博客",tool:"工具",model:"模型"};
  const visible = list.filter(r=>(!kind||r.kind===kind)&&(!state||r.status===state)&&
    (!language||r.language===language)&&[r.path,r.target,r.reason,r.recommendation].some(x=>value(x,"").toLowerCase().includes(query.toLowerCase())));
  const merges=row(row(data.mergeObservations).counts);
  return <div className={s.stack}>
    <Metrics data={row(data.stats)} items={[["60 天扫描页面","blogTools"],["待核候选","pending"],["仅优化的模型页","protectedModels"],["已登记 301","redirect"],["符合退役条件","eligible"]]}/>
    <Batches data={data}/>
    <Card title="模型页优化阶段">
      <Metrics data={row(data.modelPhases)} items={[["持续观察","monitor"],["改善可见性","visibility"],["核对覆盖","verify_coverage"]]}/>
    </Card>
    <Card title="301 合并观察 · 7 / 14 / 28 天">
      <Metrics data={merges} items={[["未到期","notDue"],["已读回","read"],["待补","pending"],["待核流量","checkTraffic"]]}/>
    </Card>
    <Card title="逐页核查与处理建议">
      <div className={s.toolbar}>
        <input aria-label="搜索页面" placeholder="路径、目标页或原因" value={query} onChange={e=>setQuery(e.target.value)}/>
        <select aria-label="页面类型" value={kind} onChange={e=>setKind(e.target.value)}>
          <option value="">所有页面</option>{Object.entries(options).map(([id,name])=><option key={id} value={id}>{name}</option>)}
        </select>
        <select aria-label="语言" value={language} onChange={e=>setLanguage(e.target.value)}>
          <option value="">全部语言</option>{[...new Set(list.map(r=>value(r.language,"")))].filter(Boolean).sort().map(id=><option key={id}>{id}</option>)}
        </select>
        <select aria-label="核查状态" value={state} onChange={e=>setState(e.target.value)}>
          <option value="">全部状态</option>{[...new Set(list.map(r=>value(r.status)))].sort().map(id=><option key={id} value={id}>{statusLabel(id)}</option>)}
        </select>
        <button onClick={()=>{setKind("");setState("");setQuery("");setLanguage("");}}>重置</button>
      </div>
      <p className={s.note}>“—” 表示证据缺失，0 表示已核实为零。</p>
      <Records list={visible} key={JSON.stringify([kind,state,query,language])} render={r=>
        <details key={value(r.path)} className={s.details}>
          <summary>{statusLabel(r.status)} · {value(r.language)} · {value(r.path)}</summary>
          <p>建议 {statusLabel(r.recommendation)} · 依据 {value(r.reason)} · 页龄 {number(r.age)} 天</p>
          <div className={s.chips}>
            {Object.entries({views:"浏览",clicks:"点击",impressions:"展现",inbound:"外链",internal:"内链",conversions:"转化"}).map(([id,label])=>
              <span key={id}>{label} {number(r[id])}</span>)}
          </div>
          <External url={"https://flatkey.ai"+value(r.path)}/>
          {typeof r.target==="string" && <p>目标页 · <External url={r.target.startsWith("/")?"https://flatkey.ai"+r.target:r.target}/></p>}
        </details>}/>
    </Card>
  </div>;
}

function Retirements({data}: {data: PlatformPanel}) {
  const [tab, setTab] = useState<"merge" | "retire" | "model">("retire");
  const list = rows(data.rows);
  const merges = row(row(data.mergeObservations).counts);
  const plans = rows(data.batchPlans);
  const plan = plans[0] || row(data.batchPlan);
  const retirementItems = rows(plan.batches).flatMap(batch => rows(batch.items).map(item => ({ ...item, batchId: batch.batchId })));
  const mergeItems = list.filter(item => ["301", "redirect", "merge"].includes(value(item.recommendation || item.decision)) || item.kind === "merge");
  const modelItems = list.filter(item => item.kind === "model" || ["optimize", "protect", "protected"].includes(value(item.recommendation || item.decision)));
  return <div className={s.stack}>
    <div className={s.actionTabs} role="tablist" aria-label="页面处理类型">
      {([["merge", "301合并"], ["retire", "410废弃"], ["model", "模型优化"]] as const).map(([id, label]) =>
        <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? s.tabActive : s.tab} onClick={() => setTab(id)}>{label}</button>)}
    </div>
    {tab === "retire" ? <>
      <Metrics data={plan} items={[["总量", "plannedCount"], ["已处理", "reviewedCount"]]} />
      <DetailList title="410 废弃链接详情" list={retirementItems} action="410" />
    </> : tab === "merge" ? <>
      <Metrics data={merges} items={[["未到期", "notDue"], ["已读回", "read"], ["待补", "pending"], ["待核流量", "checkTraffic"]]} />
      <DetailList title="301 合并链接详情" list={mergeItems} action="301" />
    </> : <>
      <Metrics data={row(data.modelPhases)} items={[["持续观察", "monitor"], ["改善可见性", "visibility"], ["核对覆盖", "verify_coverage"]]} />
      <DetailList title="模型优化链接详情" list={modelItems} action="optimize" />
    </>}
  </div>;
}
export function PlatformKnowledgePage({ kind, initial }: { kind: PlatformKind; initial: Context }) {
  const [data, setData] = useState<PlatformPanel | null>(null), [error, setError] = useState(false);
  useEffect(() => { const controller = new AbortController(); fetch("/api/seo/platform/" + kind, { cache: "no-store", credentials: "same-origin", signal: controller.signal }).then(response => response.ok ? response.json() as Promise<PlatformPanel> : Promise.reject(new Error("read_failed"))).then(setData).catch(() => { if (!controller.signal.aborted) setError(true); }); return () => controller.abort(); }, [kind]);
  const title = kind === "competitors" ? labels.competitors : kind === "retirements" ? labels.retirements : labels.knowledge;
  return <main className={s.root}><PageHeader active={kind}/><div className={s.canvas}><header className={s.header}><div><p className={s.eyebrow}>Flatkey SEO · {title}</p><h1>{title}</h1><p>{labels.readOnly} · {labels.timeNote} · {value(data?.sourceDay, "等待首个已核快照")}</p></div><span className={s.badge}>{data ? statusLabel(data.status) : error ? labels.failed : labels.loading}</span></header>{!data || data.status === "absent" ? <Card title="暂无可展示快照"><p>{strings(data?.issues).join(" · ") || (error ? labels.failed : labels.loading)}</p></Card> : kind === "competitors" ? <Competitors data={data} initial={initial}/> : kind === "knowledge" ? <Knowledge data={data} initial={initial}/> : <Retirements data={data}/>} </div></main>;
}
