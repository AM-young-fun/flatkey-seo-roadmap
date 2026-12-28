import type { outreachStats } from "@/lib/outreach-stats";
import { money } from "@/lib/backlink-types";
import styles from "./BacklinkStats.module.css";

type Stats = ReturnType<typeof outreachStats>;
type Counts = Stats["overall"];
export type WithOutreach<T> = T & { outreach?: Stats | null };

const targets = [
  ["modelDetail", "模型详情页"], ["blogArticle", "博客文章"],
  ["other", "其他目标页"], ["unbound", "目标页待核"],
] as const;

function rate(value: number | null) {
  if (value === null) return "待核";
  const percent = value * 100;
  // Rounding must not make a pass appear to be exactly on the boundary.
  if (value > 0 && percent < 0.01) return "<0.01%";
  if (value !== 0.1 && percent.toFixed(2) === "10.00") return value > 0.1 ? ">10%" : "<10%";
  return percent.toLocaleString("zh-CN", { maximumFractionDigits: 2 }) + "%";
}

function Metrics({ counts: c, overall = false }: { counts: Counts; overall?: boolean }) {
  const rateNote = c.rateState === "partial-delivery" ? "部分送达记录待核" :
    c.rateState === "missing-delivery" ? "缺少送达凭证" : "暂无送达凭证";
  return <dl className={styles.metrics}>
    <div><dt>确认送达</dt><dd>{c.confirmedDelivered} 家</dd>
      <small>共 {c.publishers} 家发布方</small></div>
    <div><dt>人工回复率</dt><dd>{rate(c.humanReplyRate)}</dd>
      <small>{c.rateState === "verified" ? c.humanReplies + " / " + c.confirmedDelivered + " 家" : rateNote}</small></div>
    <div><dt>上线成功率</dt><dd>{rate(c.verifiedSuccessRate)}</dd>
      <small>{c.rateState === "verified" ? c.verifiedLive + " / " + c.confirmedDelivered + " 家" : rateNote}</small></div>
    <div><dt>已核实付款（美元）</dt><dd>{c.paidCents === null ? "暂无凭证" : money(c.paidCents)}</dd>
      <small>{c.unverifiedPayments ? (c.paidCount ? "另有 " : "") + c.unverifiedPayments + " 笔待核" :
        c.paidCount ? c.paidCount + " 笔，含附加费" : overall ? "仅计已付金额" : null}</small></div>
  </dl>;
}

export function BacklinkStats({ outreach }: { outreach?: Stats | null }) {
  if (outreach === undefined) return null;
  if (outreach === null) return <p className={styles.unavailable}>外链成效暂时无法核实。</p>;
  const c = outreach.overall;
  return <section aria-label="外链成效" className={styles.block}>
    <div className={styles.heading}>
      <h2>外链成效</h2>
      <span>全部周次 · 每家发布方只计一次</span>
      <span className={styles.goal} data-met={c.humanReplyTargetMet ?? undefined}>
        人工回复率目标高于 10%
        {c.humanReplyTargetMet === null ? "" : c.humanReplyTargetMet ? " · 已达标" : " · 未达标"}
      </span>
    </div>
    <Metrics counts={c} overall/>
    <details>
      <summary>按目标页查看成效与待核记录</summary>
      <p>两项比例均以确认送达的发布方为分母。人工回复须有回执，上线链接须通过验收，已失效的链接不计入。列表筛选不影响这里的结果。</p>
      {targets.map(([key, label]) => <div className={styles.group} key={key}>
        <h3>{label}</h3><Metrics counts={outreach.byTarget[key]}/>
      </div>)}
      <p>仅自动回复 {c.autoOnly} 家 · 退信 {c.bounced} 家 · 送达待核 {c.uncertain} 家 · 缺少送达凭证 {c.deliveryUnknown} 家</p>
      {(c.unpairedHumanReplies > 0 || c.unpairedLive > 0) &&
        <p>未能匹配送达记录或目标页的人工回复有 {c.unpairedHumanReplies} 家，上线记录有 {c.unpairedLive} 家，均未计入比例。</p>}
      {(c.ambiguousPublishers > 0 || outreach.excludedSourceRows > 0) &&
        <p>发布方身份待核 {c.ambiguousPublishers} 家，已排除自有站点或来源不明的记录 {outreach.excludedSourceRows} 条。</p>}
    </details>
  </section>;
}
