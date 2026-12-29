"use client";

import { useRef, useState } from "react";
import { ArrowUpRight, Search } from "lucide-react";
import type { ColdLibraryReport } from "@/lib/cold-library";
import { coldSiteInfo } from "@/lib/keyword-library-sites";
import { seoTablePage } from "@/lib/seo-table-page";
import Link from "./AppLink";
import { DirectorySelect } from "./DirectorySelect";
import { FeedbackButton } from "./FeedbackButton";
import { PageHeader } from "./PageHeader";
import { PageLoading } from "./PageLoading";
import { SeoAnchor } from "./SeoAnchor";
import type { SiteDashboard } from "@/lib/services/cold-site-dashboard";
import { SeoTablePagination } from "./SeoTablePagination";
import { useSeoRead } from "./useSeoAnalytics";
import s from "./ColdLibrary.module.css";

type Response = { record: { revision: number; digest: string; report: ColdLibraryReport } | null;
  reviews?: SiteDashboard[] };
type Site = ColdLibraryReport["sites"][number];
const count = (value: number | null) => value == null ? "待核" : value.toLocaleString("zh-CN");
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
type Entry = {
  host: string; name: string; status: string; submitted: boolean | null;
  href: string | null; date: string | null; notes: string[]; home: boolean;
};

const cycleClock = new Intl.DateTimeFormat("sv-SE", {
  timeZone:"Asia/Shanghai", year:"numeric", month:"2-digit", day:"2-digit", hour:"2-digit", minute:"2-digit",
});
const cycleStatus = {
  fresh:"待核实",hold:"暂缓","free-ready":"待核对表单","paid-review":"待审核报价",
  "status-only":"待核实",uncertain:"结果待核",submitted:"已提交",
  "confirmation-pending":"待确认",existing:"已有条目",rejected:"未通过",live:"已上线",
};
const cycleReason:Record<string,string> = {
  "adult-content-policy":"需核实内容政策","adult-content-policy-and-history":"需核实内容政策和历史记录",
  "verification-required-and-public-history-unknown":"需验证并核对历史记录",
  "listing-license-and-final-form":"需核实授权和表单","account-required-and-license-eligibility-unverified":"需核实账号和授权资格",
  "badge-required-and-paid-value-unknown":"要求徽章，付费价值待核","account-required":"需验证账号",
  "verification-required":"需核实收录条件","confirmation-email-reply-required":"需回复确认邮件",
};

function entries(domain: string, site?: Site, review?: SiteDashboard, cycle?: ColdLibraryReport["cycle"]) {
  const home = "https://" + domain + "/";
  const items = new Map<string, Entry>();
  const historical = new Set(review?.history?.map(row => row.publisher));
  for (const row of review?.rows ?? []) {
    if (row.target && row.target !== home) continue;
    const href = row.status==="live" && row.target===home && row.bound ? listingHref(row.publisher,row.listing) : null;
    const status = row.status === "live" && !href ? "待核实" :
      ({candidate:"候选", contacted:"已联系", paused:"暂停"} as Record<string,string>)[row.status] ?? stages[row.status] ?? "待核实";
    const submitted = row.submissionStatus === "OK" || row.status === "submitted" || !!href ? true : null;
    items.set(row.publisher, {host:row.publisher, name:row.publisher, status, submitted, href, home:row.target===home,
      date:row.placementDate ?? null, notes:[row.target === home && row.bound ? "已核实绑定" : "目标页绑定待核"]});
  }
  for (const row of site?.rows ?? []) {
    const current = items.get(row.host);
    if (current) {
      current.name = row.name;
      if (!current.home && !historical.has(row.host) && row.submitted === true) current.submitted = true;
      continue;
    }
    if (historical.has(row.host)) continue;
    const listing = listingHref(row.host, row.listingUrl);
    const status = row.listingUrl && !listing ? "待核实" : row.stage==="live" ? "待核实" : stages[row.stage] ?? "待核实";
    const notes = [...new Set([row.reason, ...row.holds].map(key => reasons[key]).filter(Boolean))];
    if (row.listingUrl && !listing) notes.push("链接待核");
    if (listing && row.reason === "independent-listing") notes.push("独立核实");
    items.set(row.host, {host:row.host,name:row.name,status,submitted:row.submitted,href:null,home:false,date:row.observedAt,notes});
  }
  const latest:Entry[]=[];
  for (const row of cycle?.rows ?? []) {
    if(row.site!==domain || row.historyOnly || row.target!==home) continue;
    const prior=items.get(row.publisher);
    const href=row.status==="live" && row.reservation && row.evidenceHash ? listingHref(row.publisher,row.listing) : null;
    if(prior?.home && (prior.href || prior.submitted && !row.reservation))continue;
    const status=row.status==="live"&&!href?"待核实":cycleStatus[row.status];
    const submitted=href || row.status==="submitted" || row.confirmedSubmission ? true : prior?.home ? prior.submitted : null;
    const notes=row.reasons.map(reason=>cycleReason[reason]??reasons[reason]??"待核实");
    latest.push({host:row.publisher,name:prior?.name??row.publisher,home:true,status,submitted,href,
      date:row.observedAt,notes:[...new Set(notes)]});
    items.delete(row.publisher);
  }
  return [...latest.sort((a,b)=>Number(!!b.date)-Number(!!a.date)),...items.values()];
}

