"use client";

import { useRef, useState } from "react";
import { ArrowUpRight, Search } from "lucide-react";
import type { ColdLibraryReport } from "@/lib/cold-library";
import { actionable, directoryOrder, directoryPublisher, poolForSite, progressForSite, progressRow, unfinished,
  type DirectoryPool, type ProgressRow, type QueueHold } from "@/lib/cold-directory-progress";
import { editorialLabels } from "@/lib/editorial-labels";
import { coldSiteInfo } from "@/lib/keyword-library-sites";
import { seoTablePage } from "@/lib/seo-table-page";
import submitDirs from "@/lib/submitdirs-directories.json";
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
  reviews?: SiteDashboard[]; pool?: DirectoryPool; holds?: Record<string, QueueHold> };
type Site = ColdLibraryReport["sites"][number];
const submitDirsHosts = new Set(Object.keys(submitDirs));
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
  href: string | null; source?: string | null; date: string | null; notes: string[]; home: boolean;
  progress?: ProgressRow; quote?: string;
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
  "entry-unavailable":"入口不可用","recurring-payment":"周期性费用","market-and-recurring-terms":"周期性费用",
  "free-listings-paused":"免费提交暂停","free-terms-unverified":"零成本待核",
  "paid-value-unverified":"付费价值待核","currency-and-value-unverified":"付费价值待核",
  "price-and-value-unverified":"付费价值待核","price-and-material-unverified":"价格待核",
  "required-badge-and-paid-value-unverified":"要求徽章，付费价值待核",
  "automation-prohibited":"站方禁用自动化","human-verification":"需人工验证",
  "editorial-rewrite":"素材不符要求","material-logo-url":"素材不符要求","material-logo-and-tagline":"素材不符要求",
  "product-fit":"产品契合度待核","history":"历史记录","account-unverified":"需验证账号",
  "required-badge-and-account":"需验证账号","submission-failed":"明确拒收","review-rejected":"未通过",
  "price-and-agreement-unverified":"价格待核","homepage-incompatible":"不适用",
  "email-required":"需回复确认邮件","product-fit-and-terms":"产品契合度待核",
  "product-fit-and-test-requirements":"产品契合度待核","auto-draft-material-and-history-unverified":"需核实收录条件",
  "form-requirements":"需核实授权和表单","site-daily-cap":"当日提交已达上限","material-unavailable":"凭证不全",
  "directory-quality":"需核实收录条件","price-confirmation":"价格待核","offer-conflict":"来源记录不一致",
  "terms":"零成本待核","exchange":"要求互换资源","audience":"产品契合度待核",
};

const holdLabel: Record<QueueHold, string> = {
  contact: "历史记录", fee: "存在报价或费用", uncertain: "结果待核", unavailable: "凭证不全",
};

