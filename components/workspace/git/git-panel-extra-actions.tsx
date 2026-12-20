'use client'

import { t } from '../../../lib/i18n'
import { Archive, CheckCircle2, Download, ExternalLink, GitBranchPlus, GitMerge, ShieldAlert } from 'lucide-react'
import { useState } from 'react'
import { ReviewedPush } from './reviewed-push'
import { useGitComparisons } from './use-git-comparisons'
import type { Delivery } from '../../../lib/mygo'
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
  const [busy, setBusy] = useState<'create' | 'conflict' | 'stash'>()
  const [conflict, setConflict] = useState<GitConflictCheck>()

  const canCreate = Boolean(bound && !boundRef && bound !== snapshot.branch)
  const canPull = Boolean(snapshot.branch && snapshot.upstream && onPull)
  const diverged = Boolean(snapshot.ahead > 0 && snapshot.behind > 0 && upstreamBranch && onMergeUpstream)
  const canPush = !!review && !!remote
  const canCheckConflict = Boolean(base)
  const canStash = Boolean((snapshot.staged + snapshot.unstaged + snapshot.untracked) > 0 && !snapshot.inProgressOp)
  const { links: [prLink], open } = useGitComparisons(
    review && (!delivery || (review.delivery && bound === snapshot.branch)) ? [{
      ...review.target, name: '', base, delivery: review.delivery, expectedHead: snapshot.head, expectedRemote: remote,
    }] : [], review?.token ?? '',
  )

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
      onSuccess(t('已储藏工作区改动'))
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
        {canPush && <ReviewedPush key={review.token} review={review} bound={delivery?bound:undefined} target={delivery?.pushTarget??''}
          disabled={disabled||!!busy} onSuccess={onSuccess} onError={onError} onRefresh={onRefresh}/>}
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
            {t('储藏改动')}
          </Button>
        )}
        {stashCount > 0 && (
          <GitStashPopover directoryId={directoryId} stashCount={stashCount} disabled={disabled || Boolean(busy)}
            onSuccess={onSuccess} onError={onError} onMutated={onRefresh} />
        )}
        {prLink && (
          <Button type="button" size="xs" variant="ghost" disabled={disabled || Boolean(busy)}
            onClick={() => void open(prLink).catch(problem => onError(readableError(problem)))}>
            <ExternalLink aria-hidden="true" />
            {t('打开')} {prLink.hostLabel} · {t('本机跟踪记录')}
          </Button>
        )}
      </div>
      {conflict && (
        conflict.issue ? (
          <p className="text-muted">{readableError(conflict.issue)}</p>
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
