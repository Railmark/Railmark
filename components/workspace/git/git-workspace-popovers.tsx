'use client'

import { t } from '@/lib/i18n'
import { Archive, ArchiveRestore, CheckCircle2, ChevronDown, RotateCcw, ShieldAlert } from 'lucide-react'
import { useEffect, useState } from 'react'
import { applyGit } from '@/lib/git-operations'
import { GitOps, type GitConflictCheck, type GitStashEntry } from '@/lib/mygo-git'
import { readableError } from '@/lib/utils'
import { displayDate } from '@/lib/workspace-data'
import { Button } from '@/components/ui/button'
import { ContentSkeleton } from '@/components/ui/content-skeleton'
import { ErrorLine } from '@/components/ui/form-parts'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Spinner } from '@/components/ui/spinner'
import { OverflowTip } from '@/components/ui/tip'
import { useReview } from './review-context'

export { GitReviewedPushPopover } from './git-push-popover'

export function GitConflictCheckPopover({ base, targetBranch, disabled, onError }: {
  base: string
  targetBranch: string
  disabled: boolean
  onError: (message: string) => void
}) {
  const review = useReview()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<GitConflictCheck>()
  const [error, setError] = useState('')

  async function runCheck(): Promise<void> {
    if (busy || disabled || !review || !base) return
    setBusy(true)
    setError('')
    try {
      const res = await GitOps.checkConflict(review.token, targetBranch)
      setResult(res)
    } catch (problem) {
      const msg = readableError(problem)
      setError(msg)
      onError(msg)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Popover open={open} onOpenChange={next => { setOpen(next); if (next && !result && !busy) void runCheck() }}>
      <PopoverTrigger asChild>
        <Button type="button" size="xs" variant="ghost" className="shrink-0 rounded-full" disabled={disabled || !base}>
          <ShieldAlert aria-hidden="true" className="size-3.5" />
          <span>{t('冲突预演')}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" sideOffset={6} className="w-80 max-w-[calc(100vw-1.5rem)] p-3">
        <div className="space-y-2.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <PopoverTitle className="text-xs font-semibold">{t('冲突预演')}</PopoverTitle>
            {result && !result.issue && result.clean && (
              <span className="inline-flex items-center gap-1 rounded-full bg-success/15 px-2 py-0.5 text-[11px] font-medium text-success">
                <CheckCircle2 aria-hidden="true" className="size-3" />{t('无冲突')}
              </span>
            )}
          </div>
          {busy && <ContentSkeleton rows={2} label={t('正在预演合并冲突…')} />}
          <ErrorLine message={error} />
          {!busy && result && (
            result.issue ? (
              <p className="text-muted wrap-anywhere">{readableError(result.issue)}</p>
            ) : result.clean ? (
              <p className="leading-relaxed text-muted wrap-anywhere">
                <code className="font-mono text-foreground">{result.targetRef}</code> {t('可无冲突合入')}{' '}
                <code className="font-mono text-foreground">{result.baseRef}</code>
              </p>
            ) : (
              <div className="rounded-xl border border-danger/30 bg-danger/5 px-2.5 py-2 text-danger">
                <p className="font-medium">{t('预演检测到')} {result.conflictingFiles.length} {t('个冲突文件：')}</p>
                <ScrollArea scrollbarSize="thin" viewportProps={{ size: 0, className: 'mt-1 max-h-40' }}>
                  <ul className="space-y-0.5 font-mono text-[11px]">
                    {result.conflictingFiles.map(file => <li key={file} className="wrap-anywhere">{file}</li>)}
                  </ul>
                </ScrollArea>
              </div>
            )
          )}
          <div className="flex justify-end gap-1.5 pt-0.5">
            <Button type="button" size="xs" variant="outline" className="rounded-full" disabled={busy || disabled}
              onClick={() => void runCheck()}>
              {busy ? <Spinner aria-hidden="true" /> : null}{t('重新预演')}
            </Button>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  )
}

export function GitUnifiedStashPopover({ directoryId, stashCount, canStash, disabled, onSuccess, onError, onMutated }: {
  directoryId: number
  stashCount: number
  canStash: boolean
  disabled: boolean
  onSuccess: (notice: string) => void
  onError: (message: string) => void
  onMutated: () => void
}) {
  const review = useReview()
  const [open, setOpen] = useState(false)
  const [entries, setEntries] = useState<GitStashEntry[]>()
  const [loadError, setLoadError] = useState('')
  const [stashing, setStashing] = useState(false)
  const [popping, setPopping] = useState('')

  useEffect(() => {
    if (!open) return
    let active = true
    setLoadError('')
    GitOps.listStashes(directoryId).then(items => {
      if (active) setEntries(items)
    }).catch(problem => {
      if (active) setLoadError(readableError(problem))
    })
    return () => { active = false }
  }, [open, directoryId, stashCount])

  async function stashCurrent(): Promise<void> {
    if (stashing || disabled || !canStash) return
    setStashing(true)
    setLoadError('')
    onError('')
    try {
      await applyGit(review, 'stash')
      setOpen(false)
      onSuccess(t('已储藏工作区改动'))
      onMutated()
    } catch (problem) {
      const msg = readableError(problem)
      setLoadError(msg)
      onError(msg)
      onMutated()
    } finally {
      setStashing(false)
    }
  }

  async function restore(entry: GitStashEntry): Promise<void> {
    if (popping || disabled) return
    setPopping(entry.ref)
    setLoadError('')
    onError('')
    try {
      await applyGit(review, 'pop', entry.ref)
      setOpen(false)
      onSuccess(t('已恢复储藏 {0}', entry.ref))
      onMutated()
    } catch (problem) {
      const msg = readableError(problem)
      setLoadError(msg)
      onError(msg)
      onMutated()
    } finally {
      setPopping('')
    }
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" size="xs" variant="ghost" className="shrink-0 rounded-full" disabled={disabled && !stashCount}>
          {stashCount > 0 ? <ArchiveRestore aria-hidden="true" className="size-3.5" /> : <Archive aria-hidden="true" className="size-3.5" />}
          <span>{t('储藏')}</span>
          <span className="font-mono tabular-nums text-muted">{stashCount}</span>
          <ChevronDown aria-hidden="true" className="size-3 opacity-70" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" sideOffset={6} className="w-80 max-w-[calc(100vw-1.5rem)] p-3">
        <div className="space-y-2.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <PopoverTitle className="text-xs font-semibold">{t('工作区储藏列表')}</PopoverTitle>
            <Button type="button" size="xs" variant="secondary" className="rounded-full"
              disabled={disabled || !canStash || stashing} onClick={() => void stashCurrent()}>
              {stashing ? <Spinner aria-hidden="true" /> : <Archive aria-hidden="true" className="size-3" />}
              {t('储藏当前改动')}
            </Button>
          </div>
          <ErrorLine message={loadError} />
          {!entries && !loadError && <ContentSkeleton rows={2} label={t('正在读取储藏记录…')} />}
          {entries && entries.length === 0 && (
            <p className="py-1 text-muted">{t('当前没有储藏记录')}</p>
          )}
          {entries && entries.length > 0 && (
            <ScrollArea scrollbarSize="thin" viewportProps={{ size: 0, className: 'max-h-56' }}>
              <ul className="divide-y divide-border/70">
                {entries.map(entry => (
                  <li key={entry.ref} className="flex items-start justify-between gap-2 py-1.5">
                    <div className="min-w-0 flex-1">
                      <OverflowTip as="p" className="truncate font-medium wrap-anywhere">{entry.message}</OverflowTip>
                      <p className="flex items-center gap-2 text-[11px] text-muted">
                        <code className="font-mono">{entry.ref}</code>
                        {entry.date && <time dateTime={entry.date}>{displayDate(entry.date, 'time')}</time>}
                      </p>
                    </div>
                    <Button type="button" size="xs" variant="outline" className="rounded-full" disabled={Boolean(popping)}
                      onClick={() => void restore(entry)}>
                      {popping === entry.ref ? <Spinner aria-hidden="true" /> : <RotateCcw aria-hidden="true" className="size-3" />}
                      {t('恢复')}
                    </Button>
                  </li>
                ))}
              </ul>
            </ScrollArea>
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}
