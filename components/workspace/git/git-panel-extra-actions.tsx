'use client'

import { CheckCircle2, GitBranchPlus, ShieldAlert, Upload } from 'lucide-react'
import { useState } from 'react'
import type { Delivery } from '../../../lib/mygo'
import { Tracker, type GitConflictCheck } from '../../../lib/mygo-tracker'
import type { GitStatus } from '../../../lib/types'
import { readableError } from '../../../lib/utils'
import { Button } from '../../ui/button'
import { Spinner } from '../../ui/spinner'

export function GitPanelExtraActions({
  directoryId, snapshot, delivery, bound, boundRef, base, disabled, onSuccess, onError, onRefresh,
}: {
  directoryId: number
  snapshot: GitStatus
  delivery?: Delivery
  bound: string
  boundRef?: string
  base: string
  disabled: boolean
  onSuccess: (notice: string) => void
  onError: (message: string) => void
  onRefresh: () => void
}) {
  const [busy, setBusy] = useState<'create' | 'push' | 'conflict'>()
  const [conflict, setConflict] = useState<GitConflictCheck>()

  const canCreate = Boolean(bound && !boundRef && bound !== snapshot.branch)
  const canPush = Boolean(snapshot.branch && (snapshot.ahead > 0 || !snapshot.upstream))
  const canCheckConflict = Boolean(base)

  if (!canCreate && !canPush && !canCheckConflict) return null

  async function createAndCheckout(): Promise<void> {
    if (busy || disabled) return
    setBusy('create')
    onError('')
    setConflict(undefined)
    try {
      await Tracker.createAndCheckoutBranch(directoryId, bound, base)
      onSuccess(`已创建并切换到 ${bound}`)
      onRefresh()
    } catch (problem) {
      onError(readableError(problem))
    } finally {
      setBusy(undefined)
    }
  }

  async function pushBranch(): Promise<void> {
    if (busy || disabled) return
    setBusy('push')
    onError('')
    try {
      await Tracker.pushGitBranch(directoryId, snapshot.branch, delivery?.pushTarget || '')
      onSuccess(`已推送 ${snapshot.branch}`)
      onRefresh()
    } catch (problem) {
      onError(readableError(problem))
    } finally {
      setBusy(undefined)
    }
  }

  async function checkConflict(): Promise<void> {
    if (busy || disabled) return
    setBusy('conflict')
    onError('')
    try {
      const result = await Tracker.checkMergeConflict(directoryId, bound || snapshot.branch, base)
      setConflict(result)
    } catch (problem) {
      onError(readableError(problem))
    } finally {
      setBusy(undefined)
    }
  }

  return (
    <div className="space-y-1.5 border-b px-2.5 py-1.5 text-xs">
      <div className="flex flex-wrap items-center gap-1.5">
        {canCreate && (
          <Button type="button" size="xs" variant="outline" disabled={disabled || Boolean(busy)}
            onClick={() => void createAndCheckout()}>
            {busy === 'create' ? <Spinner /> : <GitBranchPlus aria-hidden="true" />}
            创建并切换到 {bound}
          </Button>
        )}
        {canPush && (
          <Button type="button" size="xs" variant="outline" disabled={disabled || Boolean(busy)}
            onClick={() => void pushBranch()}>
            {busy === 'push' ? <Spinner /> : <Upload aria-hidden="true" />}
            推送到远端
          </Button>
        )}
        {canCheckConflict && (
          <Button type="button" size="xs" variant="outline" disabled={disabled || Boolean(busy)}
            onClick={() => void checkConflict()}>
            {busy === 'conflict' ? <Spinner /> : <ShieldAlert aria-hidden="true" />}
            冲突预演
          </Button>
        )}
      </div>
      {conflict && (
        conflict.issue ? (
          <p className="text-muted-foreground">{conflict.issue}</p>
        ) : conflict.clean ? (
          <p className="flex items-center gap-1 text-success">
            <CheckCircle2 aria-hidden="true" className="size-3.5 shrink-0" />
            <span><code className="font-mono">{conflict.targetRef}</code> 可干净合入 <code className="font-mono">{conflict.baseRef}</code></span>
          </p>
        ) : (
          <div className="rounded-md border border-danger/30 bg-danger/5 px-2 py-1.5 text-danger">
            <p className="font-medium">预演检测到 {conflict.conflictingFiles.length} 个冲突文件：</p>
            <ul className="mt-1 space-y-0.5 font-mono">
              {conflict.conflictingFiles.map(file => <li key={file} className="wrap-anywhere">{file}</li>)}
            </ul>
          </div>
        )
      )}
    </div>
  )
}
