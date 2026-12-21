import { t } from '../../../lib/i18n'
import { RotateCcw, X } from 'lucide-react'
import { useState } from 'react'
import type { Workspace } from '../../../lib/mygo'
import { plan } from '../../../lib/planning/actions'
import { useWorkspace } from '../../../lib/workspace-store'
import { Button } from '../../ui/button'
import { ErrorLine } from '../../ui/form-parts'
import { DeleteRequirementDialog } from '../requirement/delete-requirement-dialog'
import { useAsyncAction } from '../shared/use-async-action'
import { emptyVersionFilters, useVersionLists } from '../version/version-list-state'
import type { Batch } from './planning'
import styles from './pool.module.scss'

export interface Result {
  text: string
  gap?: number
  created?: number
  revision?: number
  undo?: Batch
}

// One batch has one destination. A mixed origin or distinct old dates cannot safely be restored in one write.
export function adjustment(before: Workspace, command: Batch, text: string, gap?: number): Result {
  const result: Result = { text, gap }
  const field = (['versionId', 'businessLineId', 'assigneeActorId', 'squadId'] as const).find(k => command[k] !== undefined)
  if (!field || !before.planning) return result
  const ids = new Set(command.ids)
  const items = before.requirements.filter(r => ids.has(r.id))
  const prior = items[0]?.[field] ?? 0
  if (!items.length || items.some(r => (r[field] ?? 0) !== prior)) return result
  if (field === 'assigneeActorId' && items.some(r => r.assignee && !r.assigneeActorId)) return result
  if (field === 'businessLineId' && before.planning.lines.some(l => l.id === prior && l.archivedAt)) return result
  const undo: Batch = { kind: 'batch', ids: command.ids, [field]: prior }
  if (field === 'versionId') {
    undo.dates = 'keep'
    if (command.dates && command.dates !== 'keep') {
      if (before.requirements.some(r => ids.has(r.parentId))) return result
      const date = items[0].plannedDate || ''
      if (items.some(r => (r.plannedDate || '') !== date)) return result
      undo.plannedDate = date
    }
  }
  return { ...result, undo, revision: before.planning.revision + 1 }
}

export function PoolResult({ data, result, outside, onClear, onClose, onUndo }: {
  data: Workspace, result: Result, outside: boolean, onClear: () => void, onClose: () => void, onUndo: (id: number) => void
}) {
  const [confirm, setConfirm] = useState(false)
  const { busy, run, error } = useAsyncAction()
  const { gap, text, created, undo, revision } = result
  const item = created ? data.requirements.find(r => r.id === created) : undefined
  const current = revision !== undefined && revision === data.planning?.revision
  return <div className={styles.notice}>
    <span role="status">{text}</span>
    {outside && <><span>{t('不在当前筛选范围内')}</span>
      <Button variant="ghost" size="xs" onClick={onClear}>{t('显示全部')}</Button></>}
    {gap && data.versions.some(v => v.id === gap && v.state === 'open') && <>
      <span>{t('有负责人缺少对应时段的安排。')}</span>
      <Button size="xs" variant="outline" onClick={() => {
        useVersionLists.getState().setFilters(gap, { ...emptyVersionFilters, viewMode: 'staffing' })
        useWorkspace.getState().openVersion(gap)
      }}>{t('补排人员')}</Button>
    </>}
    {current && undo && <Button variant="ghost" size="xs" disabled={busy} onClick={() =>
      void run(() => plan(undo, revision)).then(ok => { if (ok) onUndo(undo.ids[0]) })}>
      <RotateCcw aria-hidden />{t('撤销调整')}</Button>}
    {current && item && <Button size="xs" variant="ghost" onClick={() => setConfirm(true)}>{t('撤销创建')}</Button>}
    {confirm && item && <DeleteRequirementDialog requirement={item} restoreFocus={() => document.getElementById('request-title')?.focus()}
      onClose={() => {
        setConfirm(false)
        if (!useWorkspace.getState().data?.requirements.some(r => r.id === created)) onUndo(item.id)
      }} />}
    <ErrorLine message={error} />
    <Button size="icon-xs" variant="ghost" className="ms-auto" title={t('关闭提示')} disabled={busy} onClick={onClose}><X aria-hidden /></Button>
  </div>
}
