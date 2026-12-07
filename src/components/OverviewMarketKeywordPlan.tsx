import { marketKeywordBreakthroughCount, marketKeywordPlan } from "@/lib/overview-market-keyword-plan";
import { chartNumber } from "./OverviewCharts";
import styles from "./OverviewCloseout.module.css";
import { SeoAnchor } from "./SeoAnchor";

export function OverviewMarketKeywordPlan() {
  const total = marketKeywordPlan.reduce((count, market) => count + market.keywords.length, 0);
  const breakthroughs = marketKeywordPlan.length * marketKeywordBreakthroughCount;

  return <section className={styles.marketPlan} aria-labelledby="market-keyword-plan">
    <header>
      <h3 id="market-keyword-plan">核心关键词攻坚</h3>
      <p className={styles.context}>{total} 个词 · {breakthroughs} 个重点突破 · {total - breakthroughs} 个先做内容 · 首轮截至 12 月 31 日</p>
      <p className={styles.context}>月均搜索量为 Ahrefs 12 月 7 日估算。</p>
    </header>
    {marketKeywordPlan.map(market => {
      const heading = `market-keyword-plan-${market.id}`;
      return <section key={market.id} aria-labelledby={heading}>
        <h4 id={heading}>{market.label} · {market.keywords.length} 个词</h4>
        <div className={styles.tableWrap} tabIndex={0} role="region" aria-labelledby={heading}>
          <table className={`${styles.coreTable} ${styles.marketPlanTable}`} aria-labelledby={heading}>
            <thead><tr>
              <th scope="col">关键词与承接页</th><th scope="col">优先级</th>
              <th scope="col">估算月均搜索量</th><th scope="col">本轮动作</th>
            </tr></thead>
            <tbody>{market.keywords.map((item, index) => {
              const priority = index < marketKeywordBreakthroughCount;
              return <tr key={item.keyword}>
                <th scope="row">
                  {item.preview ? <>{item.keyword}<small><SeoAnchor href={item.destination}>官方测试页 · 待发布审批</SeoAnchor></small></>
                    : <SeoAnchor href={`https://flatkey.ai${item.destination}`}>{item.keyword}<small>{item.destination}</small></SeoAnchor>}
                </th>
                <td><span className={styles.planPriority} data-priority={priority ? "breakthrough" : "content"}>{priority ? "重点突破" : "先做内容"}</span></td>
                <td>{chartNumber(item.volume)}</td>
                <td>{item.action}</td>
              </tr>;
            })}</tbody>
          </table>
        </div>
      </section>;
    })}
  </section>;
}
