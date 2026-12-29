import type { ColdValuationCard } from "@/lib/cold-valuation";
import { AttributionState } from "./AttributionState";
import { SeoAnchor } from "./SeoAnchor";
import s from "./BacklinkStats.module.css";

const number = (n: number | null) => n === null ? "待核" : n.toLocaleString("zh-CN");
const percent = (n: number | null) => n === null ? "待核" : (100*n).toFixed(2)+"%";
function Link({ href }: { href: string }) {
  return <SeoAnchor href={href} target="_blank" rel="noopener noreferrer nofollow">{href}</SeoAnchor>;
}

export function ColdValuationPanel({ value }: { value?: ColdValuationCard | null }) {
  return <section className={s.block} aria-label="Flatkey 冷启动价值评估">
    <div className={s.heading}><h2>Flatkey 冷启动价值评估</h2>
      <span>洛杉矶时间 · {value ? "截至 " + value.cutoff : "待核"}</span>
    </div>
    {!value ? <p><AttributionState state="unknown"/> · 暂无估值回执，缺少同会话证据。</p> : <>
      <details><summary>统计口径说明</summary>来源会话按 GA4 来源汇总。发布位归因须核对原链接、落地页和匿名会话凭证。</details>
      {value.periods.map(p => <details key={p.period+p.days} open={p.period === "current" && p.days === 28}>
        <summary>{p.period === "current" ? "本期" : "上期"} {p.days} 天 · {p.start} 至 {p.end} · <AttributionState state={p.auditState}/></summary>
        <dl className={s.metrics}>
          <div><dt>全站会话</dt><dd>{number(p.total)}</dd></div>
          <div><dt>目录来源会话</dt><dd>{number(p.sourceSessions)}</dd></div>
          <div><dt>Unassigned</dt><dd>{number(p.unassigned)}</dd></div>
          <div><dt>发布位会话</dt><dd>{number(p.sessions)}</dd></div>
          <div><dt>占全站会话</dt><dd>{percent(p.share)}</dd></div>
          <div><dt>注册事件</dt><dd>{number(p.registrations)}</dd></div>
          <div><dt>购买次数</dt><dd>{number(p.purchases)}</dd></div>
          <div><dt>注册会话占比</dt><dd>{percent(p.registrationRate)}</dd></div>
          <div><dt>购买会话占比</dt><dd>{percent(p.purchaseRate)}</dd></div>
          <div><dt>收入（美元）</dt><dd>{number(p.revenue)}</dd></div>
        </dl>
        {p.denominatorConflict && <p>总数校验冲突 · 来源行合计 {number(p.rowSum)} · 与全站相差 {number(p.difference)}
          {p.nativeTotal !== null && <> · 独立会话总数 {number(p.nativeTotal)}</>}</p>}
        {p.missingDays > 0 && <p>缺少 {p.missingDays} 天的同会话证据。</p>}
        {p.overlap > 0 && <p>另有 {p.overlap} 个发布页与外链台账重合，归因待核。</p>}
        {p.sourceConflict && <p>来源会话与逐会话记录不一致，发布位归因待核。</p>}
        {p.channelConflict && <p>Unassigned 会话数与逐会话记录不一致，归因待核。</p>}
        {p.duplicateDays.length > 0 && <p>重复凭证涉及 {p.duplicateDays.join(" · ")}，归因待核。</p>}
        {p.unresolved !== null && p.unresolved > 0 && <p>另有 {number(p.unresolved)} 次会话归因待核。</p>}
        {p.rows.map(row => <div className={s.period} key={JSON.stringify([row.publisher, row.medium, row.landing])}>
          <strong>{row.publisher} · <AttributionState state={row.auditState}/></strong>
          <p>{row.medium} · {row.landing}{row.exactPath === false && " · 完整目标待核"} · 来源会话 {number(row.sourceSessions)} · {row.sessions === null
            ? "同会话归因待核" : "发布位会话 " + number(row.sessions)}</p>
          {row.sessions !== null && <p>注册事件 {number(row.registrations)} · 购买次数 {number(row.purchases)} · 收入（美元）{number(row.revenue)}</p>}
          {row.listing && <p><Link href={row.listing.listingUrl}/></p>}
        </div>)}
        {p.missingPublishers.length > 0 && <details>
          <summary>缺少来源记录 · {p.missingPublishers.length} 家</summary>
          {p.missingPublishers.map(row => <p key={row.publisher}>
            <Link href={row.listingUrl}/> · <AttributionState state="unknown"/>
          </p>)}
        </details>}
        {p.evidence.length > 0 && <details><summary>逐会话凭证</summary><p>{p.evidence.join(" · ")}</p></details>}
      </details>)}
      <details><summary>SubmitDirs 上线证据 · {value.placements.length} 个发布页</summary>
        {value.placements.map(p => <div key={p.publisher} className={s.period}>
          <strong>{p.publisher} · <AttributionState state="observed"/></strong>
          <p><Link href={p.listingUrl}/> · {p.evidence}</p>
          <p>已核实目标路径 {p.targets.join(" · ") || "待核"}</p>
        </div>)}
      </details>
      <details><summary>来源凭证</summary><p>{value.observedAt} · {value.sourceSha256}</p></details>
    </>}
  </section>;
}
