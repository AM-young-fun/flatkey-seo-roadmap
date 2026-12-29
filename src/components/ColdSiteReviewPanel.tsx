import { useState } from "react";
import { ChevronDown } from "lucide-react";
import type { SiteDashboard } from "@/lib/services/cold-site-dashboard";
import type { DashboardControls } from "@/lib/services/cold-site-controls";
import type { SessionCard } from "@/lib/services/cold-site-attribution";
import { seoTablePage } from "@/lib/seo-table-page";
import { AttributionState } from "./AttributionState";
import { DirectorySelect } from "./DirectorySelect";
import { SeoAnchor } from "./SeoAnchor";
import { SeoTablePagination } from "./SeoTablePagination";
import s from "./ColdLibrary.module.css";

const count = (value: number | null) => value === null ? "待核" : value.toLocaleString("zh-CN");
const share = (value: number | null) => value === null ? "待核" : (100 * value).toFixed(2) + "%";
const decisions = { reasonable: "合理", high: "偏高", rejected: "已排除", free: "免费", unknown: "待核" };
const statuses: Record<string, string> = {
  candidate: "候选", submitted: "已提交", existing: "已有条目", live: "已上线", contacted: "已联系",
  excluded: "已排除", paused: "暂停", OK: "已提交",
};
const lanes = { free: "免费", paid: "付费" };

function PublisherLink({ href, children }: { href: string | null; children: string }) {
  if (!href || new URL(href).search) return <>{children}</>;
  return <SeoAnchor href={href} target="_blank" rel="noopener noreferrer nofollow" className={s.listing}>
    {children}
  </SeoAnchor>;
}

function SessionValue({ label, value }: { label: string; value: string }) {
  return <span className={s.sessionValue}>
    <span>{label}</span>
    <strong data-pending={value === "待核"}>{value}</strong>
  </span>;
}

function SessionControls({ review, controls }: { review: SiteDashboard; controls: DashboardControls }) {
  return <section aria-label={review.site + " 全站会话"}>
    {[...controls].sort((a, b) => b.cutoff.localeCompare(a.cutoff)).map(group =>
      <section key={group.cutoff} className={s.sessionGroup} aria-label={group.cutoff + " 全站会话"}>
      <div className={s.toolbar}><h2>洛杉矶时间 · 截至 {group.cutoff}</h2></div>
      {group.periods.map(p => {
        const source = group.cutoff === review.cutoff
          ? review.periods.find(w => w.period === p.period && w.days === p.days && w.start === p.start && w.end === p.end)
          : undefined;
        const observed = p.sourceObservation;
        const ratio = observed?.observedSourceShare;
        return <details className={s.sessionPeriod} key={p.period + p.days}>
          <summary data-source={!!observed}>
            <span className={s.periodDates}>
              <strong>{p.period === "current" ? "本期" : "上期"} {p.days} 天</strong>
              <span>{p.start} 至 {p.end}</span>
              <span data-quality={p.quality}>
                {p.quality === "intraday" ? "日内数据" : p.quality === "unknown" ? "待核" : "已观测"}
              </span>
            </span>
            <SessionValue label="独立全站会话" value={count(p.total)} />
            {observed && <>
              <SessionValue label="冷启动来源首页会话" value={count(observed.matchedSessions)} />
              <SessionValue label="来源占比" value={ratio == null ? "待核" : (100 * ratio).toFixed(4) + "%"} />
            </>}
            <ChevronDown size={18} aria-hidden />
          </summary>
          <dl className={s.sessionDetails}>
            {observed && <div><dt>上线日期覆盖不足</dt><dd>{observed.incompleteDates} 个域名</dd></div>}
            <div><dt>渠道行合计</dt><dd>{count(p.rowSum)}</dd></div>
            <div><dt>差额</dt><dd>{p.difference !== null && p.difference > 0 ? "+" : ""}{count(p.difference)}</dd></div>
            {source?.sourceTotal != null && <div><dt>来源报表总数</dt><dd>{count(source.sourceTotal)}</dd></div>}
            {source?.rowSum != null && <div><dt>来源行合计</dt><dd>{count(source.rowSum)}</dd></div>}
            <div><dt>Unassigned</dt><dd>{count(p.unassigned)}</dd></div>
            <div><dt>发布位会话</dt><dd>{count(p.sessions)}</dd></div>
            <div><dt>占全站会话</dt><dd>{share(p.share)}</dd></div>
          </dl>
          {p.difference !== null && p.difference !== 0 && <p className={s.sessionNote}>总数校验冲突 · 同会话归因待核</p>}
        </details>;
      })}
    </section>)}
  </section>;
}

