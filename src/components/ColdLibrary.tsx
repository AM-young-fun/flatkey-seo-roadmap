"use client";

import { useRef, useState } from "react";
import { ArrowUpRight, CircleAlert, Search } from "lucide-react";
import type { ColdLibraryReport } from "@/lib/cold-library";
import { coldSiteInfo } from "@/lib/keyword-library-sites";
import { observationStamp } from "@/lib/reporting-clock";
import { seoTablePage } from "@/lib/seo-table-page";
import Link from "./AppLink";
import { DirectorySelect } from "./DirectorySelect";
import { FeedbackButton } from "./FeedbackButton";
import { PageHeader } from "./PageHeader";
import { PageLoading } from "./PageLoading";
import { SeoAnchor } from "./SeoAnchor";
import { AttributionState } from "./AttributionState";
import { ColdValuationPanel } from "./ColdValuation";
import type { ColdValuationCard } from "@/lib/cold-valuation";
import type { SiteDashboard } from "@/lib/services/cold-site-dashboard";
import type { DashboardControls } from "@/lib/services/cold-site-controls";
import type { SessionCard } from "@/lib/services/cold-site-attribution";
import { ColdSiteReviewPanel } from "./ColdSiteReviewPanel";
import { SeoTablePagination } from "./SeoTablePagination";
import { useSeoRead } from "./useSeoAnalytics";
import s from "./ColdLibrary.module.css";

type Response = { record: { revision: number; digest: string; report: ColdLibraryReport } | null;
  valuation?: ColdValuationCard | null; reviews?: SiteDashboard[]; controls?: DashboardControls; sessions?: SessionCard[] };
type Site = ColdLibraryReport["sites"][number];
type Row = Site["rows"][number];
const count = (value: number | null) => value == null ? "待核" : value.toLocaleString("zh-CN");
const rate = (value: number | null) => value == null ? "待核" : (value * 100).toFixed(2) + "%";
const priceAssessment = (quote: Row["quote"]) => quote ? { label: "待核", reason: "仅有历史报价，缺少可比流量或同市场成本证据" } : { label: "免费或未记录", reason: "需核实当前免费条件" };
const stages: Record<string, string> = {
  unsubmitted: "未提交", review: "审核中", submitted: "已提交", paid: "付费目录", existing: "已有条目",
  live: "已上线", invalid: "无效", inapplicable: "不适用", excluded: "已排除",
  pending: "待核实", ready: "曾核实免费", completed: "已有条目",
};
const reasons: Record<string, string> = {
  existing: "已有条目", submitted: "已有提交记录", evidence: "需核对收录条件", account: "需验证账号",
  blocked: "入口访问受阻", expired: "收录条件待复核", safety: "需专项审核", ambiguous: "来源记录不一致",
  exchange: "要求互换资源", unavailable: "目录不可用", product: "产品类型不符", fee: "未确认免费入口",
  "vendor-overlap": "与服务商清单重复", ineligible: "不符合本站条件",
};
const filters: { value: string; label: string; matches: (row: Row) => boolean }[] = [
  { value: "all", label: "全部目录", matches: () => true },
  { value: "submitted", label: "有提交记录", matches: row => row.submitted === true },
  { value: "live", label: "历史已上线", matches: row => !!listingHref(row) },
  { value: "existing", label: "已有条目", matches: row => row.reason === "existing" || row.stage === "existing" },
  { value: "quote", label: "有历史报价", matches: row => !!row.quote },
  { value: "excluded", label: "已排除", matches: row => ["invalid", "inapplicable", "excluded"].includes(row.stage) },
];

