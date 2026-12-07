"use client";
import type { OverviewKeywordSummary, OverviewTrafficGoal } from "@/lib/overview-summary";
import type { SeoReadState } from "./useSeoAnalytics";
import { BarPlot, ChartPanel, chartNumber } from "./OverviewCharts";
import styles from "./OverviewCharts.module.css";
import closeout from "./OverviewCloseout.module.css";
import { CLOSEOUT_CORE_BASELINE, CLOSEOUT_TRAFFIC_TARGET, closeoutCoreGoals, closeoutCoreKeywords } from "@/lib/seo-quarter-targets";
import { SeoAnchor } from "./SeoAnchor";
import { OverviewMarketKeywordPlan } from "./OverviewMarketKeywordPlan";

const shortDay = (day: string) => `${Number(day.slice(5, 7))}月${Number(day.slice(8, 10))}日`;

type CoreKeywords = NonNullable<OverviewKeywordSummary["core"]>;

const defaultCoreKeywords: CoreKeywords = closeoutCoreKeywords.map(word => ({
  keyword: word.keyword, country: word.country, language: word.language, url: "https://flatkey.ai" + word.path,
  rank: null, rankObservedAt: null, rankTarget: word.rankTarget, goal: closeoutCoreGoals(word), metrics: null, otherPages: [], queryCheckedThrough: null,
  baseline: "baseline" in word ? word.baseline : null,
}));

export function OverviewGoalCharts({ traffic, trafficStatus }: {
  traffic: OverviewTrafficGoal | null;
  trafficStatus?: React.ReactNode;
}) {
  const rollingPending = traffic?.mode === "rolling" && traffic.sessions === null;
  const fallback = rollingPending ? traffic.fallback : null;
  const window = fallback ?? traffic?.period;
  const sessions = traffic?.sessions ?? fallback?.sessions ?? null;
  const sources = fallback?.sources ?? traffic?.sources;
  const monthly = traffic?.monthly;
  const monthlyDaily = monthly?.dailySessions ?? null;
  const trafficDay = sessions !== null ? window?.end : null;
  const progress = monthlyDaily === null ? null : monthlyDaily / CLOSEOUT_TRAFFIC_TARGET * 100;
  const note = [traffic ? `剩余 ${traffic.daysRemaining} 天` : null, trafficDay ? `流量截至 ${shortDay(trafficDay)}` : null].filter(Boolean).join(" · ");

  return <ChartPanel title="2026 收官季目标进度" note={note} className={closeout.panel}>
    <section className={closeout.traffic} aria-labelledby="closeout-traffic">
      <h3 id="closeout-traffic">Flatkey SEO成果会话</h3>
      <dl className={closeout.trafficStats}>
        <div><dt>{traffic?.mode === "final" ? "季末实绩" : fallback ? "上次归档 7 日合计" : "最近 7 日合计"}</dt>
          <dd className={closeout.primaryValue}>{sessions === null ? <small>待采集</small> : <>{chartNumber(sessions)} <small>次</small></>}</dd></div>
        <div><dt>月度日均</dt>
          <dd className={closeout.primaryValue}>{monthlyDaily === null ? <small>待采集</small> : <>{chartNumber(monthlyDaily)} <small>次/天</small></>}</dd>
          {monthly && <p>{shortRange(monthly.start, monthly.end)}</p>}</div>
        <div><dt>季度日均目标</dt><dd>{chartNumber(CLOSEOUT_TRAFFIC_TARGET)} <small>次/天</small></dd></div>
      </dl>
      {progress !== null && monthlyDaily !== null && <div className={closeout.progress}>
        <div><span>季度目标达成率 <b>{chartNumber(progress)}%</b>（按月度日均）</span>
          <span>{monthlyDaily >= CLOSEOUT_TRAFFIC_TARGET ? "已达季度目标" : `距目标 ${chartNumber(CLOSEOUT_TRAFFIC_TARGET - monthlyDaily)} 次/天`}</span></div>
        <progress aria-label="季度流量目标达成率" max={CLOSEOUT_TRAFFIC_TARGET} value={Math.min(monthlyDaily, CLOSEOUT_TRAFFIC_TARGET)} />
      </div>}
      {rollingPending ? <p className={closeout.context}>洛杉矶 {shortDay(traffic.period.end)} 截止窗口待采{fallback && `，当前显示 ${shortRange(fallback.start, fallback.end)} 合计`}。</p>
        : trafficDay && window && <p className={closeout.context}>洛杉矶 {shortRange(window.start, window.end)} · 7 个完整自然日</p>}
      {sources && <p className={closeout.context}>自然搜索 {chartNumber(sources.organic)} 次 · 非广告外链 {chartNumber(sources.referrals)} 次</p>}
      <p className={closeout.context}>Flatkey 与全部集群站点，非广告外链含集群站跳转。</p>
      {trafficStatus}
    </section>
  </ChartPanel>;
}

