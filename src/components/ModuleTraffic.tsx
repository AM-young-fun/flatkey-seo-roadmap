import type {TrafficDisplay} from "../lib/traffic-display";
import styles from "./ModuleTraffic.module.css";

const money=(n:number)=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(n/1e6);
const pct=(n:number)=> (n*100).toFixed(1)+"%";
function delta(n?:number|null,b?:number|null){
  if(n==null||b==null||b===0)return "—";
  return (n>b?"+":"")+pct((n-b)/b);
}
type Window=NonNullable<TrafficDisplay>[number];
function groups(w:Window){
  const b=w.landing?.buckets;
  if(!b)return [];
  return [["首页和其他功能页",b.home+b.other],["GPU",b.gpu+b.gpuContent],["Prompt",b.prompt+b.promptContent],
    ["API",b.api+b.apiContent],["其他博客和工具",b.blog+b.tool],["非公开入口",b.nonPublic],
    ["未分配",b.unassigned],["未分类",b.unclassified]] as const;
}
export function ModuleTraffic({windows}:{windows?:TrafficDisplay}){
  if(!windows?.[1])return null;
  const [now,prior]=windows;
  const peers=now.peers.filter(p=>p.sessions!==null);
  const previous=groups(prior);
  const total=now.landing?.sessions;
  const provisional=windows.some(w=>[w.organic,w.all,w.landing,...w.peers].some(x=>x?.freshness==="intraday"));
  return <section className={styles.panel}>
    <h2>自然搜索流量与营收</h2>
    <small>洛杉矶时间 · {now.start} 至 {now.end} · 对比 {prior.start} 至 {prior.end}{provisional?" · 含日内数据":""}</small>
    <div className={styles.layout}>
      <div>
        <h3>Flatkey 渠道营收</h3>
        <strong>{now.organic?money(now.organic.micros):"待核验"}</strong>
        <p>较上期 {delta(now.organic?.micros,prior.organic?.micros)} · 上期 {prior.organic?money(prior.organic.micros):"—"}</p>
        <p>付费用户 {now.organic?.payers??"—"} 人 · 购买事件 {now.organic?.events??"—"} 次</p>
        <p>全渠道 {now.all?money(now.all.micros):"—"} · 自然搜索占比 {now.all?.micros&&now.organic?pct(now.organic.micros/now.all.micros):"—"}</p>
        <small>按 GA4 会话渠道统计购买收入（美元），不代表净结算金额。</small>
        <h3>其他站群流量</h3>
        <p>{peers.length===5?"合计":"已核实 "+peers.length+"/5 站"} · {peers.length?peers.reduce((sum,p)=>sum+(p.sessions??0),0):"—"} 次会话</p>
        {now.peers.map(p=><div className={styles.peer} key={p.site}>{p.site}<span>{p.sessions??"待核验"}{p.freshness==="intraday"?" · 日内":""}</span></div>)}
      </div>
      <div>
        <h3>Flatkey 模块流量分布</h3>
        <div className={styles.row}><span>入口模块</span><span>会话</span><span>占比</span><span>环比</span></div>
        {groups(now).map(([name,n],i)=>{
          const share=total&&now.landing&&now.landing.residual>=0?n/total:null;
          return <div key={name} className={styles.row}><span>{name}</span><b>{n}</b><span>{share===null?"—":pct(share)}</span><span>{delta(n,previous[i]?.[1])}</span>
            {share!==null&&<i style={{width:pct(share)}}/>}</div>;
        })}
        <p>GA4 总计 {total??"—"} · 总计与明细差额 {now.landing?.residual??"—"}</p>
        <small>按着陆页归类。GPU、Prompt 和 API 含对应博客和工具页。占比以 Flatkey 自然搜索会话总数为准，站群单列。</small>
      </div>
    </div>
  </section>;
}