function Vendor({ report }: { report: ColdLibraryReport }) {
  const vendor = report.submitDirs;
  const pending = !vendor.report || !vendor.deduplicated;
  const unmatched = report.sites.some(site => site.holds.includes("vendor-reconciliation"));
  return <section className={s.vendor} aria-label="Flatkey 的 SubmitDirs 交付记录">
    <div>
      <strong>Flatkey · SubmitDirs {vendor.plan}</strong>
      <span>已付 USD {vendor.paidUsd} · 承诺提交 {vendor.promised} 个目录（付费 {vendor.paidDirectories}，免费 {vendor.freeDirectories}）</span>
    </div>
    <div>
      <strong data-held={pending || unmatched}>
        {pending ? <><CircleAlert size={15} aria-hidden />{vendor.report ? "逐项报告待去重" : "待核对逐项报告并去重"}</>
          : unmatched ? "报告已去重，部分目录待匹配" : "逐项报告已核对并去重"}
      </strong>
      <span>{pending ? "交付量待核。历史上线记录不计入服务商交付。" :
        <>已核实提交 {count(vendor.verified)} 个 · 交付率 {rate(vendor.deliveryRate)}</>}</span>
    </div>
  </section>;
}

function Metrics({ site }: { site: Site }) {
  const c = site.counts;
  const laneSplit = c.directories === null ? "待核" : `${site.rows.filter(row => !row.quote).length} / ${site.rows.filter(row => !!row.quote).length}`;
  const items = [
    ["目录总数", count(c.directories), "符合条件 " + count(c.eligible)],
    ["免费/付费候选", laneSplit, "免费 / 付费"],
    ["已提交", count(c.submitted), "合格目录提交率 " + rate(site.submissionRate)],
    ["历史已上线", count(c.verified), "新增上线 " + count(c.newLive)],
    ["已有条目", count(c.existing), "按目录记录统计"],
    ["合格目录上线率", rate(site.verifiedRate), c.eligible === null ? "适用范围待核" : "仅统计符合条件的目录"],
    ["已提交目录上线率", rate(site.submittedLiveRate), c.submitted === null ? "提交总数待核" :
      "提交且上线 " + count(c.submittedLive) + " / " + count(c.submitted)],
  ];
  return <dl className={s.metrics}>
    {items.map(([label, value, detail]) => <div key={label}>
      <dt>{label}</dt><dd data-unknown={value === "待核"}>{value}<small>{detail}</small></dd>
    </div>)}
  </dl>;
}

function listingHref(row: Row) {
  if (!row.listingUrl) return null;
  try {
    const url = new URL(row.listingUrl);
    if (url.protocol !== "https:" || url.username || url.password || url.port || url.search || url.hash ||
        url.pathname === "/" || url.hostname.replace(/^www\./, "") !== row.host) return null;
    return url.href;
  } catch { return null; }
}

function DirectoryRow({ row }: { row: Row }) {
  const href = listingHref(row);
  const state = href && row.observedAt ? "observed" : row.listingUrl || row.submitted || row.stage === "live" || row.stage === "review"
    ? "partial" : row.observedAt && (row.stage === "excluded" || row.stage === "invalid" || row.stage === "inapplicable")
      ? "assessed" : "unknown";
  const label = href ? "历史已上线" : row.listingUrl || row.stage === "live" ? "待核实" : stages[row.stage] ?? "待核实";
  const notes = new Set([row.reason, ...row.holds].map(key => reasons[key]).filter(Boolean));
  const price = priceAssessment(row.quote);
  if (href && row.reason === "independent-listing") notes.add("独立核实");
  if (href && row.submitted) notes.add("有提交记录");
  return <tr>
    <th scope="row"><bdi>{row.name}</bdi><small>{row.host}</small></th>
    <td><strong data-live={!!href}>{label}</strong> · <AttributionState state={state}/>
      {notes.size > 0 && <small>{[...notes].join(" · ")}</small>}</td>
    <td><span className={s.mobile}>渠道类型与报价</span>{row.quote ? "付费 · " + row.quote.currency + " " + row.quote.amount.toFixed(2) : "免费或未记录"}
      <small>{price.reason}</small></td>
    <td><span className={s.mobile}>价格判断</span><strong data-price={price.label}>{price.label}</strong><small>{price.reason}</small></td>
    <td><span className={s.mobile}>记录日期</span>{row.observedAt ? <time dateTime={row.observedAt}>{row.observedAt}</time> : "日期待核"}</td>
    <td>{href ? <SeoAnchor href={href} target="_blank" rel="noopener noreferrer nofollow" className={s.listing}
      aria-label={`查看 ${row.name} 的历史上线页（新窗口）`}>查看上线页 <ArrowUpRight size={14} aria-hidden /></SeoAnchor> :
      <span className={s.muted}>{row.listingUrl ? "链接待核" : "暂无链接"}</span>}
      <small>同会话归因待核</small></td>
  </tr>;
}