function OverviewCoreKeywordDetails({ core }: { core: CoreKeywords }) {
  const checkedThrough = core.find(word => word.queryCheckedThrough)?.queryCheckedThrough;
  return <section className={closeout.keywords} aria-labelledby="closeout-keywords">
    <header>
      <h3 id="closeout-keywords">核心关键词明细</h3>
      <p>展示、点击和 CTR 取同市场原词及承接页近 28 日的 GSC 数据{checkedThrough ? `，已查至 ${shortDay(checkedThrough)}` : ""}。排名采用同市场实查记录。</p>
    </header>
    <p className={closeout.scrollHint}>横向滑动可查看全部指标。</p>
    <div className={closeout.tableWrap} tabIndex={0} role="region" aria-label="核心关键词明细表">
      <table className={closeout.coreTable} aria-label="核心关键词季度目标">
        <thead><tr><th scope="col">核心原词与承接页</th><th scope="col">市场</th><th scope="col">同市场排名</th><th scope="col">展示</th><th scope="col">点击</th><th scope="col">CTR</th></tr></thead>
        <tbody>{core.map(word => <tr key={word.country + word.keyword}>
          <th scope="row"><SeoAnchor href={word.url}>{word.keyword}<small>{word.url.replace("https://flatkey.ai", "")}</small></SeoAnchor>
            {word.otherPages.length > 0 && <details className={closeout.otherPages}>
              <summary>其他有展示的页面（{word.otherPages.length}）</summary>
              <ul>{word.otherPages.map(page => <li key={page.url}>
                <SeoAnchor href={page.url}>{page.url.replace("https://flatkey.ai", "")}</SeoAnchor>
                <small>{page.impressions} 次展示 · {page.clicks} 次点击{page.position != null ? ` · GSC 平均 ${chartNumber(page.position)}` : ""}</small>
              </li>)}</ul>
            </details>}
          </th>
          <td>{word.country} · {word.language}</td>
          <td><strong className={word.rank === null ? closeout.pending : undefined}>{word.rank ?? "待实查"}</strong>
            {word.rank !== null && <span className={closeout.rankStatus} data-met={word.rank <= word.rankTarget}>{word.rank <= word.rankTarget ? "已达标" : "未达标"}</span>}
            <small className={closeout.metricGoal}>目标前 {word.rankTarget}</small>
            {word.metrics?.position != null && <small>GSC 平均 {chartNumber(word.metrics.position)}</small>}</td>
          <td><CloseoutMetric value={word.metrics?.impressions} target={word.goal.impressions} />
            {word.metrics ? <small>截至 {shortDay(word.metrics.end)}</small> : word.queryCheckedThrough ? <small>截至 {shortDay(word.queryCheckedThrough)} 无 GSC 记录</small> : null}
            {word.baseline && <small>基线 {chartNumber(word.baseline.impressions)}</small>}</td>
          <td><CloseoutMetric value={word.metrics?.clicks} target={word.goal.clicks} />
            {word.baseline && <small>基线 {chartNumber(word.baseline.clicks)}</small>}</td>
          <td><CloseoutMetric value={word.metrics?.ctr} target={word.goal.ctr} unit="%" /></td>
        </tr>)}</tbody>
      </table>
    </div>
    <p className={closeout.context}>GSC 平均排名另行列示。基线区间为 {CLOSEOUT_CORE_BASELINE.start} 至 {CLOSEOUT_CORE_BASELINE.end}。</p>
  </section>;
}

const shortRange = (start: string, end: string) => `${shortDay(start)}–${shortDay(end)}`;

function CloseoutMetric({ value, target, unit = "" }: { value?: number | null; target: number | null; unit?: string }) {
  return <>
    <strong className={value == null ? closeout.pending : undefined}>{value == null ? "暂无数据" : chartNumber(value) + unit}</strong>
    <small className={closeout.metricGoal}>{target === null ? "目标待定" : "目标 " + chartNumber(target) + unit}</small>
  </>;
}

export function OverviewReadFailure({ title, error, retry }: { title: string; error: string; retry: () => void }) {
  return <ChartPanel title={title} note="">
    <div className="loadError" role="alert"><span>{error}</span><button type="button" onClick={retry}>重新加载</button></div>
  </ChartPanel>;
}

export function OverviewGoalSection({ traffic }: { traffic: SeoReadState<OverviewTrafficGoal> }) {
  return <OverviewGoalCharts traffic={traffic.data}
    trafficStatus={traffic.error ? <div className="loadError" role="alert"><span>{traffic.error}</span><button type="button" onClick={traffic.retry}>重新加载</button></div>
      : traffic.loading ? <p role="status">正在读取季度流量目标…</p> : undefined} />;
}

