import { t } from '@/lib/i18n'
import { RotateCcw, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { Workspace } from '@/lib/mygo'
import { plan } from '@/lib/planning/actions'
import { useCommentOnly } from '@/lib/discussion/permission'
import { useWorkspace } from '@/lib/workspace-store'
import { Button } from '@/components/ui/button'
import { ErrorLine } from '@/components/ui/form-parts'
import { DeleteRequirementDialog } from '../requirement/delete-requirement-dialog'
import { useAsyncAction } from '../shared/use-async-action'
import { emptyVersionFilters, useVersionLists } from '../version/version-list-state'
import type { Batch } from './planning'
import { reverseBatch, savedRevision } from './pool-batch-undo'
import styles from './pool.module.scss'

export interface Result {
  text: string
  transient?: boolean
  focusId?: number
  gap?: number
  created?: number
  revision?: number
  undo?: Batch
}

export function adjustment(before: Workspace, command: Batch, options: { value: string }[], text: string, gap?: number): Result {
  const { undo } = reverseBatch(before, command, options)
  const revision = undo ? savedRevision(before, useWorkspace.getState().data, command) : undefined
  return { text, gap, undo, revision }
}

export function PoolResult({ data, result, outside, onClear, onClose, onUndo }: {
  data: Workspace, result: Result, outside: boolean, onClear: () => void, onClose: () => void, onUndo: (id: number) => void
}) {
  const [confirm, setConfirm] = useState(false)
  const readOnly = useCommentOnly()
  const { busy, run, error } = useAsyncAction()
  const { gap, text, created, undo, revision } = result
  useEffect(() => {
    if (!result.transient) return
    const timer = window.setTimeout(onClose, 4000)
    return () => window.clearTimeout(timer)
  }, [result, onClose])
  const item = created ? data.requirements.find(r => r.id === created) : undefined
  const current = revision !== undefined && revision === data.planning?.revision
  return <div className={styles.notice}>
    <span role="status">{text}</span>
    {outside && <><span>{t('不在当前筛选范围内')}</span>
      <Button variant="ghost" size="xs" onClick={onClear}>{t('显示全部')}</Button></>}
    {!!gap && data.versions.some(v => v.id === gap && v.state === 'open') && <>
      <span>{t('有负责人缺少对应时段的安排。')}</span>
      <Button size="xs" variant="outline" onClick={() => {
        useVersionLists.getState().setFilters(gap, { ...emptyVersionFilters, viewMode: 'staffing' })
        useWorkspace.getState().openVersion(gap)
      }}>{t('补充排期')}</Button>
    </>}
    {undo && !current && <span>{t('规划已更新，无法撤销本次调整。')}</span>}
    {current && undo && !readOnly && <Button variant="ghost" size="xs" disabled={busy} onClick={() =>
      void run(() => plan(undo, revision)).then(ok => { if (ok) onUndo(undo.ids[0]) })}>
      <RotateCcw aria-hidden />{t('撤销调整')}</Button>}
    {current && item && !readOnly && <Button size="xs" variant="ghost" onClick={() => setConfirm(true)}>{t('撤销创建')}</Button>}
    {confirm && item && <DeleteRequirementDialog requirement={item} restoreFocus={() => document.getElementById('request-title')?.focus()}
      onClose={() => {
        setConfirm(false)
        if (!useWorkspace.getState().data?.requirements.some(r => r.id === created)) onUndo(item.id)
      }} />}
    <ErrorLine message={error} />
    <Button size="icon-xs" variant="ghost" className="ms-auto" title={t('关闭提示')} disabled={busy} onClick={onClose}><X aria-hidden /></Button>
  </div>
}
