import { ContentSkeleton } from '../../ui/content-skeleton'
import { t } from '../../../lib/i18n'
import { useEffect, useRef, useState } from 'react'
import type { Requirement } from '../../../lib/mygo'
import { readableError } from '../../../lib/utils'
import { WorkspaceAdapter } from '../../../lib/workspace-adapter'
import { useWorkspace } from '../../../lib/workspace-store'
import { Button } from '../../ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../ui/dialog'
import { ErrorLine } from '../../ui/form-parts'
import { Spinner } from '../../ui/spinner'

function footprint(logs: number, deliveries: number): string {
  const parts = [logs > 0 && t('{0} 条日志', logs), deliveries > 0 && t('{0} 个项目交付记录', deliveries)].filter(Boolean)
  return parts.length ? t('将一并删除该需求的{0}。', parts.join(t('和 '))) : t('该需求没有日志和交付记录。')
}

export function DeleteRequirementDialog({ requirement, onClose, restoreFocus }: {
  requirement: Requirement
  onClose: () => void
  restoreFocus: () => void
}) {
  const deleteRequirement = useWorkspace(state => state.deleteRequirement)
  const reload = useWorkspace(state => state.reload)
  const saving = useRef(false)
  const [logs, setLogs] = useState<number>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [countError, setCountError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const deliveries = requirement.projects.length

  useEffect(() => {
    let active = true
    setCountError('')
    WorkspaceAdapter.loadLogs(requirement.id).then(items => {
      if (!active) return
      setLogs(items.length)
      setCountError('')
    }).catch(problem => {
      if (active) setCountError(readableError(problem))
    })
    return () => { active = false }
  }, [requirement.id, attempt])

  const counting = logs === undefined && !countError
  const countFailed = logs === undefined && !!countError

  async function remove(): Promise<void> {
    if (saving.current || logs === undefined) return
    saving.current = true
    setBusy(true)
    setError('')
    try {
      await deleteRequirement(requirement, logs)
      onClose()
    } catch (problem) {
      await reload().catch(() => {})
      setError(readableError(problem))
      const recounted = await WorkspaceAdapter.loadLogs(requirement.id).then(items => items.length, recountProblem => {
        setCountError(readableError(recountProblem))
        return undefined
      })
      setLogs(recounted)
      if (recounted !== undefined) setCountError('')
    } finally {
      saving.current = false
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={open => { if (!open && !saving.current) onClose() }}>
      <DialogContent role="alertdialog" showCloseButton={false} onInteractOutside={event => event.preventDefault()}
        onCloseAutoFocus={event => { event.preventDefault(); restoreFocus() }}
        className="sm:max-w-sm">
        <DialogHeader className="min-w-0 text-left">
          <DialogTitle className="wrap-anywhere">{t('删除需求「{0}」？', requirement.title)}</DialogTitle>
          <DialogDescription className="space-y-1">
            <span className="block">{counting ? <ContentSkeleton rows={1} label={t('正在统计日志和交付记录…')} />
              : countFailed ? t('没能统计日志和交付记录，删除前需要先确认数量。')
                : footprint(logs ?? 0, deliveries)}</span>
            <span className="block">{t('本地项目和 Git 分支会保留。删除后无法撤销。')}</span>
          </DialogDescription>
        </DialogHeader>
        <ErrorLine message={[error, countFailed && t('日志统计失败：{0}', countError)].filter(Boolean).join(" ")} />
        {countFailed && (
          <div>
            <Button type="button" size="xs" variant="outline" disabled={busy} onClick={() => setAttempt(value => value + 1)}>{t('重试')}</Button>
          </div>
        )}
        <DialogFooter className="flex-row justify-end">
          <Button type="button" variant="outline" disabled={busy} onClick={onClose}>{t('取消')}</Button>
          <Button type="button" variant="destructive" disabled={busy || logs === undefined} onClick={() => void remove()}>
            {busy && <Spinner aria-hidden="true" />}
            {busy ? t('正在删除…') : t('删除需求')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