function Directory({ site }: { site: Site }) {
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const heading = useRef<HTMLHeadingElement>(null);
  const selected = filters.find(item => item.value === filter) ?? filters[0];
  const term = query.trim().toLowerCase();
  const matches = site.rows.filter(row => selected.matches(row)
    && (row.name.toLowerCase().includes(term) || row.host.toLowerCase().includes(term)));
  const pagination = seoTablePage(matches, page);
  return <section aria-labelledby="directory-heading" className={s.panel}>
    <div className={s.toolbar}>
      <h2 id="directory-heading" tabIndex={-1} ref={heading}>目录明细 <span role="status">匹配 {count(matches.length)} 条</span></h2>
      <div className={s.controls}>
        <label><Search size={16} aria-hidden />
          <input type="search" aria-label="搜索目录名称或域名" placeholder="搜索目录名称或域名" value={query}
            onChange={event => { setQuery(event.target.value); setPage(1); }} />
        </label>
        <DirectorySelect label="筛选目录" value={selected.value} options={filters}
          onChange={value => { setFilter(value); setPage(1); }} />
      </div>
    </div>
    {!matches.length ? <div className={s.empty}>没有符合条件的目录。
      <FeedbackButton onClick={() => { setFilter("all"); setQuery(""); setPage(1); }}>清除筛选</FeedbackButton>
    </div> : <table className={s.table} aria-label={site.site + " 的目录明细"}>
      <thead><tr>{["目录名称", "历史状态", "历史报价", "价格判断", "记录日期", "上线证据"].map(label =>
        <th key={label} scope="col">{label}</th>)}</tr></thead>
      <tbody>{pagination.rows.map(row => <DirectoryRow key={row.key} row={row} />)}</tbody>
    </table>}
    <SeoTablePagination pagination={pagination} onPage={next => {
      setPage(next);
      heading.current?.focus();
    }} />
  </section>;
}

function TargetPages({ config, site, review }: { config: NonNullable<typeof coldSiteInfo[keyof typeof coldSiteInfo]>;
  site?: Site; review?: SiteDashboard }) {
  const evidenceCount = site?.rows.filter(row => !!listingHref(row)).length ?? null;
  const bindings = review?.rows.filter(row => row.bound);
  return <section className={s.targets} aria-labelledby="target-pages-heading">
    <div className={s.targetHeading}><h2 id="target-pages-heading">目标页冷启动进度</h2>
      <span>{config.targetPages.length} 个目标页 · {bindings ? `已核实绑定 ${bindings.length} 条` :
        evidenceCount === null ? "已上线证据待核" : `目录上线证据 ${evidenceCount} 条，目标页绑定待核`}</span></div>
    <div className={s.targetGrid}>
      {config.targetPages.map(target => {
        const matches = bindings?.filter(row => row.target === "https://" + review?.site + target.path);
        const state = matches?.length ? `已核实绑定 ${matches.length} 条` :
          review || evidenceCount === null ? "待核" : evidenceCount ? "有目录证据，目标页待绑定" : "暂无上线证据";
        return <article key={target.path} className={s.targetCard}>
          <strong>{target.label}</strong><code>{target.path}</code>
          <small>{target.intent}</small>
          <span data-unknown={state === "待核"}>{state}</span>
        </article>;
      })}
    </div>
  </section>;
}

