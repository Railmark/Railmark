import { t } from '../../../lib/i18n'
import { Checkbox } from '@heroui/react/checkbox'
import { useId, useState } from 'react'
import type { FormEvent } from 'react'
import type { GitBranch } from '../../../lib/mygo-git'
import { applyGit } from '../../../lib/git-operations'
import { useReview } from './review-context'
import { readableError } from '../../../lib/utils'
import { localBranchName } from '../../../lib/workspace-data'
import { Button } from '../../ui/button'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../ui/dialog'
import { ErrorLine, Field } from '../../ui/form-parts'
import { Input } from '../../ui/input'
import { OptionSelect } from '../../ui/option-select'
import { Spinner } from '../../ui/spinner'

export function CreateBranchDialog({ directoryId, branches, currentBranch, defaultStartRef, hasDirtyWorktree, onClose, onCreated }: {
  directoryId: number
  branches: GitBranch[]
  currentBranch: string
  defaultStartRef: string
  hasDirtyWorktree: boolean
  onClose: () => void
  onCreated: (name: string, switched: boolean) => void
}) {
  const id = useId()
  const startId = useId()
  const [name, setName] = useState('')
  const [startRef, setStartRef] = useState(() => {
    if (defaultStartRef && branches.some(b => b.ref === defaultStartRef)) return defaultStartRef
    const current = currentBranch ? `refs/heads/${currentBranch}` : ''
    if (current && branches.some(b => b.ref === current)) return current
    return branches[0]?.ref ?? ''
  })
  const [checkoutAfter, setCheckoutAfter] = useState(!hasDirtyWorktree)
  const initial=useReview()
  const [review]=useState(initial)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const trimmed = localBranchName(name)
  const canSubmit = Boolean(trimmed && startRef && !busy)

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    if (!canSubmit) return
    setBusy(true)
    setError('')
    try {
      await applyGit(review,checkoutAfter?'create-at':'create',startRef,trimmed)
      onCreated(trimmed, checkoutAfter)
    } catch (problem) {
      setError(readableError(problem))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={open => { if (!open && !busy) onClose() }}>
      <DialogContent size="sm" showCloseButton={!busy}>
        <DialogHeader>
          <DialogTitle>{t('新建本地分支')}</DialogTitle>
          <DialogDescription>{t('从选定的本地或远程跟踪分支创建新的开发分支')}</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-3">
          <DialogBody className="space-y-3">
            <Field id={id} label={t('分支名称')}>
              <Input id={id} value={name} disabled={busy} placeholder={t('例如 feat/order-export')}
                className="font-mono" autoCapitalize="off" autoComplete="off" spellCheck={false}
                onChange={event => setName(event.target.value)} />
            </Field>
            <Field id={startId} label={t('起点分支')}>
              <OptionSelect id={startId} value={startRef} onChange={setStartRef} disabled={busy}
                className="w-full font-mono text-xs"
                options={branches.map(b => ({ value: b.ref, label: b.name }))} />
            </Field>
            <div className="space-y-1">
              <Checkbox isSelected={checkoutAfter} isDisabled={busy || hasDirtyWorktree} onChange={setCheckoutAfter}
                className="flex flex-row items-center gap-2">
                <Checkbox.Control className="shrink-0 border border-muted/60 bg-surface">
                  <Checkbox.Indicator />
                </Checkbox.Control>
                <Checkbox.Content className="flex-row items-center text-xs">{t('创建后立即切换到该分支')}</Checkbox.Content>
              </Checkbox>
              {hasDirtyWorktree && (
                <p className="ps-6 text-xs text-muted">{t('工作区有未提交改动，暂不能自动切换')}</p>
              )}
            </div>
            <ErrorLine message={error} />
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={busy} onClick={onClose}>{t('取消')}</Button>
            <Button type="submit" disabled={!canSubmit}>
              {busy && <Spinner aria-hidden="true" />}
              {busy ? t('创建中…') : checkoutAfter ? t('创建并切换') : t('创建分支')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function DeleteBranchDialog({ directoryId, branch, onClose, onDeleted }: {
  directoryId: number
  branch: GitBranch
  onClose: () => void
  onDeleted: (name: string) => void
}) {
  const initial=useReview()
  const [review]=useState(initial)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [needsForce, setNeedsForce] = useState(false)

  async function remove(force: boolean): Promise<void> {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await applyGit(review,'delete',branch.name,'',force)
      onDeleted(branch.name)
    } catch (problem) {
      const msg = readableError(problem)
      setError(msg)
      if (!force && msg.includes('未合并')) setNeedsForce(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={open => { if (!open && !busy) onClose() }}>
      <DialogContent size="sm" showCloseButton={!busy}>
        <DialogHeader>
          <DialogTitle>{t('删除本地分支')}</DialogTitle>
          <DialogDescription>
            {t('将删除本地分支')} <code className="font-mono text-foreground wrap-anywhere">{branch.name}</code>{t('，远程跟踪分支不受影响。')}
          </DialogDescription>
        </DialogHeader>
        {error && (
          <DialogBody className="py-1">
            <ErrorLine message={error} />
          </DialogBody>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" disabled={busy} onClick={onClose} autoFocus>{t('取消')}</Button>
          {needsForce ? (
            <Button type="button" variant="destructive" disabled={busy} onClick={() => void remove(true)}>
              {busy && <Spinner aria-hidden="true" />}
              {busy ? t('删除中…') : t('强制删除分支')}
            </Button>
          ) : (
            <Button type="button" variant="destructive" disabled={busy} onClick={() => void remove(false)}>
              {busy && <Spinner aria-hidden="true" />}
              {busy ? t('删除中…') : t('确认删除')}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
