"use client";

import { classifyBacklink, competitorIssue, sourcePriority } from "@/lib/backlink-scope";
import { billingMonthInLA } from "@/lib/reporting-clock";
import { useState } from "react";
import { budgetFor, canQuoteArticle, isArticleQuote, costStages, estimate, money, type Backlink, type BacklinkResponse, type Quote } from "@/lib/backlink-types";
import { FeedbackButton as Button } from "./FeedbackButton";
import s from "./BacklinkCosts.module.css";

type Props = {
  data: BacklinkResponse;
  item: Backlink;
  month: string;
  save: (change: Record<string, unknown>) => Promise<void>;
  saving: boolean;
};
type Offer = Omit<Quote, "id" | "state">;
type Action = Exclude<Quote["state"], "pending">;
const decisions = {
  reserved: ["核准报价", "审核意见", "确认核准"],
  paid: ["登记已付", "付款凭证", "确认登记已付"],
  cancelled: ["取消报价", "取消原因", "确认取消报价"],
};
const fields = {
  amount: "含税报价（USD）", extra: "额外费用（USD）", visits: "预计有效访客",
  rate: "预计付费率（%）", cac: "目标获客成本（USD）",
};

// Parse decimal input as whole cents or basis points. Never silently round an offer.
function hundredths(value: string) {
  if (!/^(?:\d+\.?\d*|\.\d+)$/.test(value.trim())) return NaN;
  const [whole, fraction = ""] = value.trim().split(".");
  return fraction.length > 2 ? NaN : Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}

function Calculation({ quote, data }: { quote: Offer; data: BacklinkResponse }) {
  const { book } = data;
  if (!book.budget) return null;
  const { left } = budgetFor(book, quote.month);
  const result = estimate(quote, left, book.budget.ceilingCents);
  const enough = result.expected > 0 && quote.cacCents > 0;
  const within = enough && !result.exceeds && result.maximum >= quote.amountCents;
  return <div className={s.calc} aria-live="polite">
    <div className={s.row}>
      <strong>本次合计 {money(result.total)}</strong>
      <b className={within ? s.ok : s.warning}>{result.recommendation}</b>
    </div>
    <p>核准后当月共 {money(result.newTotal)}，{result.exceeds ? "超出上限 " + money(result.total - left)
      : "可用 " + money(left - result.total)}。</p>
    {enough ? <p>预计新增付费 {Number(result.expected.toFixed(2))} 人，获客成本 {money(Math.round(result.total / result.expected))} / 人。
      扣除额外费用后，报价建议不超过 {money(result.maximum)}。</p> :
      <p>补齐有效访客、付费率及目标获客成本后才可核准。</p>}
  </div>;
}

