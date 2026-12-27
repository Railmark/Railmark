import { t } from '@/lib/i18n'
import type { Workspace } from '@/lib/mygo'
import { plannedSlot, type Batch } from './planning'

type Option = { value: string }
type Reversal = { undo?: Batch, warning?: string }

export function reverseBatch(before: Workspace, command: Batch, options: Option[]): Reversal {
  const unavailable = { warning: t('原值不可用，无法一键撤销。') }
  const field = (['versionId', 'businessLineId', 'assigneeActorId', 'squadId'] as const).find(k => command[k] !== undefined)
  if (!field || !before.planning) return unavailable
  const ids = new Set(command.ids)
  const slots = command.scheduleById
  const changedRoots = new Set<number>()
  const original: Batch['scheduleById'] = {}
  if (slots) {
    for (const req of before.requirements) {
      if (!slots[req.id]) continue
      original[req.id] = plannedSlot(req)
      changedRoots.add(req.parentId || req.id)
    }
  }
  const items = before.requirements.filter(r => ids.has(r.id) && (
    (r[field] ?? 0) !== command[field] || changedRoots.has(r.id) || (field === 'assigneeActorId' && r.assignee && !r.assigneeActorId)
  ))
  const prior = items[0]?.[field] ?? 0
  if (!items.length || !options.some(option => option.value === String(prior))) return unavailable
  if (items.some(r => (r[field] ?? 0) !== prior)) return { warning: t('原值不同，无法一键撤销。') }
  if (field === 'assigneeActorId' && items.some(r => r.assignee && !r.assigneeActorId)) return unavailable
  if (field === 'businessLineId' && items.some(r => r.direction && !r.businessLineId)) return unavailable
  const undo: Batch = { kind: 'batch', ids: items.map(r => r.id), [field]: prior }
  if (field === 'versionId') {
    undo.dates = 'keep'
    if (slots) undo.scheduleById = original
  }
  return { undo }
}

// Desktop writes can increment the planning revision several times per tree.
// Before accepting its returned revision, check that the affected rows still
// match the submitted changes, including all the children we previewed.
export function savedRevision(before: Workspace, after: Workspace | null, command: Batch) {
  if (!before.planning || !after?.planning || after.planning.revision <= before.planning.revision) return
  const ids = new Set(command.ids)
  const movesTree = command.versionId !== undefined || command.businessLineId !== undefined
  const affected = (data: Workspace) => data.requirements.filter(r => ids.has(r.id) || (movesTree && ids.has(r.parentId)))
  const originals = new Map(affected(before).map(r => [r.id, r]))
  const rows = affected(after)
  if (rows.length !== originals.size) return
  for (const req of rows) {
    const old = originals.get(req.id)
    if (!old || req.parentId !== old.parentId) return
    if (command.versionId !== undefined) {
      const expected = command.scheduleById?.[req.id] ?? plannedSlot(old)
      if (req.versionId !== command.versionId || (req.plannedDate || '') !== expected.plannedDate ||
        (req.plannedStartTime || '') !== expected.plannedStartTime || (req.plannedEndTime || '') !== expected.plannedEndTime) return
    }
    if (command.businessLineId !== undefined && (req.businessLineId ?? 0) !== command.businessLineId) return
    if (command.assigneeActorId !== undefined && (req.assigneeActorId ?? 0) !== command.assigneeActorId) return
    if (command.squadId !== undefined && (req.squadId ?? 0) !== command.squadId) return
  }
  return after.planning.revision
}
