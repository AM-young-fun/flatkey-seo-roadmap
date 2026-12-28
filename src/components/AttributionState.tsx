export const auditLabels = {
  observed: "已观测", assessed: "已评估", estimated: "估算", partial: "证据不全", unknown: "待核",
} as const;

export type AuditState = keyof typeof auditLabels;

export function AttributionState({ state }: { state: AuditState }) {
  return <span data-audit-state={state}>{auditLabels[state]}</span>;
}
