export function checkDestination(url:string,market:string):Promise<{
  ok:boolean;reason:string;status?:number;checkedAt?:string;
}>;
export function retiredBinding(market:string,keyword:string,url:string):boolean;