function KeywordReadError({ error, retry }: { error: string; retry: () => void }) {
  return <div className="loadError" role="alert"><span>{error}</span><button type="button" onClick={retry}>重新加载</button></div>;
}

export function OverviewKeywordProgress({ growth, ranking }: {
  growth: SeoReadState<OverviewKeywordSummary>;
  ranking: SeoReadState<OverviewKeywordSummary>;
}) {
  const coverage = growth.data?.publishedCoverage;
  const effective = ranking.data?.coverage;
  const core = growth.data?.core ?? defaultCoreKeywords;
  const measured = core.filter(word => word.rank !== null).length;
  const reached = core.filter(word => word.rank !== null && word.rank <= word.rankTarget).length;
  const value = coverage?.total ? coverage.published / coverage.total * 100 : null;
  return <ChartPanel title="关键词覆盖与排名" className={closeout.panel}>
    <div className={styles.keywordProgress}>
      <section aria-labelledby="overview-published-keywords">
        <h3 id="overview-published-keywords">关键词覆盖</h3>
        {coverage && value !== null ? <>
          <p className={styles.note}>已有上线页关联词 {chartNumber(coverage.published)} · 季度规划词 {chartNumber(coverage.planned)} · 核心词 {chartNumber(coverage.core)}</p>
          <div className={closeout.progress}>
            <div><span>已由上线页覆盖</span><b>{chartNumber(value)}%</b></div>
            <progress aria-label="已由上线页覆盖的关键词" max={coverage.total} value={coverage.published} />
          </div>
          <p className={styles.note}>{chartNumber(coverage.published)} / {chartNumber(coverage.total)} 个去重关键词</p>
        </> : growth.error ? <KeywordReadError error={growth.error} retry={growth.retry} />
          : <p className={styles.note} role="status">{growth.loading ? "正在读取季度规划和上线证据…" : "关键词覆盖数据待核。"}</p>}
      </section>
      <section aria-labelledby="overview-effective-keywords">
        <h3 id="overview-effective-keywords">当前有效关键词排名</h3>
        <p className={styles.note}>统计已确认的搜索结果前 100 名，同一个词只计一次。</p>
        {effective ? <>
          <BarPlot rows={[{ label: "前 100 关键词", value: effective.total }, { label: "其中前 50", value: effective.top50 }]} unit="个原词" showAxis={false} />
          <details className={styles.closeoutDetails}>
            <summary>查看市场和排名区间分布</summary>
            <div className={styles.two}>
              <section><h4>市场占比</h4><BarPlot rows={effective.markets.map(market => ({
                label: market.label, value: market.share === null ? null : market.share * 100,
                suffix: `${market.count} 个原词 · ${market.share === null ? "—" : (market.share * 100).toFixed(1) + "%"}`,
              }))} unit="%" denominator={`${effective.total} 个已确认前 100 原词`} empty="暂无有效排名" /></section>
              <section><h4>排名区间</h4><BarPlot rows={effective.bands.map(band => ({
                label: band.label, value: band.share === null ? null : band.share * 100,
                suffix: `${band.count} 个原词 · ${band.share === null ? "—" : (band.share * 100).toFixed(1) + "%"}`,
              }))} unit="%" denominator={`${effective.total} 个已确认前 100 原词`} empty="暂无有效排名" /></section>
            </div>
          </details>
          {ranking.data?.partial ? <p className={styles.note}>部分排名来源暂未读齐。</p> : null}
        </> : ranking.error ? <KeywordReadError error={ranking.error} retry={ranking.retry} />
          : <p className={styles.note} role="status">{ranking.loading ? "正在读取有效排名…" : "暂无可核验的近期排名。"}</p>}
      </section>
    </div>
    <div className={closeout.coreKeywords}>
      <OverviewMarketKeywordPlan />
      <section className={closeout.ranking} aria-labelledby="closeout-ranking">
        <div>
          <h3 id="closeout-ranking">核心关键词排名目标</h3>
          <div className={closeout.rankHeadline}><strong>{measured ? chartNumber(reached) : core.length}</strong>
            <span>{measured ? ` / ${core.length} 词已达标` : " 词排名待核验"}</span></div>
        </div>
        {measured > 0 && <dl className={closeout.rankStats}>
          <div><dt>已核排名</dt><dd>{measured} 词</dd></div>
          <div><dt>待核排名</dt><dd>{core.length - measured} 词</dd></div>
        </dl>}
      </section>
      <OverviewCoreKeywordDetails core={core} />
    </div>
  </ChartPanel>;
}
