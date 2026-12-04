import { useEffect, useRef, useState } from 'react'
import { Desk } from '../../lib/mygo'
import type { Requirement } from '../../lib/mygo'
import { readableError } from '../../lib/utils'
import { useWorkspace } from '../../lib/workspace-store'
import { Button } from '../ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog'
import { ErrorLine } from '../ui/form-parts'
import { Spinner } from '../ui/spinner'

function footprint(logs: number, deliveries: number): string {
  const parts = [logs > 0 && `${logs} 条日志`, deliveries > 0 && `${deliveries} 个项目交付记录`].filter(Boolean)
  return parts.length ? `将一并删除该需求的${parts.join('和 ')}。` : '该需求没有日志和交付记录。'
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
  const deliveries = requirement.projects.length

  useEffect(() => {
    let active = true
    Desk.logs(requirement.id).then(items => { if (active) setLogs(items.length) })
      .catch(problem => { if (active) setError(readableError(problem)) })
    return () => { active = false }
  }, [requirement.id])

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
      setLogs(await Desk.logs(requirement.id).then(items => items.length, () => undefined))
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
          <DialogTitle className="wrap-anywhere">删除需求「{requirement.title}」？</DialogTitle>
          <DialogDescription className="space-y-1">
            <span className="block">{logs === undefined ? '正在统计日志和交付记录…' : footprint(logs, deliveries)}</span>
            <span className="block">本地项目和 Git 分支会保留。删除后无法撤销。</span>
          </DialogDescription>
        </DialogHeader>
        <ErrorLine message={error} />
        <DialogFooter className="flex-row justify-end">
          <Button type="button" variant="outline" disabled={busy} onClick={onClose}>取消</Button>
          <Button type="button" variant="destructive" disabled={busy || logs === undefined} onClick={() => void remove()}>
            {busy && <Spinner aria-hidden="true" />}
            {busy ? '正在删除…' : '删除需求'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
