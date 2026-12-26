'use client'

import { ScrollArea } from '@/components/ui/scroll-area'
import { t } from '@/lib/i18n'
import { GitCommitHorizontal, Minus, Plus } from 'lucide-react'
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { ensureCurrent, generation } from '@/lib/cloud/scope'
import { applyGit, reviewGit, type Review } from '@/lib/git-operations'
import { GitOps, type CommitPreview, type GitWorktreeFile } from '@/lib/mygo-git'
import { isLocalGitAvailable } from '@/lib/workspace-adapter'
import { readableError } from '@/lib/utils'
import type { GitRequest } from '@/lib/types'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogTitle, DialogHeader, DialogBody, DialogFooter } from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import { useReview } from './review-context'
import type { useGitPanel } from './use-git-panel'

type Actions = {
  disabled: boolean
  reason: string
  change: (paths: string[], undo: boolean) => void
  prepare: () => void
}
const IndexContext = createContext<Actions | undefined>(undefined)
export const useIndexActions = () => useContext(IndexContext)

export function GitIndexProvider({
  request,
  panel,
  children,
}: {
  request: GitRequest
  panel: ReturnType<typeof useGitPanel>
  children: ReactNode
}) {
  const review = useReview()
  const [busy, setBusy] = useState(false)
  const pending = useRef(false)
  const [message, setMessage] = useState('')
  const [open, setOpen] = useState(false)
  const [error, setError] = useState('')
  const [preview, setPreview] = useState<{ plan: CommitPreview; review: Review }>()
  const delivery = request.delivery
  const reason = !isLocalGitAvailable()
    ? t('当前工作区无法在本机核实写权限，仅可查看差异。')
    : !panel.snapshot?.branch
      ? t('请先检出本地分支。')
      : panel.snapshot.inProgressOp || panel.snapshot.conflicted
        ? t('请先解决冲突或结束当前 Git 操作。')
        : delivery && panel.bound !== panel.snapshot.branch
          ? t('请先核对并切换到需求绑定的分支。')
          : ''
  const disabled = busy || !!reason || panel.operationsDisabled
  function begin() {
    if (pending.current || !review || !isLocalGitAvailable()) return false
    pending.current = true
    setBusy(true)
    setError('')
    panel.setActionError('')
    return true
  }
  function finish() {
    pending.current = false
    setBusy(false)
  }
  function close() {
    if (pending.current) return
    setOpen(false)
    setPreview(undefined)
    panel.bumpRefresh()
  }
  async function change(paths: string[], undo: boolean) {
    if (disabled || !review || !begin()) return
    try {
      ensureCurrent(review.generation)
      await GitOps.stagePaths(review.token, paths, undo)
      ensureCurrent(review.generation)
      panel.setNotice(t(undo ? '已取消暂存 {0} 个文件' : '已暂存 {0} 个文件', paths.length))
    } catch (e) {
      panel.setActionError(readableError(e))
    } finally {
      finish()
      if (review.generation === generation()) panel.onMutated()
    }
  }
  async function prepare(recheck = false) {
    if (!review || reason || !begin()) return
    setOpen(true)
    setPreview(undefined)
    try {
      ensureCurrent(review.generation)
      const current = recheck
        ? await reviewGit(
            review.target,
            review.base,
            delivery
              ? {
                  requirementId: request.requirementId ?? 0,
                  group: delivery.group,
                  branch: delivery.branch,
                  target: delivery.pushTarget,
                }
              : undefined,
          )
        : review
      const plan = await GitOps.prepareCommit(current.token)
      ensureCurrent(current.generation)
      if (plan.head !== current.snapshot.head || plan.branch !== current.snapshot.branch)
        throw new Error(t('分支已变化，请重新核对'))
      setPreview({ plan, review: current })
    } catch (e) {
      setError(readableError(e))
    } finally {
      finish()
    }
  }
  async function commit() {
    if (!preview || !message.trim() || !begin()) return
    try {
      const oid = await applyGit({ ...preview.review, token: preview.plan.token }, 'commit', '', message)
      setMessage('')
      setOpen(false)
      setPreview(undefined)
      panel.setNotice(t('已在本地提交 {0}，尚未推送', oid))
    } catch (e) {
      setError(readableError(e))
      setPreview(undefined)
    } finally {
      finish()
      if (preview.review.generation === generation()) panel.onMutated()
    }
  }
  const plan = preview?.plan
  return (
    <IndexContext value={{ disabled, reason, change, prepare: () => void prepare() }}>
      {children}
      <Dialog
        open={open}
        onOpenChange={(value) => {
          if (!value) close()
        }}
      >
        <DialogContent size="md" scroll="inside" showCloseButton={!busy}>
          <DialogHeader>
            <DialogTitle>{t('核对本地提交')}</DialogTitle>
          </DialogHeader>
          <DialogBody className="space-y-3 text-sm wrap-anywhere">
            <p>
              {request.name} · <code>{plan?.branch ?? panel.snapshot?.branch}</code>
            </p>
            <p className="font-mono text-xs text-muted">{request.path}</p>
            {plan && (
              <>
                <p className="text-xs text-muted">
                  {t('作者 {0}', plan.author)}<br />
                  {t('提交者 {0}', plan.committer)} · {plan.head ? t('基于 {0}', plan.head.slice(0, 12)) : t('首次提交')}
                </p>
                <p>{t('提交整个暂存区 · {0} 个文件', plan.files.length)}</p>
                <ScrollArea scrollbarSize="thin" viewportProps={{ size: 0, className: 'max-h-48' }}>
                  <ul
                    aria-label={t('本次提交的所有文件')}
                    className="divide-y divide-separator rounded-2xl bg-surface-secondary px-3"
                  >
                    {plan.files.map((name) => (
                      <li key={name} className="py-2 font-mono text-xs whitespace-pre-wrap">
                        {name}
                      </li>
                    ))}
                  </ul>
                </ScrollArea>
              </>
            )}
            <label className="block">
              {t('提交说明')}
              <Textarea
                aria-label={t('提交说明')}
                required
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                disabled={busy}
                rows={3}
                className="mt-1 w-full"
                placeholder={t('说明这次改动和原因')}
              />
            </label>
            <p className="text-xs text-muted">{t('未暂存的改动保留在工作区。提交不会推送或发布版本。')}</p>
            {error && (
              <p role="alert" className="text-danger">
                {error}
              </p>
            )}
          </DialogBody>
          <DialogFooter>
            <Button variant="ghost" disabled={busy} onClick={close}>
              {t('取消')}
            </Button>
            {error ? (
              <Button disabled={busy} onClick={() => void prepare(true)}>
                {t('重新核对')}
              </Button>
            ) : (
              <Button isPending={busy} disabled={busy || !plan || !message.trim()} onClick={() => void commit()}>
                {t('提交到本地')}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </IndexContext>
  )
}

export function useFileSelection(files: GitWorktreeFile[] | undefined) {
  const actions = useIndexActions()
  const [selected, setSelected] = useState<string[]>([])
  useEffect(() => setSelected([]), [files])
  const rows = files ?? []
  const staged = rows.filter((f) => f.indexStatus)
  const dirty = rows.filter((f) => f.untracked || f.worktreeStatus)
  const picked = (items: GitWorktreeFile[]) => items.filter((f) => selected.includes(f.path)).map((f) => f.path)
  const add = picked(dirty),
    remove = picked(staged)
  const bar =
    actions &&
    (actions.reason ? (
      <p className="px-3 py-2 text-xs text-muted">{actions.reason}</p>
    ) : (
      <div className="flex flex-wrap items-center gap-1 border-b bg-surface px-2 py-1.5 text-xs">
        <span className="me-auto text-muted">
          {t('暂存区 {0} · 工作区 {1}', staged.length, dirty.length)}
        </span>
        {!!add.length && (
          <Button size="xs" variant="outline" className="rounded-full" disabled={actions.disabled} onClick={() => actions.change(add, false)}>
            {t('暂存所选 {0}', add.length)}
          </Button>
        )}
        {!!remove.length && (
          <Button size="xs" variant="outline" className="rounded-full" disabled={actions.disabled} onClick={() => actions.change(remove, true)}>
            {t('取消暂存所选 {0}', remove.length)}
          </Button>
        )}
        <Button size="xs" className="rounded-full" disabled={actions.disabled || !staged.length} onClick={actions.prepare}>
          <GitCommitHorizontal />
          {t('核对提交')}
        </Button>
      </div>
    ))
  function checkbox(path: string) {
    if (!actions || actions.reason) return null
    return (
      <input
        className="size-4 shrink-0 accent-accent"
        type="checkbox"
        aria-label={t('选择 {0}', path)}
        disabled={actions.disabled}
        checked={selected.includes(path)}
        onChange={() => setSelected((list) => (list.includes(path) ? list.filter((s) => s !== path) : [...list, path]))}
      />
    )
  }
  function tools(file: GitWorktreeFile) {
    if (!actions || actions.reason) return null
    const { path } = file
    return (
      <>
        {!!file.indexStatus && (
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            disabled={actions.disabled}
            title={t('取消暂存')}
            aria-label={t('取消暂存 {0}', path)}
            onClick={() => actions.change([path], true)}
          >
            <Minus />
          </Button>
        )}
        {!!(file.worktreeStatus || file.untracked) && (
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            disabled={actions.disabled}
            title={t('暂存文件')}
            aria-label={t('暂存 {0}', path)}
            onClick={() => actions.change([path], false)}
          >
            <Plus />
          </Button>
        )}
      </>
    )
  }
  return { bar, checkbox, tools, selected }
}