const filters = [
  { value: "all", label: "全部目录", matches: (_row: Entry) => true },
  { value: "unknown", label: "目标待核", matches: (row: Entry) => !row.home },
  { value: "submitted", label: "有提交记录", matches: (row: Entry) => row.home && row.submitted === true },
  { value: "hold", label: "暂缓", matches: (row: Entry) => row.status === "暂缓" },
  { value: "live", label: "已上线", matches: (row: Entry) => !!row.href },
  { value: "existing", label: "已有条目", matches: (row: Entry) => row.status === "已有条目" },
  { value: "excluded", label: "已排除", matches: (row: Entry) => ["无效", "不适用", "已排除"].includes(row.status) },
];

function listingHref(host: string, listingUrl: string | null) {
  if (!listingUrl) return null;
  try {
    const url = new URL(listingUrl);
    if (url.protocol !== "https:" || url.username || url.password || url.port || url.search || url.hash ||
        url.pathname === "/" || (url.hostname === "github.com" ? "github.com/"+url.pathname.split("/").slice(1,3).join("/").toLowerCase() : url.hostname.replace(/^www\./, "")) !== host) return null;
    return url.href;
  } catch { return null; }
}

function DirectoryRow({ row }: { row: Entry }) {
  return <tr>
    <th scope="row"><bdi>{row.name}</bdi>{row.name !== row.host && <small>{row.host}</small>}</th>
    <td><strong data-live={!!row.href}>{row.status}</strong>
      {row.submitted && row.status !== "已提交" && <small>有提交记录</small>}
      {!row.home && <small>目标页待核</small>}
    </td>
    <td>{row.href && <SeoAnchor href={row.href} target="_blank" rel="noopener noreferrer nofollow" className={s.listing}
      aria-label={`查看 ${row.name} 的上线页（新窗口）`}>查看上线页 <ArrowUpRight size={14} aria-hidden /></SeoAnchor>}
      <details><summary>详情</summary>
        <small>{row.notes.join(" · ")}</small>
        <small>{row.date ? <time dateTime={row.date}>{row.date.includes("T") && Number.isFinite(Date.parse(row.date)) ? cycleClock.format(new Date(row.date))+" 北京时间" : row.date}</time> : "日期待核"}</small>
      </details>
    </td>
  </tr>;
}

