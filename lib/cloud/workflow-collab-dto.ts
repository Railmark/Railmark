import type { CloudEntryDTO } from './workflow-record-types'

export function validateRunId(id: string) {
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)) throw Error('无效的运行实例标识')
  return id
}

export function inputHash(value: string) {
  return /^[a-f0-9]{64}$/.test(value) ? value : undefined
}

export function toCloudApproval(ref: NonNullable<CloudEntryDTO['collabApproval']>, entry: CloudEntryDTO) {
  if (entry.kind !== 'pass' || !entry.step.approverId || entry.approvedBy) throw Error('无效的协作审批记录')
  return { summaryId: validateRunId(ref.summaryId), decisionId: validateRunId(ref.decisionId) }
}
