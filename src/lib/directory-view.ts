import type {DirectoryData, DirectoryRow} from "./work-directory";
import {countryLabel} from "./keyword-topics";

export type Status = "all"|"pending"|"made"|"archived";
export const stageOf=(r:DirectoryRow)=>r.done?"made":r.archived?"archived":"pending";
export const market=(code:string)=>code==="GLOBAL"?"全球":countryLabel(code);
type Level = {key:string; title:string; total:number};
export type FolderPath = {key:string; title:string}[];
const named = (s:string) => s || "未绑定原词";

export function directoryView(data:DirectoryData, params:URLSearchParams) {
  const work=data.view==="work";
  const query=(params.get("search")||"").trim().toLowerCase();
  const status=params.get("stage");
  const active: Status=status==="pending"||status==="made"||status==="archived"?status:"all";
  const depth=work?5:3, path:FolderPath=[];
  for(let i=0;i<depth;i++){
    const key=params.get("dir"+i);
    if(!key)break;
    path.push({key,title: i===1?market(key):key});
  }
  const levels=new Map<number,Map<string, Level>>();
  const counts={all:0,pending:0,made:0,archived:0};
  const rows:DirectoryRow[]=[];
  let total=0;
  for(const row of data.rows) {
    const stage=stageOf(row);
    const included=active==="all"||active===stage;
    const match=!query||[row.name,row.action,row.id,row.url,row.publishedUrl,row.source,row.status,
      ...(work?[row.topic,row.intent]:[])].some(v=>v?.toLowerCase().includes(query));
    const seen=new Set<string>();
    let selected=false, counted=false;
    const associations=row.associations?.length?row.associations:[row];
    let matched:Pick<DirectoryRow,"business"|"country"|"keyword">|undefined;
    for(const a of associations) {
      if (!match && ![a.country,market(a.country),a.business,a.keyword].some(v=>v.toLowerCase().includes(query))) continue;
      if(included&&!counted){total++;counted=true;}
      const keys=work?[row.action,a.country,a.business,row.topic,row.intent]:[a.business,a.country,named(a.keyword)];
      let fits=true;
      for(let i=0;i<keys.length;i++) {
        const key=keys[i], id=i+"\n"+key;
        if(included && !seen.has(id)) {
          seen.add(id);
          const group=levels.get(i)??new Map<string,Level>();
          if(!levels.has(i))levels.set(i,group);
          const item=group.get(key)??{key,title:i===1?market(key):key,total:0};
          item.total++;
          group.set(key,item);
        }
        if(i>=path.length)break;
        if(key!==path[i].key){fits=false;break;}
      }
      if(fits){
        selected=true;
        matched??={business:a.business,country:a.country,keyword:a.keyword};
      }
    }
    if(!selected)continue;
    counts.all++; counts[stage]++;
    if(included)rows.push(!work&&matched?{...row,...matched}:row);
  }
  const tree=Array.from({length:depth},(_,i)=>{
    const group=levels.get(i)??new Map<string,Level>();
    if(path[i]&&!group.has(path[i].key))group.set(path[i].key,{...path[i],total:0});
    return [...group.values()].sort((a,b)=>b.total-a.total||a.title.localeCompare(b.title,"zh-CN"));
  });
  rows.sort((a,b)=>b.date.localeCompare(a.date)||a.name.localeCompare(b.name,"zh-CN"));
  return {path,active,counts,tree,rows,total};
}