function Directory({ domain, rows, cutoff, updatedAt }: { domain: string; rows: Entry[]; cutoff?:string; updatedAt?:string }) {
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const heading = useRef<HTMLHeadingElement>(null);
  const selected = filters.find(item => item.value === filter) ?? filters[0];
  const term = query.trim().toLowerCase();
  const matches = rows.filter(row => selected.matches(row)
    && (row.name.toLowerCase().includes(term) || row.host.toLowerCase().includes(term)));
  const pagination = seoTablePage(matches, page);
  const home = rows.filter(row=>row.home);
  const submitted = home.filter(row=>row.submitted===true).length;
  const live = home.filter(row=>row.href).length;
  const unknown = rows.length-home.length;
  const filtered = filter !== "all" || !!term;
  return <section aria-labelledby="directory-heading" className={s.panel}>
    <div className={s.toolbar}>
      <h2 id="directory-heading" tabIndex={-1} ref={heading}><code>https://{domain}/</code> <span role="status">{filtered ? "匹配 " : "首页 "}{count(filtered ? matches.length : home.length)} 条</span>
        {updatedAt && <small>目录更新 <time dateTime={updatedAt}>{cycleClock.format(new Date(updatedAt)).slice(0,10)}</time></small>}
        {(cutoff || submitted || live) ? <small>{cutoff && "截至 "+cutoff+" · "}已提交 {submitted} · 已上线 {live}</small> : null}
        {unknown>0&&<small>目标待核 {unknown} 条</small>}</h2>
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
    </div> : <table className={s.table} aria-label={domain + " 的目录明细"}>
      <thead><tr>{["目录名称", "提交状态", "详情"].map(label =>
        <th key={label} scope="col">{label}</th>)}</tr></thead>
      <tbody>{pagination.rows.map(row => <DirectoryRow key={row.host} row={row} />)}</tbody>
    </table>}
    <SeoTablePagination pagination={pagination} onPage={next => {
      setPage(next);
      heading.current?.focus();
    }} />
  </section>;
}

function SiteView({ report, requestedSite, planWeek, reviews }: { report?: ColdLibraryReport;
  requestedSite: string; planWeek?: string; reviews?: SiteDashboard[] }) {
  const sites = Object.keys(coldSiteInfo).filter(domain => domain !== "jev-llm.com" && domain !== "mochichatbot.com");
  const lists = new Map(sites.map(domain => {
    const site = report?.sites.find(item => item.site === domain);
    const review = reviews?.find(item => item.site === domain);
    const rows = entries(domain, site, review, report?.cycle);
    const total = rows.filter(row=>row.home).length;
    const current = report?.cycle?.rows.filter(row=>row.site===domain && !row.historyOnly) ?? [];
    const updated = current.some(row=>row.confirmedSubmission || ["submitted","live"].includes(row.status));
    const updatedAt = current.length ? report?.cycle?.observedAt : undefined;
    const cutoff = updated ? undefined : review?.cutoff;
    return [domain, { rows, cutoff, updatedAt, total: rows.length || review ? total : site?.counts.directories ?? null }];
  }));
  const selected = lists.get(requestedSite);
  return <>
    <nav className={s.sites} aria-label="选择站点">
      {sites.map(domain => {
        const params = new URLSearchParams({ site: domain });
        if (planWeek && /^(?:past|\d{4}-\d{2}-\d{2})$/.test(planWeek)) params.set("planWeek", planWeek);
        return <Link key={domain} href={"/cold-library?" + params} prefetch={false} scroll={false}
          aria-current={domain === requestedSite ? "page" : undefined}>
          {coldSiteInfo[domain as keyof typeof coldSiteInfo].label}<span>{count(lists.get(domain)?.total ?? null)}</span>
        </Link>;
      })}
    </nav>
    {!selected ? <div className={s.empty} role="alert">目录库没有这个站点，请从上方选择。</div> :
      selected.total === null ? <div className={s.empty} role="status">本站暂无目录清单，提交和上线情况待核实。</div> :
      <Directory key={requestedSite} domain={requestedSite} rows={selected.rows} cutoff={selected.cutoff} updatedAt={selected.updatedAt} />}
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
      {refreshing && <span role="status">正在刷新…</span>}
    </header>
    {loading ? <PageLoading label="正在读取冷启动目录…" /> :
      error || (record !== null && !valid) ?
        <div className={s.empty} role="alert">无法读取目录，请检查登录状态后重试。
          <FeedbackButton onClick={retry}>重试</FeedbackButton>
        </div> :
        <SiteView report={report} requestedSite={site} planWeek={planWeek} reviews={data?.reviews} />}
  </main>;
}
