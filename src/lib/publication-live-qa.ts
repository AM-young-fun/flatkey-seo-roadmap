import { z } from "zod";
import { workflowPublicationSchema, type WorkflowPublication } from "./seo-workflow";
import { WorkflowError } from "./seo-workflow-state";
const proof=z.object({label:z.string().min(1),artifact:z.string().min(1),observedAt:z.iso.datetime({offset:true}),url:z.url().optional()}).strict();
export const publicationLiveQaCommand=z.object({requestId:z.string().min(1).max(200),publicationId:z.string().min(1).max(200),expectedVersion:z.number().int().positive(),claim:z.object({runId:z.string().min(1),owner:z.string().min(1),fencingToken:z.number().int().positive()}).strict(),liveCheck:z.object({checkedAt:z.iso.datetime({offset:true}),httpStatus:z.literal(200),canonicalUrl:z.url(),language:z.string().min(2),contentVersion:z.string().min(1),contentMatched:z.literal(true),linksChecked:z.literal(true),sourceReceipt:z.string().min(1).max(3000),evidence:z.array(proof).min(1)}).strict(),cms:z.object({sourceId:z.string().min(1),contentVersion:z.string().regex(/^sha256:[a-f0-9]{64}$/),checkedAt:z.iso.datetime({offset:true}),evidence:z.array(proof).min(1)}).strict()}).strict();
export function publicationWithFreshQa(publication:WorkflowPublication,raw:unknown,now=new Date()){
 const c=publicationLiveQaCommand.parse(raw),p=publication;
 if(p.status!=="verified"||!p.liveCheck||p.id!==c.publicationId||!p.automaticWrite||p.automaticWrite.sourceId!==c.cms.sourceId||p.contentVersion!==c.cms.contentVersion||p.contentVersion!==c.liveCheck.contentVersion||p.language!==c.liveCheck.language||p.pageUrl!==c.liveCheck.canonicalUrl)throw new WorkflowError("publication_qa_identity","原发布、当前CMS、语言、规范页或正文版本不一致，不能刷新旧版QA",409);
 const checkedAt=Date.parse(c.liveCheck.checkedAt),cmsAt=Date.parse(c.cms.checkedAt);
 if(checkedAt<=Date.parse(p.liveCheck.checkedAt)||checkedAt>now.getTime()||cmsAt>now.getTime()||Math.abs(checkedAt-cmsAt)>3600000)throw new WorkflowError("publication_qa_time","QA必须为较新且同轮真实CMS与页面观测，不能重标旧检查",409);
 const evidence=[...p.evidence,...c.cms.evidence,...c.liveCheck.evidence];
 const candidate={...p,liveCheck:c.liveCheck,evidence};
 const fields=Object.fromEntries(Object.keys(workflowPublicationSchema.shape).filter(key=>key in candidate).map(key=>[key,candidate[key as keyof typeof candidate]]));
 workflowPublicationSchema.parse(fields);
 return candidate;
}
