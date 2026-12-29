"use client";

import {useLayoutEffect, useRef, type ReactNode} from "react";
import {ChevronDown, ChevronRight, Folder, FolderOpen, X} from "lucide-react";
import s from "./KeywordLibrary.module.css";

export const fmt = (n:number | null | undefined) => n == null ? "—" : n.toLocaleString("zh-CN");

export function StageTabs<T extends string>({label, choices, counts, active, change}:{
  label:string; choices:Partial<Record<T,string>>; counts:Record<T,number>; active:T; change:(stage:T)=>void;
}) {
  return <div role="group" aria-label={label} className={s.stages}>
    {(Object.keys(choices) as T[]).map(key =>
      <button key={key} aria-pressed={active===key} onClick={()=>change(key)}>
        {choices[key]}<span>{fmt(counts[key])}</span>
      </button>)}
  </div>;
}

export function FolderRow({depth, title, selected, last, total, onChoose, children}:{
  depth:number; title:string; selected:boolean; last:boolean; total:number; onChoose:()=>void; children?:ReactNode;
}) {
  const Icon=selected ? FolderOpen : Folder;
  return <div className={s.branch} data-active={selected} style={{paddingLeft:depth*12+5}}>
    <button onClick={onChoose} aria-pressed={selected} aria-expanded={last ? undefined : selected} title={title}>
      {last ? <i/> : selected ? <ChevronDown size={14}/> : <ChevronRight size={14}/>}
      {!last && <Icon size={15} strokeWidth={1.8}/>}<span dir="auto">{title}</span>
    </button>
    {children}<small>{fmt(total)}</small>
  </div>;
}

export function Modal({label,close,children,wide=false}:{label:string;close:()=>void;children:ReactNode;wide?:boolean}) {
  const ref=useRef<HTMLDialogElement>(null);
  useLayoutEffect(()=>{
    const el=ref.current;
    if(!el)return;
    const trigger=document.activeElement;
    el.showModal();
    return ()=>{
      el.close();
      if(trigger instanceof HTMLElement && trigger.isConnected)trigger.focus({preventScroll:true});
    };
  },[]);
  return <dialog ref={ref} className={s.drawer} aria-label={label} data-wide={wide}
    onCancel={e=>{e.preventDefault();close()}} onClick={e=>{if(e.target===ref.current)close()}}>
    <div><header><b>{label}</b><button className={s.icon} onClick={close} aria-label="关闭"><X size={20}/></button></header>{children}</div>
  </dialog>;
}
