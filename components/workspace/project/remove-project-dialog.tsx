import { useRef, useState } from 'react'
import type { Directory, Project } from '../../../lib/mygo'
import { readableError } from '../../../lib/utils'
import { useWorkspace } from '../../../lib/workspace-store'
import { Button } from '../../ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../ui/dialog'
import { ErrorLine } from '../../ui/form-parts'
import { Spinner } from '../../ui/spinner'

export type RemoveTarget = { project: Project, directory?: Directory }

export function RemoveProjectDialog({ target, onClose, restoreFocus }: {
  target: RemoveTarget
  onClose: () => void
  restoreFocus: () => void
}) {
  const { project, directory } = target
  const data = useWorkspace(state => state.data)
  const removeProject = useWorkspace(state => state.removeProject)
  const removeDirectory = useWorkspace(state => state.removeDirectory)
  const reload = useWorkspace(state => state.reload)
  const saving = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const noun = directory ? '目录' : '项目'
  const users = (data?.requirements ?? []).filter(item => item.projects.some(link =>
    directory ? link.directoryId === directory.id : link.projectId === project.id))
  const versionName = (id: number) => data?.versions.find(item => item.id === id)?.name ?? ''

  async function remove(): Promise<void> {
    if (saving.current || users.length) return
    saving.current = true
    setBusy(true)
    setError('')
    try {
      await (directory ? removeDirectory(directory.id) : removeProject(project.id))
      onClose()
    } catch (problem) {
      await reload().catch(() => {})
      setError(readableError(problem))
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
          <DialogTitle className="wrap-anywhere">
            {users.length ? `${noun}仍在使用，不能移除` : directory ? '移除目录？' : `移除项目「${project.name}」？`}
          </DialogTitle>
          <DialogDescription className="space-y-1">
            {directory && <span className="block font-mono wrap-anywhere">{directory.path}</span>}
            <span className="block">
              {users.length
                ? `以下 ${users.length} 条需求关联了这个${noun}，先在需求里取消关联后再移除。`
                : directory ? '只移除这条目录记录，磁盘上的文件不受影响。'
                  : `只移除这个项目和它的 ${project.directories.length} 个目录记录，磁盘上的文件不受影响。`}
            </span>
          </DialogDescription>
        </DialogHeader>
        {users.length > 0 && (
          <ul aria-label={`在用的需求`} className="max-h-40 divide-y divide-border/70 overflow-y-auto rounded-xl border border-border/70 text-sm">
            {users.map(item => (
              <li key={item.id} className="flex items-baseline justify-between gap-2 px-3 py-1.5">
                <span className="min-w-0 wrap-anywhere">{item.title}</span>
                <span className="shrink-0 font-mono text-xs text-muted">{versionName(item.versionId)}</span>
              </li>
            ))}
          </ul>
        )}
        <ErrorLine message={error} />
        <DialogFooter className="flex-row justify-end">
          {users.length ? <Button type="button" variant="outline" onClick={onClose}>知道了</Button> : (
            <>
              <Button type="button" variant="outline" disabled={busy} onClick={onClose}>取消</Button>
              <Button type="button" variant="destructive" disabled={busy} onClick={() => void remove()}>
                {busy && <Spinner aria-hidden="true" />}
                {busy ? '正在移除…' : `移除${noun}`}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
