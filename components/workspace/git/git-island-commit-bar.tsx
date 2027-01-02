'use client'

import { GitCommitHorizontal, Play } from 'lucide-react'
import { useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { ContentSkeleton } from '@/components/ui/content-skeleton'
import { ErrorLine } from '@/components/ui/form-parts'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Textarea } from '@/components/ui/textarea'
import { copyToClipboard } from '@/lib/cloud/runtime'
import { ensureCurrent, generation } from '@/lib/cloud/scope'
import { applyGit, reviewGit, type Review } from '@/lib/git-operations'
import { t } from '@/lib/i18n'
import { GitOps, type CommitPreview } from '@/lib/mygo-git'
import type { GitRequest } from '@/lib/types'
import { readableError } from '@/lib/utils'
import { isLocalGitAvailable } from '@/lib/workspace-adapter'
import { useWorkspace } from '@/lib/workspace-store'
import { GitReviewedPushPopover } from './git-workspace-popovers'
import { useReview } from './review-context'
import type { useGitPanel } from './use-git-panel'
import styles from './git-island-workspace.module.scss'

export function GitIslandCommitBar({ request, panel, stagedCount, totalCount }: {
  request: GitRequest
  panel: ReturnType<typeof useGitPanel>
  stagedCount: number
  totalCount: number
}) {
  const review = useReview()
  const verifyCommand = useWorkspace(s => s.data?.projects.find(p => p.id === request.projectId)?.verifyCommand ?? '')
  const [message, setMessage] = useState('')
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [preview, setPreview] = useState<{ plan: CommitPreview; review: Review }>()
  const pending = useRef(false)

  const status = panel.status ?? panel.snapshot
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

  const disabled = busy || Boolean(reason) || panel.operationsDisabled

  async function prepare(recheck = false): Promise<void> {
    if (!review || reason || pending.current) return
    pending.current = true
    setBusy(true)
    setError('')
    setPreview(undefined)
    try {
      ensureCurrent(review.generation)
      const current = recheck
        ? await reviewGit(
            review.target,
            review.base,
            delivery
              ? { requirementId: request.requirementId ?? 0, group: delivery.group, branch: delivery.branch, target: delivery.pushTarget }
              : undefined,
          )
        : review
      const plan = await GitOps.prepareCommit(current.token)
      ensureCurrent(current.generation)
      if (plan.head !== current.snapshot.head || plan.branch !== current.snapshot.branch) {
        throw new Error(t('分支已变化，请重新核对'))
      }
      setPreview({ plan, review: current })
    } catch (e) {
      setError(readableError(e))
    } finally {
      pending.current = false
      setBusy(false)
    }
  }

  async function commit(): Promise<void> {
    if (!preview || !message.trim() || pending.current) return
    pending.current = true
    setBusy(true)
    setError('')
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
      pending.current = false
      setBusy(false)
      if (preview.review.generation === generation()) panel.onMutated()
    }
  }

  async function copyVerify(): Promise<void> {
    if (!verifyCommand) {
      panel.setNotice(t('未设置校验命令，可在项目设置中配置'))
      return
    }
    try {
      await copyToClipboard(verifyCommand)
      panel.setNotice(t('已复制校验命令：{0}', verifyCommand))
    } catch {
      panel.setActionError(t('复制失败，请手动复制'))
    }
  }

  const plan = preview?.plan

  return (
    <div className={styles.commitBar}>
      <div className={styles.commitLeft}>
        {reason ? (
          <p className={styles.commitReason}>{reason}</p>
        ) : (
          <Input
            aria-label={t('快速提交说明')}
            value={message}
            disabled={busy}
            placeholder={t('输入提交说明…')}
            className={styles.commitInput}
            onChange={e => setMessage(e.target.value)}
            onKeyDown={e => {
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && stagedCount > 0 && !disabled) {
                setOpen(true)
                void prepare()
              }
            }}
          />
        )}
        <span className={styles.commitStat}>
          {stagedCount > 0 ? t('已暂存 {0} / {1}', stagedCount, totalCount) : t('暂无暂存文件')}
        </span>
      </div>

      <div className={styles.commitRight}>
        <Button type="button" size="xs" variant="outline" className="h-7 shrink-0 rounded-full" onClick={() => void copyVerify()}>
          <Play aria-hidden="true" size={11} />
          <span>{t('校验命令')}</span>
        </Button>

        {!panel.branch && status && panel.snapshot && (
          <GitReviewedPushPopover
            review={panel.review}
            status={status}
            remote={panel.snapshot.remote}
            bound={delivery ? panel.bound : undefined}
            target={delivery?.pushTarget ?? ''}
            disabled={panel.operationsDisabled}
            onSuccess={panel.setNotice}
            onError={panel.setActionError}
            onRefresh={panel.onMutated}
          />
        )}

        <Popover open={open} onOpenChange={next => {
          if (busy) return
          setOpen(next)
          if (next) void prepare()
        }}>
          <PopoverTrigger asChild>
            <Button type="button" size="xs" className="h-7 shrink-0 rounded-full px-3" disabled={disabled || stagedCount === 0}>
              <GitCommitHorizontal aria-hidden="true" size={13} />
              <span>{t('核对提交')}</span>
            </Button>
          </PopoverTrigger>
          <PopoverContent side="top" align="end" sideOffset={8} className="w-84 max-w-[calc(100vw-1.5rem)] p-3">
            <div className="space-y-2.5 text-xs wrap-anywhere">
              <PopoverTitle className="text-xs font-semibold">{t('核对本地提交')}</PopoverTitle>
              <p className="font-mono text-[11px] text-muted">
                {request.name} · <span className="text-(--git-highlight)">{plan?.branch ?? panel.snapshot?.branch}</span>
              </p>
              {busy && !plan && <ContentSkeleton rows={2} label={t('正在核对暂存区…')} />}
              {plan && (
                <>
                  <p className="text-[11px] text-muted">
                    {t('作者 {0}', plan.author)}<br />
                    {t('提交者 {0}', plan.committer)} · {plan.head ? t('基于 {0}', plan.head.slice(0, 12)) : t('首次提交')}
                  </p>
                  <p className="font-medium">{t('提交整个暂存区 · {0} 个文件', plan.files.length)}</p>
                  <ScrollArea scrollbarSize="thin" viewportProps={{ size: 0, className: 'max-h-36' }}>
                    <ul aria-label={t('本次提交的所有文件')} className="divide-y divide-border/60 rounded-xl bg-surface-secondary px-2.5">
                      {plan.files.map(name => (
                        <li key={name} className="py-1.5 font-mono text-[11px] whitespace-pre-wrap">{name}</li>
                      ))}
                    </ul>
                  </ScrollArea>
                </>
              )}
              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-muted">{t('提交说明')}</span>
                <Textarea
                  aria-label={t('提交说明')}
                  required
                  value={message}
                  onChange={e => setMessage(e.target.value)}
                  disabled={busy}
                  rows={2}
                  className="w-full rounded-xl text-xs"
                  placeholder={t('说明这次改动和原因')}
                />
              </label>
              <ErrorLine message={error} />
              <div className="flex justify-end gap-1.5 pt-0.5">
                <Button type="button" size="xs" variant="ghost" className="rounded-full" disabled={busy} onClick={() => setOpen(false)}>
                  {t('取消')}
                </Button>
                {error ? (
                  <Button type="button" size="xs" className="rounded-full" disabled={busy} onClick={() => void prepare(true)}>
                    {t('重新核对')}
                  </Button>
                ) : (
                  <Button type="button" size="xs" className="rounded-full" isPending={busy}
                    disabled={busy || !plan || !message.trim()} onClick={() => void commit()}>
                    {t('提交到本地')}
                  </Button>
                )}
              </div>
            </div>
          </PopoverContent>
        </Popover>
      </div>
    </div>
  )
}