function SessionAttribution({ session }: { session: SessionCard }) {
  const flatkey = session.site === "flatkey.ai";
  return <details className={s.reviewPeriod} open>
    <summary>同会话归因 · 洛杉矶时间 {session.cutoff} · {session.quality === "complete" ? "已观测" : "待核"}</summary>
    <dl className={s.metrics}>
      <div><dt>全站可识别会话</dt><dd>{count(session.total)}</dd></div>
      <div><dt>发布位会话</dt><dd>{count(session.sessions)}</dd></div>
      <div><dt>占比</dt><dd>{session.share === null ? "待核" : (100 * session.share).toFixed(4) + "%"}</dd></div>
      <div><dt>仅识别来源</dt><dd>{count(session.sourceOnly)}</dd></div>
      <div><dt>归因待核</dt><dd>{count(session.unknown)}</dd></div>
      {session.unknownStarts > 0 && <div><dt>缺少会话标识</dt><dd>{count(session.unknownStarts)}</dd></div>}
      {flatkey && <>
        <div><dt>注册</dt><dd>{count(session.registrations)}</dd></div>
        <div><dt>购买</dt><dd>{count(session.purchases)}</dd></div>
        <div><dt>收入（USD）</dt><dd>{count(session.revenueUSD)}</dd></div>
      </>}
    </dl>
    {session.rows.map((row,i) => <details key={i} className={s.reviewPeriod} style={{overflowWrap:"anywhere"}}>
      <summary>{row.publisher} · {row.attribution === "placement" ? "发布位会话" : "仅识别来源"} {row.sessions}</summary>
      <dl className={s.metrics}>
        <div><dt>来源 / 媒介</dt><dd>{row.source ?? "待核"} / {row.medium ?? "待核"}</dd></div>
        <div><dt>广告系列</dt><dd>{row.campaign ?? "待核"}</dd></div>
        <div><dt>首次落地页</dt><dd>{row.landingPath ?? "待核"}</dd></div>
        {flatkey && row.attribution === "placement" && <>
          <div><dt>注册</dt><dd>{count(row.registrations)}</dd></div>
          <div><dt>购买</dt><dd>{count(row.purchases)}</dd></div>
          <div><dt>收入（USD）</dt><dd>{count(row.revenueUSD)}</dd></div>
        </>}
      </dl>
    </details>)}
  </details>;
}

