'use client'

import { GitCommitHorizontal, Minus, Plus } from 'lucide-react'
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { ensureCurrent, generation } from '../../../lib/cloud/scope'
import { applyGit, reviewGit, type Review } from '../../../lib/git-operations'
import { GitOps, type CommitPreview, type GitWorktreeFile } from '../../../lib/mygo-git'
import { isLocalGitAvailable } from '../../../lib/workspace-adapter'
import { readableError } from '../../../lib/utils'
import type { GitRequest } from '../../../lib/types'
import { Button } from '../../ui/button'
import { Dialog, DialogContent, DialogTitle, DialogHeader, DialogBody, DialogFooter } from '../../ui/dialog'
import { Textarea } from '../../ui/textarea'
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
    ? '当前工作区无法在本机核实写权限，仅可查看差异。'
    : !panel.snapshot?.branch
      ? '请先检出本地分支。'
      : panel.snapshot.inProgressOp || panel.snapshot.conflicted
        ? '请先解决冲突或结束当前 Git 操作。'
        : delivery && panel.bound !== panel.snapshot.branch
          ? '请先核对并切换到需求绑定的分支。'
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
      panel.setNotice((undo ? '已取消暂存 ' : '已暂存 ') + paths.length + ' 个文件')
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
        throw new Error('分支已变化，请重新核对')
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
      panel.setNotice('已在本地提交 ' + oid + '，尚未推送')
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
            <DialogTitle>核对本地提交</DialogTitle>
          </DialogHeader>
          <DialogBody className="space-y-3 text-sm wrap-anywhere">
            <p>
              {request.name} · <code>{plan?.branch ?? panel.snapshot?.branch}</code>
            </p>
            <p className="font-mono text-xs text-muted">{request.path}</p>
            {plan && (
              <>
                <p className="text-xs text-muted">
                  作者 {plan.author}<br />
                  提交者 {plan.committer} · {plan.head ? '基于 ' + plan.head.slice(0, 12) : '首次提交'}
                </p>
                <p>提交整个暂存区 · {plan.files.length} 个文件</p>
                <ul
                  aria-label="本次提交的所有文件"
                  className="max-h-48 divide-y divide-separator overflow-auto rounded-lg bg-surface-secondary px-3"
                >
                  {plan.files.map((name) => (
                    <li key={name} className="py-2 font-mono text-xs whitespace-pre-wrap">
                      {name}
                    </li>
                  ))}
                </ul>
              </>
            )}
            <label className="block">
              提交说明
              <Textarea
                aria-label="提交说明"
                required
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                disabled={busy}
                rows={3}
                className="mt-1 w-full"
                placeholder="说明这次改动和原因"
              />
            </label>
            <p className="text-xs text-muted">未暂存的改动保留在工作区。提交不会推送或发布版本。</p>
            {error && (
              <p role="alert" className="text-danger">
                {error}
              </p>
            )}
          </DialogBody>
          <DialogFooter>
            <Button variant="ghost" disabled={busy} onClick={close}>
              取消
            </Button>
            {error ? (
              <Button disabled={busy} onClick={() => void prepare(true)}>
                重新核对
              </Button>
            ) : (
              <Button isPending={busy} disabled={busy || !plan || !message.trim()} onClick={() => void commit()}>
                提交到本地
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
          暂存区 {staged.length} · 工作区 {dirty.length}
        </span>
        {!!add.length && (
          <Button size="xs" variant="outline" disabled={actions.disabled} onClick={() => actions.change(add, false)}>
            暂存所选 {add.length}
          </Button>
        )}
        {!!remove.length && (
          <Button size="xs" variant="outline" disabled={actions.disabled} onClick={() => actions.change(remove, true)}>
            取消暂存所选 {remove.length}
          </Button>
        )}
        <Button size="xs" disabled={actions.disabled || !staged.length} onClick={actions.prepare}>
          <GitCommitHorizontal />
          核对提交
        </Button>
      </div>
    ))
  function checkbox(path: string) {
    if (!actions || actions.reason) return null
    return (
      <input
        className="size-4 shrink-0 accent-accent"
        type="checkbox"
        aria-label={'选择 ' + path}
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
            title="取消暂存"
            aria-label={'取消暂存 ' + path}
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
            title="暂存"
            aria-label={'暂存 ' + path}
            onClick={() => actions.change([path], false)}
          >
            <Plus />
          </Button>
        )}
      </>
    )
  }
  return { bar, checkbox, tools }
}
