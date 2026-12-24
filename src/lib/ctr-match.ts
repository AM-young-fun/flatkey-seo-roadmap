const normalize=(q:string)=>q.normalize("NFKC").trim().replace(/\s+/gu," ").toLowerCase();
export function matchingCtr(row:{country:string;keyword:string;url:string},items?:{country:string;query:string;path:string}[]){
  if(!items?.length)return -1;
  return items.findIndex(t=>t.country===row.country.toUpperCase()&&row.url==="https://flatkey.ai"+t.path&&normalize(t.query)===normalize(row.keyword));
}
