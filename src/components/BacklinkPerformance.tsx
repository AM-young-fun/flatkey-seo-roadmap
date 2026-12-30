import { seoTablePage } from "@/lib/seo-table-page";
import { SeoTablePagination } from "./SeoTablePagination";
import { useState } from "react";
import type { BacklinkPerformance } from "@/lib/backlink-performance";
import styles from "./BacklinkStats.module.css";
import { SeoAnchor } from "./SeoAnchor";
import { AttributionState } from "./AttributionState";

type Window = BacklinkPerformance["comparisons"][number]["current"];
type Quote = BacklinkPerformance["quotes"][number];
const number = (value: number | null) => value === null ? "待核" : value.toLocaleString("zh-CN");
const usd = (value: number | null) => value === null ? "待核" : "$" + (value / 1e6).toLocaleString("en-US", { maximumFractionDigits: 6 });
const percent = (value: number | null) => value === null ? "待核" :
  value > 0 && value < 0.0001 ? "<0.01%" : (value * 100).toLocaleString("zh-CN", { maximumFractionDigits: 2 }) + "%";
const status = { verified: "已核实", partial: "证据不全", conflict: "数据冲突" };
const decisions = { pursue: "值得跟进", decline: "不建议跟进", hold: "待补证" };
const review = { pass: "通过", fail: "未通过", unknown: "待核", match: "匹配", mismatch: "不匹配" };
const link = (url: string) => <SeoAnchor href={url} target="_blank" rel="noopener noreferrer">{url}</SeoAnchor>;

function range(values: readonly [number, number] | null | undefined, format = number) {
  return values ? values.map(format).join("–") : "待核";
}

function Traffic({ window: w, label }: { window: Window; label: string }) {
  return <div className={styles.period}>
    <h4>{label} · {w.start} 至 {w.end} · {status[w.status]}</h4>
    {w.denominatorConflict && <p>全站会话总数与明细不一致，归因及占比待核。</p>}
    {w.overlap !== null && w.overlap > 0 && <p>同一发布页同时出现在外链和冷启动记录中，{w.overlap} 次会话待核。</p>}
    {w.status === "partial" && w.sessions !== null && <p>仅展示已匹配的会话，未解析来源单列。</p>}
    <dl className={styles.metrics}>
      <div><dt>全站会话</dt><dd>{number(w.allSessions)}</dd></div>
      <div><dt>外链会话</dt><dd>{number(w.sessions)}</dd></div>
      <div><dt>占全站会话</dt><dd>{percent(w.share)}</dd></div>
      <div><dt>注册事件</dt><dd>{number(w.registrations)}</dd></div>
      <div><dt>购买次数</dt><dd>{number(w.purchases)}</dd></div>
      <div><dt>注册会话占比</dt><dd>{percent(w.registrationRate)}</dd></div>
      <div><dt>购买会话占比</dt><dd>{percent(w.purchaseRate)}</dd></div>
      <div><dt>收入（美元）</dt><dd>{usd(w.revenueMicros)}</dd></div>
      <div><dt>Unassigned 会话</dt><dd>{number(w.unassigned)}</dd></div>
      <div><dt>来源待核</dt><dd>{number(w.unknown)}</dd></div>
    </dl>
    {w.missing.length > 0 && <p>缺少 {w.missing.length} 天的同会话证据。</p>}
    {w.missingTotals.length > 0 && <p>全站会话缺少 {w.missingTotals.length} 天的记录。</p>}
    {w.rows.length > 0 && <details>
      <summary>查看发布方与落地页明细</summary>
      {w.rows.map(row => <div key={JSON.stringify(row)} className={styles.period}>
        <strong>{row.publisher ?? "发布方待核"} · {row.attributed ? "已归因" : "待核"} · <AttributionState state={row.attributed &&
          row.registrations !== null && row.purchases !== null && row.revenueMicros !== null ? "observed" : "partial"}/></strong>
        <p>{row.placement ? link(row.placement) : "发布页待核"} · {row.rel ?? "链接属性待核"} · {row.published ?? "发布日期待核"}</p>
        <p>{row.channel ?? "渠道待核"} · {[row.source, row.medium, row.campaign].map(v => v ?? "待核").join(" / ")}</p>
        <p>{row.landing ?? "落地页待核"} · {row.target ? link(row.target) : "目标待核"}</p>
        <p>{row.sessions} 次会话 · 注册 {number(row.attributed ? row.registrations : null)} · 购买 {number(row.attributed ? row.purchases : null)} · 收入 {usd(row.attributed ? row.revenueMicros : null)}</p>
      </div>)}
    </details>}
    {w.sources.length > 0 && <details><summary>来源凭证</summary><p>{w.sources.join(" · ")}</p></details>}
  </div>;
}