function entries(domain: string, site?: Site, review?: SiteDashboard, cycle?: ColdLibraryReport["cycle"], pool?: DirectoryPool,
  holds?: Response["holds"]) {
  const home = "https://" + domain + "/";
  const items = new Map<string, Entry>();
  const historical = new Set(review?.history?.map(row => row.publisher));
  for (const row of cycle?.rows ?? []) if (row.site === domain && row.historyOnly) historical.add(row.publisher);
  const recorded = new Set<string>();
  const excluded = new Set<string>();
  for (const row of review?.rows ?? []) {
    if (row.target && row.target !== home) continue;
    if (row.status === "excluded") excluded.add(row.publisher);
    const href = row.status==="live" && row.target===home && row.bound ? listingHref(row.publisher,row.listing) : null;
    const status = row.status === "live" && !href ? "待核实" :
      ({candidate:"候选", contacted:"已联系", paused:"暂停"} as Record<string,string>)[row.status] ?? stages[row.status] ?? "待核实";
    const submitted = row.submissionStatus === "OK" || row.status === "submitted" ? true : null;
    if (submitted || ["contacted", "existing", "live"].includes(row.status)) recorded.add(row.publisher);
    const source = directoryHref(row.publisher, row.source);
    items.set(row.publisher, {host:row.publisher, name:row.publisher, status, submitted, href, source, home:row.target===home,
      date:row.placementDate ?? null, notes:[row.target === home && row.bound ? "已核实绑定" : "目标页绑定待核"]});
  }
  for (const row of site?.rows ?? []) {
    if (["invalid","inapplicable","excluded"].includes(row.stage) || row.holds.includes("ineligible"))
      excluded.add(row.host);
    if (row.submitted || row.listingUrl || row.holds.includes("already-recorded") || row.holds.includes("vendor-overlap") ||
        ["existing", "completed"].includes(row.stage)) recorded.add(row.host);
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
  const current = new Map<string, NonNullable<ColdLibraryReport["cycle"]>["rows"][number]>();
  for (const row of cycle?.rows ?? []) {
    if(row.site!==domain || row.historyOnly || row.target!==home) continue;
    current.set(row.publisher, row);
    const prior=items.get(row.publisher);
    const href=row.status==="live" && row.reservation && row.evidenceHash ? listingHref(row.publisher,row.listing) : null;
    const quote = row.price && row.price.amount > 0 ?
      [row.price.currency, row.price.amount, row.price.duration].filter(Boolean).join(" ") : undefined;
    if (!row.reservation && prior && (recorded.has(row.publisher) || prior.href || prior.submitted)) {
      // A commercial offer cannot replace the original free submission.
      if (quote) prior.quote = quote;
      continue;
    }
    const status=row.status==="live"&&!href?"待核实":cycleStatus[row.status];
    const submitted=row.status==="submitted" || row.confirmedSubmission === true ||
      (href && row.status==="live" && row.confirmedSubmission === undefined) ? true : prior?.home ? prior.submitted : null;
    const notes=row.reasons.map(reason=>cycleReason[reason]??reasons[reason]??
      (reason.startsWith("material-") ? "素材不符要求" : "待核实"));
    items.delete(row.publisher);
    const source = directoryHref(row.publisher, row.entry) ?? prior?.source;
    items.set(row.publisher, {host:row.publisher,name:prior?.name??row.publisher,home:true,status,submitted,href,source,
      date:row.observedAt,notes:[...new Set(notes)],quote});
  }
  const progressRows: ProgressRow[] = [];
  const roster = pool ? poolForSite(pool, domain) : new Map<string, string | null>();
  const entriesByHost = new Map(pool?.entries.filter(row => row.sites.includes(domain))
    .map(row => [directoryPublisher(row.entry), row.entry]));
  for (const [publisher, restriction] of roster) {
    const prior = items.get(publisher);
    const record = current.get(publisher);
    const hasHistory = historical.has(publisher);
    const item: Entry = prior ?? {
      host: publisher, name: publisher, status: hasHistory ? "历史记录" : "待核实", submitted: null, href: null,
      home: !hasHistory, date: null, notes: [],
    };
    const exclusion = restriction ?? (excluded.has(publisher) ? "ineligible" : null);
    const progress = progressRow(publisher, exclusion, record, { ...item, historical: hasHistory || recorded.has(publisher) },
      cycle?.day, record && holds?.[record.key]);
    item.source ??= directoryHref(publisher, entriesByHost.get(publisher));
    progressRows.push(progress);
    item.progress = progress;
    if (progress.hold) {
      item.status = cycleStatus.hold;
      item.notes.unshift("外链建设 · " + holdLabel[progress.hold]);
    } else if (progress.state === "excluded" && exclusion) {
      item.status = "已排除";
      item.notes = [cycleReason[exclusion] ?? reasons[exclusion]];
    } else if (record && !record.reservation && ["free-ready","paid-review"].includes(record.status) &&
        !actionable(progress) && !item.submitted && !item.href) {
      item.status = progress.state === "existing" ? "历史记录" : cycleStatus.hold;
      if (!item.notes.length) item.notes.push(editorialLabels.recheck);
    } else if (progress.state === "unknown" && item.home && !record) {
      item.status = "待核收录条件";
    } else if (progress.state === "review") {
      item.notes = ["等待站方审核", ...item.notes];
    } else if (progress.state === "expired") {
      item.status = "待核实公开链接";
      item.notes.unshift("复核原发布页和目标链接");
    }
    if (!prior && !hasHistory) items.set(publisher, item);
  }
  return { items, historical, progressRows, current };
}

const verifiedLive = (row: Entry) => !!row.href && (!row.progress || row.progress.state === "live");
const filters = [
  { value: "all", label: "全部目录", matches: (_row: Entry) => true },
  { value: "actionable", label: "只看可操作", matches: (row: Entry) => !!row.progress && actionable(row.progress) },
  { value: "free", label: cycleStatus["free-ready"], matches: (row: Entry) => row.progress?.state === "free-ready" },
  { value: "price", label: "渠道类型与报价", matches: (row: Entry) => !!row.quote },
  { value: "uncertain", label: cycleStatus.uncertain, matches: (row: Entry) => row.progress?.state === "uncertain" },
  { value: "unfinished", label: "只看未完成", matches: (row: Entry) => !!row.progress && unfinished(row.progress) },
  { value: "review", label: "待审核", matches: (row: Entry) => row.progress?.state === "review" },
  { value: "confirm", label: "待确认", matches: (row: Entry) => row.status === "待确认" },
  { value: "rejected", label: "未通过", matches: (row: Entry) => row.status === "未通过" },
  { value: "unknown", label: "目标待核", matches: (row: Entry) => !row.home },
  { value: "submitted", label: "有提交记录", matches: (row: Entry) => row.home && row.submitted === true },
  { value: "hold", label: "暂缓", matches: (row: Entry) => row.status === "暂缓" || row.progress?.state === "held" },
  { value: "live", label: "已上线", matches: verifiedLive },
  { value: "expired", label: "待核实公开链接", matches: (row: Entry) => row.progress?.state === "expired" },
  { value: "existing", label: "已有条目", matches: (row: Entry) => row.status === "已有条目" },
  { value: "excluded", label: "已排除", matches: (row: Entry) => ["无效", "不适用", "已排除"].includes(row.status) },
];

function directoryHref(host: string, listingUrl: string | null | undefined) {
  if (!listingUrl) return null;
  try {
    const url = new URL(listingUrl);
    if (url.protocol !== "https:" || url.username || url.password || url.port || url.search || url.hash ||
        directoryPublisher(listingUrl) !== host) return null;
    return url.href;
  } catch { return null; }
}

function listingHref(host: string, listingUrl: string | null) {
  const href = directoryHref(host, listingUrl);
  return href && new URL(href).pathname !== "/" ? href : null;
}

function DirectoryRow({ row }: { row: Entry }) {
  return <tr>
    <th scope="row"><bdi>{row.name}</bdi>{row.name !== row.host && <small>{row.host}</small>}</th>
    <td><strong data-live={verifiedLive(row)}>{row.status}</strong>
      {row.submitted && row.status !== "已提交" && <small>有提交记录</small>}
      {row.quote && <small>{row.status === cycleStatus.hold ? "价格待核" : cycleStatus["paid-review"]} · <bdi>{row.quote}</bdi></small>}
      {!row.home && <small>目标页待核</small>}
    </td>
    <td>{row.source && row.source !== row.href && <SeoAnchor href={row.source} target="_blank"
      rel="noopener noreferrer nofollow" className={s.listing}
      aria-label={row.host}> {row.host} <ArrowUpRight size={14} aria-hidden /></SeoAnchor>}
      {row.href && <SeoAnchor href={row.href} target="_blank" rel="noopener noreferrer nofollow" className={s.listing}
      aria-label={`查看 ${row.name} 的上线页（新窗口）`}>查看上线页 <ArrowUpRight size={14} aria-hidden /></SeoAnchor>}
      <details><summary>详情</summary>
        <small>{row.notes.join(" · ")}</small>
        {row.quote && <small>{editorialLabels.noOrder}</small>}
        <small>{row.date ? <time dateTime={row.date}>{row.date.includes("T") && Number.isFinite(Date.parse(row.date)) ? cycleClock.format(new Date(row.date))+" 北京时间" : row.date}</time> : "日期待核"}</small>
      </details>
    </td>
  </tr>;
}

const queueLabels: Record<ProgressRow["state"], string> = {
  "free-ready": cycleStatus["free-ready"], "paid-review": cycleStatus["paid-review"],
  unknown: "待核收录条件", held: cycleStatus.hold, manual: "需人工处理", excluded: "已排除", submitted: "已提交",
  review: "等待站方审核", "confirmation-pending": cycleStatus["confirmation-pending"],
  uncertain: cycleStatus.uncertain, existing: cycleStatus.existing, live: cycleStatus.live,
  rejected: cycleStatus.rejected, expired: "待核实公开链接",
};

function QueueSummary({ rows, details, cycleAvailable }: {
  rows: ProgressRow[]; details: Entry[]; cycleAvailable: boolean;
}) {
  const summary = new Map<string, number>();
  const visible = new Map(details.map(row => [row.host, row]));
  for (const row of rows) {
    const detail = ["held","manual","excluded"].includes(row.state) ? visible.get(row.publisher)?.notes[0] : undefined;
    const reason = row.hold ? "外链建设 · " + holdLabel[row.hold] : detail ?? queueLabels[row.state];
    summary.set(reason, (summary.get(reason) ?? 0) + 1);
  }
  return <div role="status">
    <strong>{cycleStatus["free-ready"]} {cycleAvailable ? 0 : "待核"}</strong>
    <small>{[...summary].map(([reason, n]) => reason + " " + n).join(" · ")}</small>
    {rows.some(row => ["confirmation-pending","uncertain"].includes(row.state) || row.hold === "uncertain") &&
      <small>先核对原记录，不重复发送</small>}
    {rows.some(row => row.state === "paid-review" || row.hold === "fee") && <small>{editorialLabels.noOrder}</small>}
  </div>;
}

function PoolProgress({ rows, details, cycleAvailable }: { rows: ProgressRow[]; details: Entry[]; cycleAvailable: boolean }) {
  const progress = progressForSite(rows);
  const verified = (value: number) => cycleAvailable || value > 0 ? value : null;
  const ratio = (value: number | null, numerator: number, denominator: number) =>
    value === null ? "待核" : (value * 100).toFixed(1) + "% (" + numerator + "/" + denominator + ")";
  const metrics = [
    ["固定目录池", progress.total], ["合格目录数", progress.eligible], ["已提交", verified(progress.submitted)],
    ["待审核", verified(progress.review)], ["已上线", verified(progress.live)], ["可操作", verified(progress.actionable)],
    ["暂缓", verified(progress.held)], ["资格待核", progress.unknown],
  ] as const;
  return <section aria-label="目录池覆盖进度" className={s.progress}>
    <dl>{metrics.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{count(value)}</dd></div>)}</dl>
    <dl className={s.rates}>
      <div><dt>范围核实率</dt><dd>{ratio(progress.scopeRate, progress.total - progress.unknown, progress.total)}</dd></div>
      <div><dt>提交覆盖率</dt><dd>{ratio(progress.submissionCoverage, progress.covered, progress.knownEligible)}</dd></div>
      <div><dt>实际上线率</dt><dd>{ratio(progress.liveRate, progress.live, progress.knownEligible)}</dd></div>
    </dl>
    <small>已排除 {progress.excluded} · 价格待确认 {progress.paidReview} · 需人工处理 {progress.manual} · 结果未知 {progress.uncertain} · 已拒绝 {progress.rejected}</small>
    <small>{progress.complete && cycleAvailable ? "全部合格项已处理" : !cycleAvailable || progress.eligible === null ? "凭证不全" :
      progress.submitted + " / " + progress.eligible}</small>
    {progress.freeReady ? <small>{cycleStatus["free-ready"]} {progress.freeReady}</small> :
      <QueueSummary rows={rows} details={details} cycleAvailable={cycleAvailable} />}
  </section>;
}