function OfferForm({ item, month, data, save, saving }: Props) {
  const [values, setValues] = useState({ amount: "", extra: "0.00", visits: "", rate: "", cac: "", evidence: "" });
  const [submitted, setSubmitted] = useState(false);
  const [email, setEmail] = useState(item.contact.includes("@") ? item.contact : "");
  const [confirmed, setConfirmed] = useState(false);
  const quote: Offer = {
    editorial: confirmed ? { email: email.trim(), noSelfSubmission: true, placement: "single_in_body" } : undefined,
    month, amountCents: hundredths(values.amount), extraCents: hundredths(values.extra),
    visits: /^\d+$/.test(values.visits.trim()) ? Number(values.visits) : NaN,
    rateBps: hundredths(values.rate), cacCents: hundredths(values.cac), evidence: values.evidence.trim(),
  };
  const errors = {
    amount: !(quote.amountCents > 0 && quote.amountCents <= 100_000_000) && "请输入大于零的金额，最多两位小数，最高 100 万美元。",
    extra: !(quote.extraCents <= 100_000_000) && "请输入非负金额，最多两位小数，最高 100 万美元。",
    visits: !(quote.visits <= 100_000_000) && "请输入 0 到 1 亿之间的整数。",
    rate: !(quote.rateBps <= 10_000) && "请输入 0 到 100 的百分数，最多两位小数。",
    cac: !(quote.cacCents <= 100_000_000) && "请输入非负金额，最多两位小数，最高 100 万美元。",
  };
  const valid = !Object.values(errors).some(Boolean);
  return <form noValidate className={s.form} onSubmit={event => {
    event.preventDefault();
    setSubmitted(true);
    if (valid && quote.evidence && !saving && event.currentTarget.reportValidity() && confirmed) void save({ action: "offer", id: item.id, quote });
  }}>
    <strong>单条正文链接报价 · {item.sourceUrl}</strong>
    <label>回复报价的编辑邮箱
      <input className="ui-input" type="email" maxLength={254} required disabled={saving} value={email}
        onChange={e => setEmail(e.target.value)}/>
    </label>
    <label className={s.attestation}>
      <input type="checkbox" required checked={confirmed} disabled={saving} onChange={e => setConfirmed(e.target.checked)}/>
      已核实无自助投稿入口，编辑回信仅对这篇文章中的一条正文链接报价，不含广告位、投流、加急或置顶。
    </label>
    <div className={s.fields}>
      {(Object.keys(fields) as (keyof typeof fields)[]).map(field => {
        const error = (submitted || values[field]) && errors[field];
        return <label key={field}>{fields[field]}
          <input className="ui-input" aria-label={fields[field]} name={field} required value={values[field]} disabled={saving}
            inputMode={field === "visits" ? "numeric" : "decimal"} aria-invalid={!!error}
            onChange={e => setValues({ ...values, [field]: e.target.value })}/>
          {error && <small className={s.error}>{error}</small>}
        </label>;
      })}
    </div>
    {valid && confirmed && !!email.trim() && !!quote.evidence && <Calculation quote={quote} data={data}/>}
    <label>报价与流量依据
      <textarea className="ui-input" aria-label="报价与流量依据" rows={3} required maxLength={2000}
        disabled={saving} value={values.evidence} onChange={e => setValues({ ...values, evidence: e.target.value })}
        aria-invalid={submitted && !quote.evidence} placeholder="记录编辑回信日期与凭证、正文段落、保留期限、链接属性、访问和转化依据"/>
      {submitted && !quote.evidence && <small className={s.error}>请补充报价与流量依据。</small>}
    </label>
    <div className={s.row}><span>送审暂不占用预算，核准后计入已承诺。</span>
      <Button type="submit" className="ui-button-primary" pending={saving}>提交报价审核</Button>
    </div>
  </form>;
}

function QuoteHistory({ item, data, save, saving, cost }: Props & { cost: Quote }) {
  const [next, setNext] = useState<Action>();
  const [note, setNote] = useState("");
  const [invalid, setInvalid] = useState(false);
  const { state, month, visits, rateBps, cacCents } = cost;
  const total = cost.amountCents + cost.extraCents;
  const pending = state === "pending";
  const article = isArticleQuote(item, cost);
  const editable = (pending || state === "reserved") && item.category !== "gpu" && item.stage !== "closed";
  const reason = !article || !canQuoteArticle(item) ? "历史记录仅供核对，不参与正文报价审批。" :
    !sourcePriority(item,data.scope) ? "英西语主词、排名或原页未通过复核，暂停新承诺。" : !data.book.budget ? "尚未配置月度预算。" :
    total > budgetFor(data.book, month).left ? "月度余额不足，请议价或延后。" :
    !visits || !rateBps || !cacCents ? "获客依据不足，请取消后补齐重报。" :
    item.publication && !["sponsored","both"].includes(item.publication.rel) ? "上线链接缺少 sponsored 标注。" : "";
  const start = (action?: Action) => { setNext(action); setNote(""); setInvalid(false); };
  return <article className={s.record}>
    <div className={s.row}><strong>{month} · {money(total)}</strong>
      <b className={pending ? s.warning : state === "paid" ? s.ok : undefined}>{costStages[state]}</b>
    </div>
    <p>{article ? "单条正文链接 · " + cost.editorial?.email : "历史费用 · 未核实正文回价"}</p>
    <p>含税报价 {money(cost.amountCents)} · 额外费用 {money(cost.extraCents)}</p>
    <p>预计有效访客 {visits.toLocaleString("zh-CN")} 人 · 付费率 {rateBps / 100}% · 目标获客成本 {money(cacCents)}</p>
    <p className={s.note}>报价依据 · {cost.evidence}</p>
    {cost.decision && <p className={s.note}>审核意见 · {cost.decision}</p>}
    {cost.receipt && <p className={s.note}>付款凭证 · {cost.receipt}</p>}
    {pending && article && canQuoteArticle(item) && <Calculation quote={cost} data={data}/>}
    {editable && pending && reason && <p className={s.warning}>{reason}</p>}
    {editable && (!next ? <div className={s.actions}>
      <Button className="ui-button" disabled={saving} onClick={() => start("cancelled")}>取消报价</Button>
      {(!pending || article) && <Button className="ui-button-primary" disabled={saving || (pending && !!reason)}
        onClick={() => start(pending ? "reserved" : "paid")}>{pending ? "核准报价" : "登记已付"}</Button>}
    </div> : <div className={s.confirm}>
      <strong>{decisions[next][0]} · {month} · {money(total)}</strong>
      <p>{next === "reserved" ? "确认后占用当月预算，不会下单或付款。" : next === "paid" ?
        "仅登记已实际支付的费用，已承诺金额转为已付，不重复扣减预算。" :
        pending ? "确认后结束本次审核，保留原报价。" : "请核实承诺已解除，确认后释放当月预算。"}</p>
      <label>{decisions[next][1]}
        <textarea className="ui-input" rows={2} aria-label={decisions[next][1]} maxLength={2000} disabled={saving} value={note}
          aria-invalid={invalid} onChange={e => { setNote(e.target.value); setInvalid(false); }}/>
        {invalid && <small className={s.error} role="alert">请填写{decisions[next][1]}。</small>}
      </label>
      <div className={s.actions}>
        <Button className="ui-button" disabled={saving} onClick={() => start()}>返回</Button>
        <Button className="ui-button-primary" pending={saving} disabled={next === "reserved" && !!reason} onClick={() => {
          if (!note.trim()) return setInvalid(true);
          void save({ action: "decide", id: item.id, quoteId: cost.id, next, note: note.trim() });
        }}>{decisions[next][2]}</Button>
      </div>
    </div>)}
  </article>;
}

