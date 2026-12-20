'use client'

import { t } from '../../../lib/i18n'
import { Archive, CheckCircle2, Download, ExternalLink, GitBranchPlus, GitMerge, ShieldAlert, Upload } from 'lucide-react'
import { useState } from 'react'
import { buildCompareUrl } from '../../../lib/git-remote-links'
import { Desk, type Delivery } from '../../../lib/mygo'
import { GitOps, type GitBranch } from '../../../lib/mygo-git'
import type { GitConflictCheck } from '../../../lib/mygo-git'
import { useReview } from './review-context'
import { applyGit } from '../../../lib/git-operations'
import type { GitStatus } from '../../../lib/types'
import { readableError } from '../../../lib/utils'
import { Button } from '../../ui/button'
import { Spinner } from '../../ui/spinner'
import { GitStashPopover } from './git-stash-popover'

export function GitPanelExtraActions({
  compact,
  directoryId, snapshot, stashCount, remote, delivery, bound, boundRef, base, upstreamBranch, disabled, pulling, onPull, onMergeUpstream, onSuccess, onError, onRefresh,
}: {
  compact?: boolean
  directoryId: number
  snapshot: GitStatus
  stashCount: number
  remote: string
  delivery?: Delivery
  bound: string
  boundRef?: string
  base: string
  upstreamBranch?: GitBranch
  disabled: boolean
  pulling?: boolean
  onPull?: () => void
  onMergeUpstream?: (branch: GitBranch) => void
  onSuccess: (notice: string) => void
  onError: (message: string) => void
  onRefresh: () => void
}) {
  const review=useReview()
  const [busy, setBusy] = useState<'create' | 'push' | 'conflict' | 'stash'>()
  const [conflict, setConflict] = useState<GitConflictCheck>()

  const canCreate = Boolean(bound && !boundRef && bound !== snapshot.branch)
  const canPull = Boolean(snapshot.branch && snapshot.upstream && onPull)
  const diverged = Boolean(snapshot.ahead > 0 && snapshot.behind > 0 && upstreamBranch && onMergeUpstream)
  const canPush = Boolean(snapshot.branch && (snapshot.ahead > 0 || !snapshot.upstream) && (!compact || remote || snapshot.upstream))
  const canCheckConflict = Boolean(base)
  const canStash = Boolean((snapshot.staged + snapshot.unstaged + snapshot.untracked) > 0 && !snapshot.inProgressOp)
  const prLink = snapshot.upstream ? buildCompareUrl(remote, base, snapshot.branch) : null

  if (!canCreate && !canPull && !canPush && !canCheckConflict && !canStash && stashCount <= 0 && !prLink) return null

  async function createAndCheckout(): Promise<void> {
    if (busy || disabled) return
    setBusy('create')
    onError('')
    setConflict(undefined)
    try {
      await applyGit(review,'create-switch','',bound)
      onSuccess(t('已创建并切换到 {0}', bound))
      onRefresh()
    } catch (problem) {
      onError(readableError(problem))
      onRefresh()
    } finally {
      setBusy(undefined)
    }
  }

  async function pushBranch(): Promise<void> {
    if (busy || disabled) return
    setBusy('push')
    onError('')
    try {
      await applyGit(review,'push',delivery?.pushTarget)
      onSuccess(t('已推送 {0}', snapshot.branch))
      onRefresh()
    } catch (problem) {
      onError(readableError(problem))
      onRefresh()
    } finally {
      setBusy(undefined)
    }
  }

  async function checkConflict(): Promise<void> {
    if (busy || disabled) return
    setBusy('conflict')
    onError('')
    try {
      const result = await GitOps.checkConflict(review?.token??'',bound || snapshot.branch)
      setConflict(result)
    } catch (problem) {
      onError(readableError(problem))
      onRefresh()
    } finally {
      setBusy(undefined)
    }
  }

  async function stashChanges(): Promise<void> {
    if (busy || disabled) return
    setBusy('stash')
    onError('')
    try {
      await applyGit(review,'stash')
      onSuccess(t('已暂存工作区改动'))
      onRefresh()
    } catch (problem) {
      onError(readableError(problem))
      onRefresh()
    } finally {
      setBusy(undefined)
    }
  }

  return (
    <div className={compact ? 'min-w-0 max-w-full space-y-1.5 text-xs wrap-anywhere' : 'space-y-1.5 border-b px-2.5 py-1 text-xs'}>
      <div className="flex flex-wrap items-center gap-1.5">
        {canCreate && (
          <Button type="button" size="xs" variant="outline" disabled={disabled || Boolean(busy)}
            onClick={() => void createAndCheckout()}>
            {busy === 'create' ? <Spinner /> : <GitBranchPlus aria-hidden="true" />}
            {t('创建并切换到')} {bound}
          </Button>
        )}
        {canPull && (
          <Button type="button" size="xs" variant={snapshot.behind > 0 ? 'secondary' : 'outline'} disabled={disabled || Boolean(busy)}
            onClick={onPull}>
            {pulling ? <Spinner /> : <Download aria-hidden="true" />}
            {t('拉取上游')}{snapshot.behind > 0 ? <span className="tabular-nums">↓{snapshot.behind}</span> : null}
          </Button>
        )}
        {diverged && upstreamBranch && (
          <Button type="button" size="xs" variant="outline" disabled={disabled || Boolean(busy)}
            onClick={() => onMergeUpstream?.(upstreamBranch)}>
            <GitMerge aria-hidden="true" />
            {t('合并上游')}
          </Button>
        )}
        {canPush && (
          <Button type="button" size="xs" variant={snapshot.ahead > 0 ? 'secondary' : 'outline'} disabled={disabled || Boolean(busy)}
            title={compact ? t('推送当前分支 {0}', snapshot.branch) : undefined}
            onClick={() => void pushBranch()}>
            {busy === 'push' ? <Spinner /> : <Upload aria-hidden="true" />}
            {compact ? (snapshot.ahead > 0 ? t('推送 {0} 个提交', snapshot.ahead) : t('推送当前分支')) :
              <>{t('推送到 origin/')}{delivery?.pushTarget || snapshot.branch}{snapshot.ahead > 0 ? <span className="tabular-nums">↑{snapshot.ahead}</span> : null}</>}
          </Button>
        )}
        {canCheckConflict && (
          <Button type="button" size="xs" variant="ghost" className={compact ? 'order-first' : undefined} disabled={disabled || Boolean(busy)}
            onClick={() => void checkConflict()}>
            {busy === 'conflict' ? <Spinner /> : <ShieldAlert aria-hidden="true" />}
            {t('冲突预演')}
          </Button>
        )}
        {canStash && (
          <Button type="button" size="xs" variant="outline" disabled={disabled || Boolean(busy)}
            onClick={() => void stashChanges()}>
            {busy === 'stash' ? <Spinner /> : <Archive aria-hidden="true" />}
            {t('暂存改动')}
          </Button>
        )}
        {stashCount > 0 && (
          <GitStashPopover directoryId={directoryId} stashCount={stashCount} disabled={disabled || Boolean(busy)}
            onSuccess={onSuccess} onError={onError} onMutated={onRefresh} />
        )}
        {prLink && (
          <Button type="button" size="xs" variant="ghost" disabled={disabled || Boolean(busy)}
            onClick={() => void Desk.openLink(prLink.url).catch(problem => onError(readableError(problem)))}>
            <ExternalLink aria-hidden="true" />
            {t('打开')} {prLink.hostLabel}
          </Button>
        )}
      </div>
      {conflict && (
        conflict.issue ? (
          <p className="text-muted">{conflict.issue}</p>
        ) : conflict.clean ? (
          <p className="flex items-center gap-1 text-success">
            <CheckCircle2 aria-hidden="true" className="size-3.5 shrink-0" />
            <span><code className="font-mono">{conflict.targetRef}</code> {t('可干净合入')} <code className="font-mono">{conflict.baseRef}</code></span>
          </p>
        ) : (
          <div className="rounded-xl border border-danger/30 bg-danger/5 px-2.5 py-2 text-danger">
            <p className="font-medium">{t('预演检测到')} {conflict.conflictingFiles.length} {t('个冲突文件：')}</p>
            <ul className="mt-1 space-y-0.5 font-mono">
              {conflict.conflictingFiles.map(file => <li key={file} className="wrap-anywhere">{file}</li>)}
            </ul>
          </div>
        )
      )}
    </div>
  )
}
