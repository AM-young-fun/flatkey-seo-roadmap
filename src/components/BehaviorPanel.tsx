import type { BehaviorDisplay } from "../lib/behavior-display";
import type { BrowserOverviewView } from "../lib/seo-signals";
import styles from "./BehaviorPanel.module.css";

type Data = NonNullable<BehaviorDisplay>;
type Week = Data["weeks"][number];
type Checkout = NonNullable<Data["checkout"]>;
const steps = {
  review_opened: "打开订单确认页", payment_form_opened: "打开付款表单", pay_clicked: "点击付款",
  pay_failed: "付款失败或未确认", paid_shown: "显示付款成功提示",
};
const entries = {
  signup_prompt: "注册后自动弹窗", offer_link: "钱包优惠链接", return_prompt: "回访优惠弹窗",
  workbench: "工作台", page_prompt: "页面提示", unknown: "未标记入口",
};
const routes = {
  root: "/", pt: "/pt", br: "/br", prompts: "/prompts", models: "/models", pricing: "/pricing",
  chinaApi: "/chinese-ai-models-api", compute: "/compute", blog: "/blog", playground: "/playground",
};
const endpoints = [
  ["root", "官网根路径"], ["pt", "葡语首页"], ["br", "巴西专题"], ["prompts", "Prompt 目录"],
  ["models", "模型目录"], ["blog", "博客"], ["compute", "GPU 目录"], ["pricing", "价格页"],
] as const;
const localTime = (value: string) => new Intl.DateTimeFormat("zh-CN", {
  timeZone: "America/Los_Angeles", year:"numeric", month:"2-digit", day:"2-digit", hour:"2-digit", minute:"2-digit", hourCycle:"h23",
}).format(new Date(value));
const fmt = (n?: number | null) => n == null ? "—" : n.toLocaleString("zh-CN");
const change = (a?: number, b?: number) => a == null || b == null ? "—" : (a > b ? "+" : "") + fmt(a - b);
const sumLabel = (step: Checkout["steps"][number]) => fmt(step.events) + " 次 · " + fmt(step.users) + " 人";
function Outcomes({ current, prior, preliminary }: {current: Week; prior: Week; preliminary?: BrowserOverviewView | null}) {
  const earlier = preliminary?.ga4.find(r=>r.kind==="registeredUsers" && r.site==="flatkey.ai" &&
    r.start===current.start && r.end===current.end)?.value;
  const metrics = [
    ["注册成功人数",current.signup?.users,prior.signup?.users], ["注册成功次数",current.signup?.events,prior.signup?.events],
    ["付费人数",current.purchase?.users,prior.purchase?.users], ["购买事件次数",current.purchase?.events,prior.purchase?.events],
  ] as const;
  return <div>
    <h3>自然搜索带来的注册与购买</h3>
    <p className={styles.note}>GA4 · 洛杉矶时间 · {current.start} 至 {current.end}<br/>对比 {prior.start} 至 {prior.end}</p>
    <table aria-label="自然搜索注册与购买对比">
      <thead><tr><th>指标</th><th>本期</th><th>上期</th><th>增减</th></tr></thead>
      <tbody>{metrics.map(([label,a,b])=><tr key={label}><th scope="row">{label}</th><td>{fmt(a)}</td><td>{fmt(b)}</td><td>{change(a,b)}</td></tr>)}</tbody>
    </table>
    <p className={styles.note}>按会话渠道和成功事件统计，人数在每个时段内去重。购买收入见上方营收。{earlier!=null && current.signup && earlier!==current.signup.users &&
      <>同一时段的早期快报曾记录 {fmt(earlier)} 名注册用户。此处单独核对注册成功事件。</>}</p>
  </div>;
}
function Clarity({rows}:{rows: Data["clarity"]}) {
  const byKey = new Map(rows.map(row=>[row.key,row]));
  const session = (k:string)=>fmt(byKey.get(k)?.sessions);
  const times=rows.map(r=>r.at).sort((a,b)=>Date.parse(a)-Date.parse(b));
  const wallet=byKey.get("site:wallet");
  const signup=byKey.get("site:sign-up");
  const views = [["site:all","从官网进入"], ["site:console","访问控制台"], ["site:sign-up","访问注册页"],
    ["site:wallet","访问钱包页"], ["site:sign-up+wallet","注册页和钱包页都访问过"]];
  return <div>
    <h3>官网访客去哪了</h3>
    <p className={styles.note}>Clarity · 全渠道 · 每次查看时的过去 3 天<br/>洛杉矶时间 {localTime(times[0])} 至 {localTime(times[times.length-1])} 采集</p>
    <table aria-label="从官网进入的会话"><thead><tr><th>同一会话内</th><th>会话数</th><th>快速后退</th></tr></thead>
      <tbody>{views.map(([key,label])=><tr key={key}><th scope="row">{label}</th><td>{session(key)}</td>
        <td>{fmt(byKey.get(key)?.friction?.quick)}</td></tr>)}</tbody></table>
    <p className={styles.note}>已排除机器人。各行会话可能重叠，访问顺序未知，快速后退也可能来自登录跳转。</p>
    <details><summary>按官网入口查看</summary>
      <table aria-label="各入口到注册页和钱包页的访问"><thead><tr><th>入口</th><th>到注册页</th><th>到钱包页</th></tr></thead>
        <tbody>{endpoints.map(([id,label])=><tr key={id}><th scope="row">{label}</th><td>{session(id+":sign-up")}</td><td>{session(id+":wallet")}</td></tr>)}</tbody>
      </table>
      <p className={styles.note}>只统计从所列入口开始的会话，目录含下级页面。各次筛选时间略有差异，不能据此计算成交率。</p>
      {signup?.devices&&<p>注册页访问中，桌面端 {signup.devices[0]} 次，移动端 {signup.devices[1]} 次，其他设备 {signup.devices[2]} 次。</p>}
      {wallet?.devices&&<p>钱包页访问中，桌面端 {wallet.devices[0]} 次，移动端 {wallet.devices[1]} 次，其他设备 {wallet.devices[2]} 次。</p>}
      {wallet && wallet.brazil!=null && <p>钱包页访问中，巴西占 {wallet.brazil} / {wallet.sessions} 个会话。</p>}
    </details>
  </div>;
}
function CheckoutDetail({checkout}: {checkout: Checkout}) {
  return <details>
    <summary>查看付款流程和各入口表现</summary>
    <p>注册后的首付优惠会自动弹出。钱包优惠链接由用户主动打开。各步骤分别统计，同一人可能多次操作。</p>
    {checkout.steps.map(s=><div className={styles.step} key={s.step}>
      <h4>{steps[s.step]} <span>{sumLabel(s)}</span></h4>
      {s.entries ? <ul>{s.entries.map(e=><li key={e.entry}>{entries[e.entry]} <b>{fmt(e.events)} 次</b> · {fmt(e.users)} 人</li>)}</ul> :
        <span className={styles.note}>入口明细待核验</span>}
    </div>)}
    <p className={styles.note}>付款成功提示只反映前端显示。成交以 GA4 购买事件为准。各步骤没有逐人关联，不能相减计算放弃人数。</p>
  </details>;
}
function PathDetail({weeks}: {weeks: Week[]}) {
  const [current,prior]=weeks;
  const paths = current?.signup?.paths, orders = current?.purchase?.paths;
  if (!paths && !orders) return null;
  const keys=Object.keys(routes) as (keyof typeof routes)[];
  const count=(row: Week, key: keyof typeof routes, field: "signup"|"purchase")=>
    row[field]?.paths?.examples.find(r=>r.route===key)?.events;
  return <details>
    <summary>核查着陆路径和跨域重名</summary>
    <p>以下为 GA4 事件所带的着陆路径。域名和按钮仍需同一会话的证据。注册统计覆盖官网与控制台，购买统计还包括路由服务。</p>
    <table aria-label="着陆路径中的事件次数"><thead><tr><th>路径样本</th><th>本期注册</th><th>上期注册</th><th>本期购买</th></tr></thead>
      <tbody>{keys.filter(k=>weeks.some(w=>count(w,k,"signup")!=null||count(w,k,"purchase")!=null)).map(k=>
        <tr key={k}><th scope="row">{routes[k]}{[paths,prior?.signup?.paths,orders].some(p=>p?.examples.some(x=>x.route===k&&x.candidate==="ambiguous"))&&"（跨域重名）"}</th>
          <td>{fmt(count(current,k,"signup"))}</td><td>{fmt(count(prior,k,"signup"))}</td><td>{fmt(count(current,k,"purchase"))}</td></tr>)}</tbody>
    </table>
    <p className={styles.note}>只列出可公开的路径样本。— 表示没有可核实的明细。{paths && <>本期注册中，{paths.buckets.ambiguous} 次涉及跨域重名，{paths.excluded} 次未分配到路径。</>}
      {orders && <>本期购买中，{orders.buckets.ambiguous} 次涉及跨域重名。</>}</p>
  </details>;
}
export function BehaviorPanel({report,preliminary}:{report?:BehaviorDisplay;preliminary?:BrowserOverviewView|null}) {
  if (!report) return null;
  const {weeks,clarity,checkout}=report;
  const action=checkout?.steps.find(s=>s.step==="pay_clicked");
  const offer=action?.entries?.find(e=>e.entry==="offer_link");
  const promo=action?.entries?.find(e=>e.entry==="signup_prompt");
  const missing=checkout?.purchasePosition;
  const noPlace=checkout?.signupPosition;
  const root=weeks.map(w=>w.signup?.paths?.examples.find(e=>e.route==="root"&&e.candidate==="ambiguous")?.events);
  const unmarked=action?.entries?.find(e=>e.entry==="unknown");
  return <section className={styles.panel} aria-label="注册与付费入口">
    <h2>注册与付费入口</h2>
    <div className={styles.columns}>
      {weeks.length===2&&<Outcomes current={weeks[0]} prior={weeks[1]} preliminary={preliminary}/>}
      {!!clarity.length&&<Clarity rows={clarity}/>}
    </div>
    {checkout&&<div className={styles.insight}>
      {root[0]!=null&&root[1]!=null&&root[0]!==root[1]&&<p>根路径的注册成功事件从 <b>{root[1]}</b> 次变为 <b>{root[0]}</b> 次。官网和控制台都有这个路径，需先核对入口域名。</p>}
      {offer&&promo&&<p>钱包优惠链接记录了 <b>{offer.events}</b> 次付款点击，注册后弹窗记录了 <b>{promo.events}</b> 次。{unmarked&&<>还有 {unmarked.events} 次未标记入口。</>}</p>}
      {noPlace&&<p>含路由服务的报表中，{noPlace.events} 次注册成功事件有 {noPlace.missing} 次未标记操作位置。</p>}
      {missing&&<p>{missing.events} 次购买中有 {missing.missing} 次未标记操作位置。各入口带来的收入仍待核实。</p>}
    </div>}
    {!report.aligned&&<p className={styles.note}>营收来源有更新，正在重新核对自然搜索数据。</p>}
    {checkout&&<CheckoutDetail checkout={checkout}/>}
    <PathDetail weeks={weeks}/>
  </section>;
}