function SiteView({ report, site, requestedSite, planWeek, valuation, reviews, controls, sessions }: { report?: ColdLibraryReport;
  site?: Site; requestedSite: string; planWeek?: string; valuation?: ColdValuationCard | null;
  reviews?: SiteDashboard[]; controls?: DashboardControls; sessions?: SessionCard[] }) {
  const review = reviews?.find(item => item.site === requestedSite);
  const config = Object.hasOwn(coldSiteInfo, requestedSite)
    ? coldSiteInfo[requestedSite as keyof typeof coldSiteInfo] : null;
  return <>
    <nav className={s.sites} aria-label="选择站点">
      {Object.keys(coldSiteInfo).map(domain => {
        const entry = report?.sites.find(candidate => candidate.site === domain);
        const current = reviews?.find(item => item.site === domain);
        const params = new URLSearchParams({ site: domain });
        if (planWeek && /^(?:past|\d{4}-\d{2}-\d{2})$/.test(planWeek)) params.set("planWeek", planWeek);
        return <Link key={domain} href={"/cold-library?" + params} prefetch={false} scroll={false}
          aria-current={domain === requestedSite ? "page" : undefined}>
          {coldSiteInfo[domain as keyof typeof coldSiteInfo].label}<span>{count(current ? current.summary.discovered : entry?.counts.directories ?? null)}</span>
        </Link>;
      })}
    </nav>
    {!config ? <div className={s.empty} role="alert">目录库没有这个站点，请从上方选择。</div> : <>
      <div className={s.policy}>
        <h2>{config.label} <small>{requestedSite}</small></h2>
        <p>{config.policy === "flatkey-complete" ? "Flatkey 保持完整冷启动计划。" : "优先免费目录。低价目录须先评估价值。"}
          不交换链接或徽章。</p>
      </div>
      <TargetPages config={config} site={site} review={review} />
      {review && <ColdSiteReviewPanel key={review.site} review={review}
        session={sessions?.find(item=>item.site===review.site)}
        controls={controls?.filter(item => item.site === review.site)}/>}
      {!site || site.counts.directories === null ? !review && <div className={s.empty} role="status">本站暂无目录清单，提交和上线情况待核实。</div>
        : <>
          <Metrics site={site} />
          <p className={s.note}>
            {site.policy === "free-first-value-review" && "历史清单只核查了免费渠道。"}
            目录上线以历史页面为据，已有条目单独统计。报价仅供参考。
          </p>
        </>}
      {requestedSite === "flatkey.ai" && report && <Vendor report={report} />}
      {requestedSite === "flatkey.ai" && <ColdValuationPanel value={valuation}/>}
      {site && site.counts.directories !== null && <Directory key={site.site} site={site} />}
    </>}
  </>;
}

export function ColdLibrary({ site = "flatkey.ai", planWeek }: { site?: string; planWeek?: string }) {
  const { data, error, loading, refreshing, retry } = useSeoRead<Response>("/api/seo/cold-library", { showFeedback: false });
  const record = data?.record;
  const report = record?.report;
  const valid = report?.schema === "cold-library-v1" && Array.isArray(report.sites) && report.sites.length === 6 && report.submitDirs;
  return <main className={s.shell}>
    <PageHeader active="cold-library" planWeek={planWeek} />
    <header className={s.heading}>
      <h1>冷启动目录库</h1>
      {record && valid && !error && <span>{refreshing ? "正在刷新…" : "只读"} · 第 {record.revision} 版 · 洛杉矶时间 <time dateTime={record.report.asOf}>
        {observationStamp(record.report.asOf)}</time></span>}
    </header>
    {loading ? <PageLoading label="正在读取冷启动目录…" /> :
      !error && record === null && !data?.reviews?.length ? <>
        <div className={s.empty} role="status">尚无已核实的目录记录。</div>
        {site === "flatkey.ai" && <ColdValuationPanel value={data?.valuation}/>}
      </> :
      error || (record !== null && !valid) ?
        <div className={s.empty} role="alert">无法读取目录，请检查登录状态后重试。
          <FeedbackButton onClick={retry}>重试</FeedbackButton>
        </div> :
        <SiteView report={report} site={report?.sites.find(item => item.site === site)} requestedSite={site}
          planWeek={planWeek} valuation={data?.valuation} reviews={data?.reviews} controls={data?.controls} sessions={data?.sessions} />}
  </main>;
}