const requested: Record<string, string> = {
  "quote-binding": "本次报价的原始凭证",
  "target-binding": "原始市场、关键词和目标页",
  "audience-market-quality": "读者、市场和站点质量核验",
  "slot-impressions": "拟投放版位的可见曝光次数",
  "comparable-clicks": "同市场、同版位的可比链接曝光与点击次数",
  "same-session-signups": "上述点击对应的会话数和同会话注册数",
  currency: "报价币种",
  "all-in-fee": "包含税费和附加费的总价",
  "contract-duration": "合同有效期",
  "contract-duration-conflict": "核对合同期限与样本周期",
  "closed-window": "已结束且与评估周期等长的洛杉矶日期",
  "placement-market-match": "核对发布页、版位、市场和目标网址",
  "matched-session-cohort": "核对可比链接与注册样本的来源和日期",
  "independent-sources": "各项独立的原始凭证",
  "inconsistent-counts": "核对曝光、点击、会话和注册人数",
};

function PrePurchase({ quote }: { quote: Quote }) {
  const p = quote.prePurchase;
  if (quote.placement || p.state === "blocked") return null;
  const cost = p.costPerRegistration;
  const fee = (cents: number) => (cents / 100).toFixed(2);
  return <div className={styles.period}>
    <strong>购买前评估 · <AttributionState state={p.state === "estimated" ? "estimated" : "partial"}/></strong>
    {p.state === "estimated" && <p>预计 {p.horizonDays} 天 · 会话 {range(p.sessions)} · 注册 {range(p.registrations)}
      {cost && <> · 每次注册成本 {cost.currency} {fee(cost.lowCents)}
        {cost.highCents === null ? " 起，上限待核" : "–" + fee(cost.highCents)}</>}</p>}
    {p.missing.length > 0 && <p>待补证 · {p.missing.map(k => requested[k]).join("、")}</p>}
    {p.samples?.reach && <p>拟投放版位 · {p.samples.reach.slot} · {number(p.samples.reach.impressions)} 次曝光</p>}
    {p.samples?.clicks && <p>可比链接 · {link(p.samples.clicks.placement)} · {number(p.samples.clicks.clicks)} 次点击 / {number(p.samples.clicks.impressions)} 次曝光</p>}
    {p.samples?.signups && <p>同会话注册 · {number(p.samples.signups.registeredSessions)} / {number(p.samples.signups.sessions)} 次会话</p>}
    {p.samples && <details><summary>日期与来源说明</summary>{Object.entries(p.samples).map(([key, s]) => s && <p key={key}>
      {s.market} · {s.start} 至 {s.end} · {link(s.evidenceUrl)} · {s.sourceSha256}
    </p>)}</details>}
    {p.state === "estimated" && <p>按样本中点击、到站和注册率各自的 95% Wilson 区间估算。成本使用整笔含税报价。</p>}
  </div>;
}

function QuoteReview({ quote: q }: { quote: Quote }) {
  const terms = q.agreement;
  const estimate = q.potential;
  return <details>
    <summary>{q.publisher} · {q.quote} · {decisions[q.decision]} · <AttributionState state={q.evidence ? "assessed" : "partial"}/> · 证据完整度 {q.score}/100</summary>
    <p>{link(q.sourceUrl)} · {q.market} · {link(q.target)}</p>
    <p>原始关键词 {q.keyword} · 报价原文 {q.excerpt}</p>
    <p>报价日期 {q.receivedAt.slice(0, 10)} · 币种 {q.currency ?? "待核"} · {q.terms ?? "条款待核"}</p>
    {q.evidenceState === "conflict" && <p>报价凭证与发布方、市场或目标页的记录冲突，需核对原始回信。</p>}
    {q.targetIssue && <p>目标页核验结果 · {q.targetIssue}</p>}
    {q.placement && <p>已核实发布页 {link(q.placement)} · {q.published} · {q.rel}</p>}
    {q.ambiguous && <p>需复核原文中的金额和币种。</p>}
    {terms && <p>含税总价 {terms.currency} {terms.totalCents / 100} · 期限 {terms.duration} · 续期 {terms.renewal} · {terms.disclosure}</p>}
    {q.noDisclosure && <p>对方要求省略赞助标识。</p>}
    {q.decisionReasons.includes("placement-scope") && <p>单条正文链接 · 未报价</p>}
    {!q.noDisclosure && q.decisionReasons.includes("sponsored-disclosure") && <p>付费链接缺少赞助标识。</p>}
    {q.targetType === "unbound" && <p>目标页与原始关键词的绑定待核。</p>}
    <p>站点权威度 {q.authorityMetric} {number(q.checks.authority)} · 质量 {review[q.checks.quality]} · 读者 {review[q.checks.audience]} · 市场 {review[q.checks.market]}</p>
    {q.siteProfile && <p>渠道记录 {q.siteProfile.checkedAt} · {link(q.siteProfile.evidenceUrl)} · {q.siteProfile.language} · {q.siteProfile.fit}</p>}
    {q.fitReason && <p>{q.fitReason} · {q.captureHash}</p>}
    <PrePurchase quote={q}/>
    {q.breakEven && <p>覆盖报价所需收入 {q.breakEven.currency} {(q.breakEven.amountCents / 100).toFixed(2)}
      {q.breakEven.taxIncluded ? " · 已核实含税总价" : " · 按报价计算，税费和附加成本待核"}</p>}
    {estimate ? <p>未来 28 天预估 · 会话 {range(estimate.sessions)} · 注册 {range(estimate.registrations)} · 购买 {range(estimate.purchases)} · 收入 {range(estimate.revenueMicros, usd)}</p>
      : <p>缺少同一发布页的四周实测数据，暂无法估算流量和收入。</p>}
    <p>预估收入与含税报价之比 {q.ratio === null || q.upperRatio === null ? "待核" : range([q.ratio,q.upperRatio], percent)} · {decisions[q.decision]}</p>
    {q.evidenceUrl && <p>站点依据 {link(q.evidenceUrl)} · {q.observedAt?.slice(0, 10)}</p>}
    <details><summary>来源凭证</summary>
    {q.evidence && <p>{q.observedAt} · {q.evidence}</p>}
    {q.trafficSources.length > 0 && <p>预估依据 {q.trafficSources.join(" · ")}</p>}
    <p>报价凭证 {q.quoteProof}</p>
    </details>
  </details>;
}

