'use client'

import { t } from '@/lib/i18n'
import { Upload } from 'lucide-react'
import { useRef, useState } from 'react'
import { generation } from '@/lib/cloud/scope'
import { applyGit, type Review } from '@/lib/git-operations'
import { GitOps, type PushPreview } from '@/lib/mygo-git'
import type { GitStatus } from '@/lib/types'
import { readableError } from '@/lib/utils'
import { isLocalGitAvailable } from '@/lib/workspace-adapter'
import { useWorkspace } from '@/lib/workspace-store'
import { Button } from '@/components/ui/button'
import { ContentSkeleton } from '@/components/ui/content-skeleton'
import { ErrorLine } from '@/components/ui/form-parts'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover'
import { OverflowTip } from '@/components/ui/tip'

export function GitReviewedPushPopover({ review, status, remote, bound, target, disabled, onSuccess, onError, onRefresh }: {
  review?: Review
  status: GitStatus
  remote: string
  bound?: string
  target: string
  disabled: boolean
  onSuccess: (text: string) => void
  onError: (text: string) => void
  onRefresh: () => void
}) {
  const [open, setOpen] = useState(false)
  const [preview, setPreview] = useState<PushPreview>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const pending = useRef(false)
  const project = useWorkspace(s => s.data?.projects.find(p => p.id === review?.target.projectId)?.name)
  const mismatch = bound !== undefined && bound !== status.branch
  const reason = !review || !remote
    ? t('当前仓库尚未配置可用远端')
    : !isLocalGitAvailable()
      ? t('云端交付无法在本机验权，推送已停用')
      : !status.branch || !status.head
        ? t('请先检出已提交的本地分支')
        : bound === ''
          ? t('请先绑定需求开发分支')
          : mismatch
            ? t('检出分支与需求绑定不一致，请切换到需求分支')
            : status.staged || status.unstaged || status.untracked || status.conflicted || status.inProgressOp
              ? t('提交改动或结束进行中的操作后可推送')
              : ''

  async function prepare(choice: string): Promise<void> {
    if (!review || pending.current) return
    pending.current = true
    setBusy(true)
    setError('')
    try {
      const value = await GitOps.preparePush(review.token, choice)
      if (review.generation !== generation() || value.head !== review.snapshot.head ||
        value.path !== review.target.path || value.source !== review.snapshot.branch) {
        throw new Error(t('推送来源已变化，请刷新'))
      }
      setPreview(value)
    } catch (e) {
      setError(readableError(e))
    } finally {
      pending.current = false
      setBusy(false)
    }
  }

  async function push(): Promise<void> {
    if (!review || !preview || pending.current || reason || disabled) return
    pending.current = true
    setBusy(true)
    try {
      await applyGit({ ...review, token: preview.token }, 'push', preview.target, preview.source)
      onSuccess(t('已推送到 origin/{0}', preview.target))
      setOpen(false)
    } catch (e) {
      const msg = readableError(e)
      onError(msg)
      setError(msg)
    } finally {
      setBusy(false)
      pending.current = false
      onRefresh()
    }
  }

  return (
    <Popover open={open} onOpenChange={next => {
      if (busy) return
      setOpen(next)
      if (next && !reason) {
        setPreview(undefined)
        setError('')
        if (!target.startsWith('origin/')) void prepare('')
      }
    }}>
      <PopoverTrigger asChild>
        <Button type="button" size="xs" variant={status.ahead > 0 && !reason ? 'default' : 'outline'}
          className="shrink-0 rounded-full" disabled={disabled}>
          <Upload aria-hidden="true" className="size-3.5" />
          <span>{t('核对推送')}</span>
          {status.ahead > 0 && <span className="font-mono tabular-nums">↑{status.ahead}</span>}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" sideOffset={6} className="w-80 max-w-[calc(100vw-1.5rem)] p-3">
        <div className="space-y-2 text-xs wrap-anywhere">
          <PopoverTitle className="text-xs font-semibold">{t('核对推送')}</PopoverTitle>
          {reason ? (
            <p className="text-muted">{reason}</p>
          ) : (
            <>
              <div className="space-y-1 rounded-xl bg-surface-secondary p-2.5">
                <p className="font-medium">{project} · {bound === undefined ? t('项目当前分支') : t('需求交付')}</p>
                <p>{t('实际检出')} <code className="font-mono text-(--git-highlight)">{status.branch}</code></p>
                <OverflowTip as="code" className="block truncate font-mono text-[11px] text-muted">{status.head}</OverflowTip>
                {preview && (
                  <p>{t('目标分支')} <code className="font-mono text-foreground">{preview.remote}/{preview.target}</code></p>
                )}
              </div>
              {!preview && target.startsWith('origin/') && (
                <div className="space-y-1.5">
                  <p className="text-muted">{t('原目标 {0} 有两种解释，请核对后选择。', target)}</p>
                  <div className="flex flex-wrap gap-1.5">
                    <Button size="xs" variant="outline" className="rounded-full" disabled={busy} onClick={() => void prepare('tracking')}>
                      {t('按远端跟踪引用解释')}
                    </Button>
                    <Button size="xs" variant="outline" className="rounded-full" disabled={busy} onClick={() => void prepare('literal')}>
                      {t('保留分支名中的 origin/')}
                    </Button>
                  </div>
                </div>
              )}
              {busy && !preview && <ContentSkeleton rows={2} label={t('正在核对推送目标…')} />}
              <ErrorLine message={error} />
              <div className="flex justify-end gap-1.5 pt-1">
                <Button type="button" size="xs" variant="ghost" className="rounded-full" disabled={busy} onClick={() => setOpen(false)}>
                  {t('取消')}
                </Button>
                <Button type="button" size="xs" className="rounded-full" disabled={!preview || busy || disabled}
                  isPending={busy} onClick={() => void push()}>
                  {t('确认推送')}
                </Button>
              </div>
            </>
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}