export function BacklinkCosts(props: Props) {
  const { data: { book }, item, saving } = props;
  const priority=sourcePriority(item,props.data.scope);
  const issue=competitorIssue(item,classifyBacklink(item,props.data.scope).target);
  const [month, setMonth] = useState(props.month);
  const validMonth = /^20\d\d-(0[1-9]|1[0-2])$/.test(month);
  const { left, paid, reserved, pending } = budgetFor(book, month);
  const existing = item.expenses.some(cost => cost.month === month && cost.state !== "cancelled");
  const costs = [...item.expenses].sort((a, b) => Number(b.month === month) - Number(a.month === month) || b.month.localeCompare(a.month));
  if (item.category === "gpu") return <p className={s.hint}>GPU 仅准备建联材料，暂不接受付费合作。</p>;
  return <div className={s.root}>
    <section className={s.budget}>
      {issue && <p className={s.warning}>{issue}</p>}
      {!issue && canQuoteArticle(item) && <p><strong>{priority==="P0"?"P0 · Token 核心或本站前十，优先评估":priority==="P1"?"P1 · 其他核心，次优先":"暂缓核准 · 先核准英西语主词及原页状态"}</strong></p>}
      {item.channel === "editorial" ? <p>只收无自助入口的具体文章。先登记编辑邮件回复，再按引荐、注册与首次付费评估单条正文报价。付费链接须标注 sponsored。</p> :
        <p>此渠道不接受报价。投流、广告位、加急审核和付费置顶均不纳入外链合作。</p>}
      {!!item.priceCents && <p>历史公开标价 {money(item.priceCents)}，不计入正文报价。</p>}
      <div className={s.row}>
        <label>费用归属月
          <input type="month" className="ui-input" value={month} min="2000-01" max="2099-12" disabled={saving}
            onChange={e => setMonth(e.target.value)} aria-invalid={!validMonth}/>
        </label>
        {validMonth && book.budget && <div>可用预算 <strong>{money(left)}</strong> / {money(book.budget.ceilingCents)}</div>}
      </div>
      {!validMonth ? <p className={s.error}>请选择有效月份。</p> : !book.budget ?
        <p>请先导入月度预算。免费渠道可继续在建联页登记。</p> : <>
          <p>参考额 {money(book.budget.referenceCents)} · 已付 {money(paid)} · 已承诺 {money(reserved)} · 待审 {money(pending)}</p>
          <p>本期账期为 {billingMonthInLA(month)}（洛杉矶时间，不含结束时刻）。汇总全部来源，仅作内部记录，不触发付款。</p>
        </>}
    </section>
    {item.stage === "closed" ? <p>该来源已关闭，仅保留历史记录。</p> :
      !issue && canQuoteArticle(item) && book.budget && validMonth && !existing && <OfferForm key={month} {...props} month={month}/>}
    {costs.length > 0 && <section className={s.history}><strong>报价记录 · {costs.length}</strong>
      {costs.map(cost => <QuoteHistory key={cost.id + cost.state} {...props} cost={cost}/>)}
    </section>}
  </div>;
}
