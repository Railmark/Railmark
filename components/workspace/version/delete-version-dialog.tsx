import { t } from '../../../lib/i18n'
import { useRef, useState } from 'react'
import type { Version } from '../../../lib/mygo'
import { readableError } from '../../../lib/utils'
import { useWorkspace } from '../../../lib/workspace-store'
import { Button } from '../../ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../ui/dialog'
import { ErrorLine } from '../../ui/form-parts'
import { Spinner } from '../../ui/spinner'
import { useVersionLists } from './version-list-state'

export function DeleteVersionDialog({ version, onClose, restoreFocus }: {
  version: Version
  onClose: () => void
  restoreFocus: () => void
}) {
  const count = useWorkspace(state => state.data?.requirements.filter(item => item.versionId === version.id).length ?? 0)
  const planning = useWorkspace(s=>s.data?.planning)
  const blocked = count>0 || version.state==='released' || planning?.goals.some(g=>g.versionId===version.id) || planning?.assignments.some(a=>a.versionId===version.id)
  const exists = useWorkspace(state => state.data?.versions.some(item => item.id === version.id && item.name === version.name))
  const deleteVersion = useWorkspace(state => state.deleteVersion)
  const reload = useWorkspace(state => state.reload)
  const saving = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function remove(): Promise<void> {
    if (saving.current || !exists || blocked) return
    saving.current = true
    setBusy(true)
    setError('')
    try {
      await deleteVersion(version, count)
      useVersionLists.getState().removeVersion(version.id)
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
          <DialogTitle className="wrap-anywhere">{t('删除版本「{0}」？', version.name)}</DialogTitle>
          <DialogDescription className="space-y-1">
            <span className="block">{count > 0 ? t('请先将 {0} 条需求移回需求池或其他版本。', count) : t('该版本没有关联需求。')}</span>
            <span className="block">{blocked ? t('仅可删除没有目标、人员和需求的进行中版本。') : t('本地项目和 Git 分支会保留。删除后无法撤销。')}</span>
          </DialogDescription>
        </DialogHeader>
        <ErrorLine message={error} />
        <DialogFooter className="flex-row justify-end">
          <Button type="button" variant="outline" disabled={busy} onClick={onClose}>{t('取消')}</Button>
          <Button type="button" variant="destructive" disabled={busy || !exists || blocked} onClick={() => void remove()}>
            {busy && <Spinner aria-hidden="true" />}
            {busy ? t('正在删除…') : t('删除版本')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
