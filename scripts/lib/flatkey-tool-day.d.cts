type Task = {
  id:string; kind:string; siteDomain:string; dueAt:string; language?:string|null;
  pageUrl?:string|null; draftStartedAt?:string; pageType?:string; channel?:string;
};
export const FROM:string;
export function isToolPage(task:Task):boolean;
export function toolUnit(task:Task):{taskId:string;language:string;locale:string;pageUrl:string;originalDueAt:string}|null;
export function toolDayAllowed(task:Task,records:Task[],now:Date):boolean;
export function remainingLocales(source:Task,version:string,verified:unknown[],requests:unknown[]):{
  taskId:string;sourceVersion:string;next:string|null;pending:string[];releaseAllowed:false
};
