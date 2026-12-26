import { ScrollArea } from '@/components/ui/scroll-area'
import { t } from '@/lib/i18n'
import { useRef, useState } from 'react'
import type { Directory, Project } from '@/lib/mygo'
import { readableError } from '@/lib/utils'
import { useWorkspace } from '@/lib/workspace-store'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { ErrorLine } from '@/components/ui/form-parts'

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
  const noun = directory ? t('目录') : t('项目')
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
            {users.length ? t('{0}仍在使用，不能移除', noun) : directory ? t('移除目录？') : t('移除项目「{0}」？', project.name)}
          </DialogTitle>
          <DialogDescription className="space-y-1">
            {directory && <span className="block font-mono wrap-anywhere">{directory.path}</span>}
            <span className="block">
              {users.length
                ? t('以下 {0} 条需求关联了这个{1}，先在需求里取消关联后再移除。', users.length, noun)
                : directory ? t('只移除这条目录记录，磁盘上的文件不受影响。')
                  : t('只移除这个项目和它的 {0} 个目录记录，磁盘上的文件不受影响。', project.directories.length)}
            </span>
          </DialogDescription>
        </DialogHeader>
        {users.length > 0 && (
          <ScrollArea scrollbarSize="thin" className="overflow-hidden rounded-xl border border-border/70" viewportProps={{ size: 0, className: 'max-h-40' }}>
            <ul aria-label={t('在用的需求')} className="divide-y divide-border/70 text-sm">
              {users.map(item => (
                <li key={item.id} className="flex items-baseline justify-between gap-2 px-3 py-1.5">
                  <span className="min-w-0 wrap-anywhere">{item.title}</span>
                  <span className="shrink-0 font-mono text-xs text-muted">{versionName(item.versionId)}</span>
                </li>
              ))}
            </ul>
          </ScrollArea>
        )}
        <ErrorLine message={error} />
        <DialogFooter className="flex-row justify-end">
          {users.length ? <Button type="button" variant="outline" onClick={onClose}>{t('知道了')}</Button> : (
            <>
              <Button type="button" variant="outline" disabled={busy} onClick={onClose}>{t('取消')}</Button>
              <Button type="button" variant="destructive" disabled={busy} isPending={busy} onClick={() => void remove()}>
                {t('移除{0}', noun)}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