function Publishers({ performance }: { performance: BacklinkPerformance }) {
  const [page, setPage] = useState(1);
  const { publishers, ranked } = performance;
  const byId = new Map(publishers.map(p => [p.id, p]));
  const ordered = [...ranked.map(id => byId.get(id)!), ...publishers.filter(p => !ranked.includes(p.id))];
  const pagination = seoTablePage(ordered, page);
  return <details>
    <summary>发布方评估 · {publishers.length} 家</summary>
    <p>{ranked.length ? "按最近 28 天已核实收入排序，其他发布方按台账顺序列出。" : "暂无可比较的上线记录。"}</p>
    {pagination.rows.map(p => <details key={p.id} className={styles.period}>
      <summary>{p.publisher} · <AttributionState state={p.auditState}/> · {decisions[p.decision]} · {p.verification}</summary>
      <p>{link(p.sourceUrl)} · {link(p.target)}</p>
      <p>人工回复 {p.confirmedReply ? "已核实" : "待核"} · 报价 {p.price ?? "待核"} · {p.terms ?? "条款待核"}</p>
      <p>质量 {p.quality ?? "待核"} · 受众 {p.fit ?? "待核"} · 可见度 {p.forecast ? "有实测会话" : "待核"}</p>
      {p.evidenceUrl && <p>依据 {link(p.evidenceUrl)}</p>}
      {p.publication ? <p>{link(p.publication.placement)} · {p.publication.rel} · {p.publication.published}</p> : <p>上线待核</p>}
      {p.targetType === "unbound" && <p>目标页绑定待核，归因待核。</p>}
      {p.observation.map(w => <p key={w.days}>近 {w.days} 天实测 · 会话 {number(w.totals?.sessions ?? null)} · 占全站 {percent(w.share ?? null)} · 注册 {number(w.totals?.registrations ?? null)} · 购买 {number(w.totals?.purchases ?? null)} · 收入 {usd(w.totals?.revenueMicros ?? null)}</p>)}
      {p.forecast && <p>未来 28 天 · <AttributionState state="estimated"/> · 会话 {range(p.forecast.sessions)} · 注册 {range(p.forecast.registrations)} · 购买 {range(p.forecast.purchases)} · 收入 {range(p.forecast.revenueMicros, usd)}</p>}
    </details>)}
    <SeoTablePagination pagination={pagination} onPage={setPage}/>
  </details>;
}

export function BacklinkPerformancePanel({ performance }: { performance?: BacklinkPerformance | null }) {
  if (performance === undefined) return null;
  if (!performance) return <p className={styles.unavailable}>外链归因和报价评估暂时无法读取。</p>;
  return <section className={styles.block} aria-label="外链流量与报价">
    <div className={styles.heading}><h2>外链流量与报价</h2><span>洛杉矶时间 · 已结束的统计周期</span></div>
    {performance.comparisons.map(({ days, current, prior, delta }) => <details key={days} open={days === 7}>
      <summary>近 {days} 天 · 外链会话 {number(current.sessions)} · 占全站 {percent(current.share)}</summary>
      <Traffic window={current} label="本期"/>
      <Traffic window={prior} label="上期"/>
      <p>较上期 · 会话 {number(delta.sessions)} · 占比 {number(delta.share === null ? null : delta.share * 100)} 个百分点 · 注册 {number(delta.registrations)} · 购买 {number(delta.purchases)} · 收入 {usd(delta.revenueMicros)}</p>
    </details>)}
    <Publishers performance={performance}/>
    {performance.quotes.length > 0 && <details open>
      <summary>报价评估 · {performance.quotes.length} 家</summary>
      <p>每项已核实的证据计 10 分。假设流量和转化保持稳定，按同一发布页最近四个完整周的最低值和最高值各乘以 4，估算未来 28 天的范围。收入区间与含税总价比较。</p>
      {performance.quotes.map(q => <QuoteReview key={q.id} quote={q}/>)}
    </details>}
  </section>;
}