function Directory({ domain, rows, progressRows, cutoff, updatedAt, includeLink }: {
  includeLink: string;
  domain: string; rows: Entry[]; progressRows: ProgressRow[]; cutoff?:string; updatedAt?:string;
}) {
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
  const live = home.filter(verifiedLive).length;
  const unknown = rows.length-home.length;
  const filtered = filter !== "all" || !!term;
  const queueFilter = !term && ["actionable", "free", "unfinished"].includes(filter);
  const hidden = !matches.length && queueFilter && progressRows.some(row =>
    filter === "free" ? row.state === "free-ready" : filter === "unfinished" ? unfinished(row) : actionable(row));
  return <section aria-labelledby="directory-heading" className={s.panel}>
    {!!progressRows.length && <PoolProgress rows={progressRows} details={rows} cycleAvailable={!!updatedAt} />}
    <div className={s.toolbar}>
      <h2 id="directory-heading" tabIndex={-1} ref={heading}><code>https://{domain}/</code> <span role="status">{filtered ? "匹配 " : "目录 "}{count(filtered ? matches.length : rows.length)} 条</span>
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
    {!matches.length ? <div className={s.empty}>
      {!queueFilter ? "没有符合条件的目录。" : hidden ?
        <Link href={includeLink} prefetch={false} scroll={false}>包含 SubmitDirs</Link> :
        !updatedAt || !progressRows.length ? "凭证不全" : selected.label + " 0"}
      {queueFilter && !hidden && filter !== "unfinished" && rows.some(row => row.progress && unfinished(row.progress)) &&
        <FeedbackButton onClick={() => { setFilter("unfinished"); setPage(1); }}>只看未完成</FeedbackButton>}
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

function SiteView({ report, requestedSite, planWeek, reviews, pool, holds, includeSubmitDirs }: { report?: ColdLibraryReport;
  holds?: Response["holds"];
  includeSubmitDirs: boolean;
  requestedSite: string; planWeek?: string; reviews?: SiteDashboard[]; pool?: DirectoryPool }) {
  const sites = Object.keys(coldSiteInfo).filter(domain => domain !== "jev-llm.com" && domain !== "mochichatbot.com");
  const catalog = new Map<string, string | null>();
  for (const [host, url] of Object.entries(submitDirs)) catalog.set(host, directoryHref(host, url));
  const lists = new Map(sites.map(domain => {
    const site = report?.sites.find(item => item.site === domain);
    const review = reviews?.find(item => item.site === domain);
    const { items, historical, progressRows, current } = entries(domain, site, review, report?.cycle, pool, holds);
    for (const item of items.values()) {
      if (!catalog.get(item.host)) catalog.set(item.host, item.source ?? null);
    }
    const updated = [...current.values()].some(row=>row.confirmedSubmission || ["submitted","live"].includes(row.status));
    const updatedAt = current.size ? report?.cycle?.observedAt : undefined;
    const cutoff = updated ? undefined : review?.cutoff;
    return [domain, { items, historical, progressRows, cutoff, updatedAt, current }];
  }));
  const selected = lists.get(requestedSite);
  const visible = [...catalog].filter(([host]) => includeSubmitDirs || !submitDirsHosts.has(host));
  const rows: Entry[] = visible.map(([host, source]) => {
    const item = selected?.items.get(host);
    if (item) return { ...item, source: item.source ?? source };
    const historical = !!selected?.historical.has(host);
    return {host, name:host, source, status:historical ? "历史记录" : "候选", home:!historical,
      submitted:null, href:null, date:null, notes:historical ? ["历史记录"] : ["待核收录条件"]};
  });
  if (pool && selected) {
    const rank = (row: Entry) => selected.items.has(row.host) ? directoryOrder(row) : 6;
    rows.sort((a, b) => rank(a) - rank(b));
  }
  else if (selected) {
    const rank = (row: Entry) => selected.current.has(row.host) ? 0 : selected.items.has(row.host) ? 1 : 2;
    rows.sort((a, b) => rank(a) - rank(b));
  }
  const link = (domain: string, include: boolean) => {
    const params = new URLSearchParams({ site: domain });
    if (planWeek && /^(?:past|\d{4}-\d{2}-\d{2})$/.test(planWeek)) params.set("planWeek", planWeek);
    if (include) params.set("submitDirs", "include");
    return "/cold-library?" + params;
  };
  return <>
    <nav className={s.sites} aria-label="选择站点">
      {sites.map(domain => <Link key={domain} href={link(domain, includeSubmitDirs)} prefetch={false} scroll={false}
          aria-current={domain === requestedSite ? "page" : undefined}>
          {coldSiteInfo[domain as keyof typeof coldSiteInfo].label}<span>{count(visible.length)}</span>
        </Link>)}
    </nav>
    {selected && <nav className={s.sites} aria-label="SubmitDirs">
      {[false,true].map(include => <Link key={String(include)} href={link(requestedSite, include)} prefetch={false} scroll={false}
        aria-current={include === includeSubmitDirs ? "page" : undefined}>
        {include ? "包含" : "不包含"} SubmitDirs<span>{count(include ? catalog.size : catalog.size - submitDirsHosts.size)}</span>
      </Link>)}
    </nav>}
    {!selected ? <div className={s.empty} role="alert">目录库没有这个站点，请从上方选择。</div> :
      !rows.length && !selected.progressRows.length ? <div className={s.empty} role="status">本站暂无目录清单，提交和上线情况待核实。</div> :
      <Directory key={requestedSite + includeSubmitDirs} domain={requestedSite} rows={rows} progressRows={selected.progressRows}
        includeLink={link(requestedSite,true)}
        cutoff={selected.cutoff} updatedAt={selected.updatedAt} />}
  </>;
}

export function ColdLibrary({ site = "flatkey.ai", planWeek, includeSubmitDirs = false }: { site?: string; planWeek?: string; includeSubmitDirs?: boolean }) {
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
        <SiteView report={report} requestedSite={site} planWeek={planWeek} reviews={data?.reviews} pool={data?.pool}
          holds={data?.holds} includeSubmitDirs={includeSubmitDirs} />}
  </main>;
}
