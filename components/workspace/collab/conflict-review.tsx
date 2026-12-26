import { useState } from 'react'
import { diffLines } from 'diff'
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { displayError, t } from '@/lib/i18n'
import type { SyncConflict } from '@/lib/collab/ledger-cloud'
import type { CollabSession } from '@/lib/collab/types'

function describe(session?: CollabSession) {
  if (!session) return ''
  return [session.name, session.stages[session.stageIndex]?.title, session.gate?.reason,
    ...session.messages.map(m => m.text),
    ...session.docs.map(d => d.title + ' v' + d.version + '\n' + d.markdown),
    ...session.comments.map(c => c.anchor + ' · ' + c.text),
  ].filter(Boolean).join('\n') + '\n'
}

function downloadLocal(session: CollabSession) {
  const link = document.createElement('a')
  link.download = 'railmark-' + session.id + '.json'
  link.href = URL.createObjectURL(new Blob([JSON.stringify(session, null, 2)], { type: 'application/json' }))
  link.click()
  requestAnimationFrame(() => URL.revokeObjectURL(link.href))
}

export function ConflictReview({ conflict, resolve }: { conflict: SyncConflict, resolve: (merge: boolean) => Promise<void> }) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [problem, setProblem] = useState('')
  const { local, remote, canMerge } = conflict
  async function apply(merge: boolean) {
    if (!merge && !confirm) { setConfirm(true); return }
    setBusy(true)
    try { await resolve(merge); setOpen(false) }
    catch (e) { setProblem(e instanceof Error ? e.message : String(e)) }
    finally { setBusy(false) }
  }
  return <>
    <div role="status" className="flex flex-wrap items-center gap-2 p-2 text-xs text-warning">
      {t('本机有待处理的同步冲突')}
      <Button size="xs" variant="secondary" onClick={() => { setOpen(true); setConfirm(false); setProblem('') }}>
        {t('核对差异')}
      </Button>
    </div>
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent>
        <DialogHeader><DialogTitle>{t('核对差异')}</DialogTitle></DialogHeader>
        <DialogBody className="max-h-[55dvh] space-y-3 text-sm">
          <p>{displayError(conflict.reason)}</p>
          <p>{t('减号为云端内容，加号为本机内容。处理前可下载本机副本。')}</p>
          {open && <div className="whitespace-pre-wrap wrap-anywhere text-xs">
            {diffLines(describe(remote), describe(local), { timeout: 100 })?.map((part, i) =>
              <div key={i} style={{ background: part.added ? 'var(--diff-insert-bg)' : part.removed ? 'var(--diff-delete-bg)' : undefined }}>
                {part.added ? '+ ' : part.removed ? '− ' : ''}{part.value}
              </div>) ?? <>{describe(remote)}<hr />{describe(local)}</>}
          </div>}
          {confirm && <p className="text-warning">{t('将清除该会话未同步的本机更改。')}</p>}
          {problem && <p role="alert" className="text-danger">{displayError(problem)}</p>}
        </DialogBody>
        <DialogFooter className="flex-wrap">
          <Button size="sm" variant="ghost" onClick={() => downloadLocal(local)}>{t('下载本机副本')}</Button>
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => apply(false)}>
            {confirm ? t('确认放弃本机更改') : t('采用云端版本')}
          </Button>
          {remote && canMerge && <Button size="sm" disabled={busy} onClick={() => apply(true)}>{t('合并本机改名与批注')}</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </>
}
