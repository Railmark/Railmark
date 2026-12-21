import { t } from '../i18n'
import type { Requirement, Workspace } from '../mygo'
import { encodeHandoffSource } from './handoff'
import { eligibleRecipients } from './handoff-ownership'
import type { Handoff } from './types'

const labels = {
  get product() { return t('待产品确认') },
  get returned() { return t('待研发补充') },
  get confirmed() { return t('已确认，待研发继续') },
  get transfer() { return t('待转交') },
  get stale() { return t('待研发重新提交') },
} as const

export function handoffTask(item: Requirement, round: Handoff | undefined, snapshot: string, released: boolean, eligible = eligibleRecipients()) {
  if (!round || item.state === 'canceled' || round.status === 'continued' || round.status === 'canceled') return
  const stale = round.snapshot !== snapshot
  const invalid = !eligible.has(round.productActorId) || !eligible.has(round.engineerId)
  const state = round.status === 'transfer' || invalid ? 'transfer' : stale ? 'stale' : round.status
  const ownerId = state === 'transfer' ? 0 : state === 'product' ? round.productActorId : round.engineerId
  return { item, round, state, stale, frozen: released, ownerId, label: labels[state] }
}

// Derive the queue from persisted events. Reopening a version never appends another task.
export function handoffTasks(data: Workspace, eligible = eligibleRecipients()) {
  const latest = new Map(data.planning?.handoffs.map((event) => [event.requirementId, event]))
  const released = new Set(data.versions.filter((v) => v.state === 'released').map((v) => v.id))
  const children = Map.groupBy(
    data.requirements.filter((r) => r.parentId),
    (r) => r.parentId,
  )
  return data.requirements.flatMap((item) => {
    const round = latest.get(item.id)
    if (!round) return []
    const snapshot = encodeHandoffSource({ ...item, children: children.get(item.id) ?? [] })
    const task = handoffTask(item, round, snapshot, released.has(item.versionId), eligible)
    return task ? [task] : []
  })
}
