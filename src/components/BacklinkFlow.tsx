"use client";

import {useState} from "react";
import {flowTabs, type FlowDisplay, type FlowTab, type PriceChoice} from "@/lib/backlink-flow";
import type {ReplyDisplay} from "@/lib/backlink-receipts";
import s from "./BacklinkFlow.module.css";

export function BacklinkTabs({active,counts,change}:{
  active:string;counts:Record<string,number>;change:(key:FlowTab)=>void;
}) {
  return <div role="group" aria-label="外链流程" className={s.tabs}>
    {(Object.keys(flowTabs) as FlowTab[]).map(k=><button key={k} type="button"
      aria-pressed={k===active} data-queue={k} onClick={()=>change(k)}>
      {flowTabs[k]} <span>{(counts[k]??0).toLocaleString("zh-CN")}</span>
    </button>)}
  </div>;
}
export function FlowNote({value}:{value:FlowDisplay}){
  return <div className={s.note} data-queue={value.bucket}>
    <strong>{value.bucket?flowTabs[value.bucket]:value.reason}</strong>
    <span>{value.step}{value.bucket?" · "+value.reason:""}</span>
    <small>{value.next}</small>
  </div>;
}
const decisions={approve:"通过并跟进",clarify:"要求补充报价",decline:"驳回并停止"};
export function PriceReview({flow,reply,id,save,busy}:{
  flow:FlowDisplay;reply?:ReplyDisplay;id:string;busy:boolean;save:(change:Record<string,unknown>)=>Promise<void>;
}){
  const [choice,choose]=useState<PriceChoice>();
  if(flow.bucket!=="quote"||!reply?.quote||reply.kind!=="human"||reply.quote!==flow.price)return null;
  return <section className={s.review} aria-label="审核金额">
    <h3>审核金额 · <bdi>{reply.quote}</bdi></h3>
    <p>{flow.failure?"目标或发布方联系问题未解决无法审核":flow.ambiguous?"请先确认金额和币种，或驳回本次报价。":"通过后可在原会话跟进。"} 审核不会承诺费用或付款。对方改价后需重新审核。</p>
    {!choice?<div>{(Object.keys(decisions) as PriceChoice[]).map(key=>
      <button type="button" key={key} disabled={busy||key==="approve"&&(flow.ambiguous||!!flow.failure)}
        data-action={key} onClick={()=>choose(key)}>{decisions[key]}</button>)}</div>:
      <div><button type="button" data-action={choice} disabled={busy||choice==="approve"&&(flow.ambiguous||!!flow.failure)} onClick={()=>void save({
        action:"reviewPrice",id,quote:reply.quote,receivedAt:reply.receivedAt,decision:choice,
      })}>{busy?"正在核对…":"确认"+decisions[choice]}</button>
        <button type="button" disabled={busy} onClick={()=>choose(undefined)}>取消</button></div>}
  </section>;
}