export function ColdSiteReviewPanel({ review, controls, session }: {
  review: SiteDashboard; controls?: DashboardControls; session?: SessionCard;
}) {
  const [lane, setLane] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const { summary, rows } = review;
  const current = controls?.find(group => group.site === review.site && group.cutoff === review.cutoff)
    ?.periods.find(p => p.days === 7 && p.period === "current");
  const showRowSessions = !current || current.sessions !== null;
  const filtered = rows.filter(row => (!lane || row.lane === lane) &&
    (!status || row.status === status || (status === "submitted" && row.submissionStatus === "OK")));
  const pagination = seoTablePage(filtered, page);
  return <section className={s.panel} aria-label={review.site + " 冷启动价值评估"}>
    <div className={s.toolbar}>
      <h2>冷启动价值评估 · <AttributionState state={review.state}/></h2>
      <span>洛杉矶时间 · 截至 {review.cutoff}</span>
    </div>
    <dl className={s.metrics + " " + s.reviewMetrics}>
      <div><dt>目录总数</dt><dd>{count(summary.discovered)}</dd></div>
      <div><dt>已提交</dt><dd>{count(summary.submitted)}</dd></div>
      <div><dt>已上线</dt><dd>{count(summary.live)}</dd></div>
      <div><dt>免费候选</dt><dd>{count(summary.free)}<small>已知 {summary.knownFree}</small></dd></div>
      <div><dt>付费候选</dt><dd>{count(summary.paid)}<small>已知 {summary.knownPaid}</small></dd></div>
      <div><dt>渠道待核</dt><dd>{summary.unknownLane}</dd></div>
      <div><dt>价格待核</dt><dd>{count(summary.missingPrice)}</dd></div>
    </dl>
    {session?.site === review.site ? <SessionAttribution session={session}/> :
      <div className={s.reviewPeriod} role="status">同会话归因 · 待核</div>}
    {controls?.length ? <SessionControls review={review} controls={controls}/> :
      review.periods.map(p => <details className={s.reviewPeriod} key={p.period + p.days}
      open={p.days === 7 && p.period === "current"}>
      <summary>{p.period === "current" ? "本期" : "上期"} {p.days} 天 · {p.start} 至 {p.end} · <AttributionState state={p.state}/></summary>
      <dl className={s.metrics}>
        <div><dt>独立全站会话</dt><dd>{count(p.total)}</dd></div>
        {p.sourceTotal != null && <div><dt>来源报表总数</dt><dd>{count(p.sourceTotal)}</dd></div>}
        {p.rowSum != null && <div><dt>来源行合计</dt><dd>{count(p.rowSum)}</dd></div>}
        <div><dt>Unassigned</dt><dd>{count(p.unassigned)}</dd></div>
        <div><dt>发布位会话</dt><dd>{count(p.sessions)}</dd></div>
        <div><dt>占全站会话</dt><dd>{share(p.share)}</dd></div>
      </dl>
      {p.sourceTotal != null && (p.sourceTotal !== p.rowSum || (p.total !== null && p.total !== p.sourceTotal)) &&
        <p>总数校验冲突 · 同会话归因待核</p>}
    </details>)}
    <div className={s.toolbar + " " + s.directoryToolbar}>
      <h2>目录明细 <span role="status">匹配 {filtered.length} 条</span></h2>
      <div className={s.controls}>
        <DirectorySelect label="渠道类型" value={lane} options={[{value: "", label: "全部渠道"},
          ...Object.entries(lanes).map(([value, label]) => ({value, label}))]} onChange={value => { setLane(value); setPage(1); }}/>
        <DirectorySelect label="历史状态" value={status} options={[{value: "", label: "全部状态"},
          ...Object.entries(statuses).filter(([value]) => value !== "OK").map(([value, label]) => ({value, label}))]}
          onChange={value => { setStatus(value); setPage(1); }}/>
      </div>
    </div>
    <table className={s.table} aria-label={review.site + " 冷启动目录"}>
      <thead><tr>{["目录名称", "目标页", "渠道类型与报价", "价格判断", "本期 7 天", "复核日期"].map(label =>
        <th key={label} scope="col">{label}</th>)}</tr></thead>
      <tbody>{pagination.rows.map(row => <tr key={row.key}>
        <th scope="row"><PublisherLink href={row.listing}>{row.publisher}</PublisherLink>
          <small>{statuses[row.status]} · <AttributionState state={row.state}/></small>
          {row.submissionStatus === "OK" && row.status !== "submitted" && <small>已提交</small>}</th>
        <td><span className={s.mobile}>目标页</span>{row.target ?? "待核"}
          <small>{row.bound ? "已核实绑定" : "目标页绑定待核"}</small>
          {row.status === "live" && <small>{row.placementDate ?? "日期待核"}</small>}</td>
        <td><span className={s.mobile}>渠道类型与报价</span>{row.lane ? lanes[row.lane] : "待核"} · <PublisherLink href={row.quoteSource}>
          {row.price === "free" ? "免费" : row.price ?? "待核"}</PublisherLink>{row.historicalQuote && <small>历史报价</small>}</td>
        <td><span className={s.mobile}>价格判断</span>{decisions[row.priceDecision]}</td>
        <td><span className={s.mobile}>本期 7 天</span>{count(showRowSessions ? row.sessions : null)}<small>占全站会话 {share(showRowSessions ? row.share : null)}</small></td>
        <td><span className={s.mobile}>复核日期</span>{row.nextCheck ?? "待核"}</td>
      </tr>)}</tbody>
    </table>
    <SeoTablePagination pagination={pagination} onPage={setPage}/>
    {!!review.history?.length&&<details className={s.reviewPeriod}>
      <summary>历史内页记录 · {review.history.length}</summary>
      {review.history.map(row=><p key={row.publisher+row.target}>
        <PublisherLink href={row.listing}>{row.publisher}</PublisherLink> · {row.target} · {statuses[row.status]}
        {row.placementDate&&" · "+row.placementDate}
      </p>)}
    </details>}
  </section>;
}
