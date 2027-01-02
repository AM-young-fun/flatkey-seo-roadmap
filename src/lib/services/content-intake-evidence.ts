import type { Prisma } from "@prisma/client";
import { WorkflowError } from "../seo-workflow-state";
import { workflowTaskSchema, type WorkflowTask } from "../seo-workflow";
import { intakeId, pendingSecondaryCandidates, type ContentIntake } from "../content-work-intake";
import { contentIntakeKind } from "./content-work-intake";
import { planIntakeEvidence, type IntakeEvidenceCommand } from "../content-intake-evidence";

export async function amendContentIntakeEvidence(tx:Prisma.TransactionClient,input:IntakeEvidenceCommand,
  actor:"collector"|"human",now:Date) {
  const key=contentIntakeKind+":"+intakeId(input.site,input.originalId);
  const [stored,original]=await Promise.all([
    tx.seoWorkflowRecord.findUnique({where:{key}}),
    tx.seoWorkflowRecord.findUnique({where:{key:"task:"+input.originalId}})
  ]);
  const fail=()=>{throw new WorkflowError("version_conflict","请刷新后重试。",409);};
  if(!stored || stored.kind!==contentIntakeKind || stored.siteDomain!==input.site || stored.recordId!==intakeId(input.site,input.originalId) ||
    !original || original.kind!=="task" || original.recordId!==input.originalId || original.siteDomain!==input.site) return fail();
  const row=stored.payload as unknown as ContentIntake;
  const {version,recordedAt,updatedAt,...body}=original.payload as unknown as WorkflowTask;
  if(version!==original.version || !Number.isFinite(Date.parse(recordedAt)) || !Number.isFinite(Date.parse(updatedAt)) ||
    row.id!==stored.recordId || row.status!==stored.status)return fail();
  const task={...workflowTaskSchema.parse(body),version,recordedAt,updatedAt} as WorkflowTask;
  const planned=planIntakeEvidence(row,stored.version,task,input,actor,now);
  const response={status:input.action==="preview"?"preview":"verified",digest:planned.digest,amendmentId:planned.id,
    reused:planned.reused,site:input.site,originalId:input.originalId,taskVersion:version,
    intakeVersion:stored.version,language:planned.row.language,secondary:planned.row.secondary,
    pendingSecondary:pendingSecondaryCandidates(planned.row).map(item=>item.query),
    missing:planned.row.missing,write:false,claimAllowed:false,releaseAllowed:false};
  if(input.action==="preview" || planned.reused)return response;
  if(input.expectedDigest!==planned.digest)return fail();
  const next=stored.version+1;
  const changed=await tx.seoWorkflowRecord.updateMany({where:{key,kind:contentIntakeKind,siteDomain:input.site,version:stored.version},
    data:{version:next,payload:planned.row as unknown as Prisma.InputJsonValue}});
  if(changed.count!==1)return fail();
  await tx.seoWorkflowEvent.create({data:{requestId:planned.id,requestHash:planned.id.slice("intake-evidence-".length),
    recordKey:key,kind:contentIntakeKind,version:next,payload:{amendment:planned.row.evidenceAmendments!.at(-1),
      previousIntakeVersion:stored.version,taskVersion:version,digest:planned.digest} as unknown as Prisma.InputJsonValue}});
  return {...response,intakeVersion:next,write:true};
}
