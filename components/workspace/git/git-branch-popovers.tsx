'use client'

import { t } from '@/lib/i18n'
import { Checkbox } from '@heroui/react/checkbox'
import { AlertTriangle, GitBranchPlus, GitMerge, GitPullRequestArrow, Plus } from 'lucide-react'
import { useId, useState, type FormEvent } from 'react'
import { applyGit, type Review } from '@/lib/git-operations'
import type { Requirement } from '@/lib/mygo'
import type { GitBranch } from '@/lib/mygo-git'
import type { GitRequest } from '@/lib/types'
import { readableError } from '@/lib/utils'
import { localBranchName } from '@/lib/workspace-data'
import { Button } from '@/components/ui/button'
import { ErrorLine, Field } from '@/components/ui/form-parts'
import { Input } from '@/components/ui/input'
import { OptionSelect } from '@/components/ui/option-select'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Tip } from '@/components/ui/tip'
import { GitAlerts, gitInProgressLabels } from './git-branch-actions'
import { GitConflictLinks } from './git-conflict-links'
import { useReview } from './review-context'
import type { useGitPanel } from './use-git-panel'

export function GitCreateBranchPopover({ branches, currentBranch, defaultStartRef, branchPrefix, hasDirtyWorktree, disabled, compactIcon = false, onCreated }: {
  branches: GitBranch[]
  currentBranch: string
  defaultStartRef: string
  branchPrefix?: string
  hasDirtyWorktree: boolean
  disabled?: boolean
  compactIcon?: boolean
  onCreated: (name: string, switched: boolean) => void
}) {
  const id = useId()
  const startId = useId()
  const review = useReview()
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [startRef, setStartRef] = useState('')
  const [checkoutAfter, setCheckoutAfter] = useState(!hasDirtyWorktree)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  function initFields(): void {
    const prefix = branchPrefix?.trim()
    setName(prefix ? (prefix.endsWith('/') ? prefix : `${prefix}/`) : '')
    const current = currentBranch ? `refs/heads/${currentBranch}` : ''
    const nextStart = (defaultStartRef && branches.some(b => b.ref === defaultStartRef))
      ? defaultStartRef
      : (current && branches.some(b => b.ref === current)) ? current : (branches[0]?.ref ?? '')
    setStartRef(nextStart)
    setCheckoutAfter(!hasDirtyWorktree)
    setError('')
  }

  const trimmed = localBranchName(name)
  const canSubmit = Boolean(trimmed && !trimmed.endsWith('/') && startRef && !busy && !disabled)

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    if (!canSubmit) return
    setBusy(true)
    setError('')
    try {
      await applyGit(review, checkoutAfter ? 'create-at' : 'create', startRef, trimmed)
      setOpen(false)
      onCreated(trimmed, checkoutAfter)
    } catch (problem) {
      setError(readableError(problem))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Popover open={open} onOpenChange={next => { if (busy) return; setOpen(next); if (next) initFields() }}>
      <PopoverTrigger asChild>
        {compactIcon ? (
          <Button type="button" size="icon-xs" variant="ghost" disabled={disabled}
            aria-label={t('新建分支')} title={t('新建分支')}
            className="h-full w-[31px] shrink-0 rounded-none! bg-transparent! text-muted hover:bg-(--surface-row-hover)! hover:text-foreground">
            <Plus aria-hidden="true" className="size-3.5" />
          </Button>
        ) : (
          <Button type="button" size="xs" variant="secondary" disabled={disabled}
            className="h-7 shrink-0 rounded-full px-2.5 text-[11px]">
            <Plus aria-hidden="true" className="size-3" />
            <span>{t('新建分支')}</span>
          </Button>
        )}
      </PopoverTrigger>
      <PopoverContent align="start" sideOffset={6} className="w-76 max-w-[calc(100vw-1.5rem)] p-3">
        <form onSubmit={submit} className="space-y-2.5 text-xs">
          <PopoverTitle className="flex items-center gap-1.5 text-xs font-semibold">
            <GitBranchPlus aria-hidden="true" className="size-3.5 text-(--git-highlight)" />
            {t('新建本地分支')}
          </PopoverTitle>
          <Field id={id} label={t('分支名称')}>
            <Input id={id} value={name} disabled={busy} placeholder={t('例如 feat/order-export')}
              className="h-8 rounded-xl font-mono text-xs" autoCapitalize="off" autoComplete="off" spellCheck={false}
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
              <p className="ps-6 text-[11px] text-muted">{t('工作区有未提交改动，暂不能自动切换')}</p>
            )}
          </div>
          <ErrorLine message={error} />
          <div className="flex justify-end gap-1.5 pt-0.5">
            <Button type="button" size="xs" variant="ghost" className="rounded-full" disabled={busy} onClick={() => setOpen(false)}>
              {t('取消')}
            </Button>
            <Button type="submit" size="xs" className="rounded-full" disabled={!canSubmit} isPending={busy}>
              {checkoutAfter ? t('创建并切换') : t('创建分支')}
            </Button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  )
}

export function GitMergeConfirmPopover({ source, target, disabled, onConfirm }: {
  source: GitBranch
  target: string
  disabled?: boolean
  onConfirm: () => void
}) {
  const [open, setOpen] = useState(false)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tip content={t('合并到当前分支')}>
        <PopoverTrigger asChild>
          <button type="button" disabled={disabled}
            aria-label={`${t('合并')} ${source.name}`}
            className="h-5 rounded-full border border-border/70 bg-surface px-1.5 text-[10.5px] font-medium text-foreground transition-colors hover:border-foreground/30 disabled:opacity-40"
            onClick={event => event.stopPropagation()}>
            {t('合并')}
          </button>
        </PopoverTrigger>
      </Tip>
      <PopoverContent align="start" sideOffset={6} className="w-72 max-w-[calc(100vw-1.5rem)] p-3">
        <div className="space-y-2.5 text-xs">
          <PopoverTitle className="flex items-center gap-1.5 text-xs font-semibold">
            <GitMerge aria-hidden="true" className="size-3.5 text-(--git-highlight)" />
            {t('合并分支')}
          </PopoverTitle>
          <div className="space-y-1 rounded-xl bg-surface-secondary p-2.5 font-mono">
            <p><span className="font-sans text-muted">{t('来源分支')} </span><span className="text-(--git-highlight) wrap-anywhere">{source.name}</span></p>
            <p><span className="font-sans text-muted">{t('当前目标')} </span><span className="text-foreground wrap-anywhere">{target}</span></p>
          </div>
          <div className="flex justify-end gap-1.5">
            <Button type="button" size="xs" variant="ghost" className="rounded-full" onClick={() => setOpen(false)}>
              {t('取消')}
            </Button>
            <Button type="button" size="xs" className="rounded-full" disabled={disabled} onClick={() => {
              setOpen(false)
              onConfirm()
            }}>
              {t('确认合并')}
            </Button>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  )
}

export function GitAlertsPopover({ request, panel, abortReview, aborting, onRequestAbort, onOpenConflict }: {
  request: GitRequest
  panel: ReturnType<typeof useGitPanel>
  abortReview?: Review
  aborting: boolean
  onRequestAbort: (review: Review) => void
  onOpenConflict: (item: Requirement) => void
}) {
  const [open, setOpen] = useState(false)
  const err = panel.actionError || panel.dataError || ''
  const total = Number(Boolean(err)) + panel.issues.length + panel.notices.length
  if (total === 0) return null
  const isDanger = Boolean(err) || panel.issues.length > 0

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" size="xs" variant="ghost"
          aria-label={`${t('状态提醒')} (${total})`}
          className={isDanger
            ? 'h-7 shrink-0 rounded-full bg-danger/10 px-2.5 text-danger hover:bg-danger/15'
            : 'h-7 shrink-0 rounded-full bg-warning/15 px-2.5 text-warning-soft-foreground hover:bg-warning/20'}>
          <AlertTriangle aria-hidden="true" className="size-3.5" />
          <span className="tabular-nums">{t('状态提醒')} {total}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" sideOffset={6} className="w-96 max-w-[calc(100vw-1.5rem)] p-3">
        <ScrollArea scrollbarSize="thin" viewportProps={{ size: 0, className: 'max-h-80 space-y-2.5 text-xs' }}>
          <PopoverTitle className="text-xs font-semibold">{t('状态提醒')}</PopoverTitle>
          {err && (
            <div className="space-y-1.5">
              <ErrorLine message={err} />
              <Button size="xs" variant="outline" className="rounded-full" disabled={panel.loading} onClick={() => {
                panel.setActionError('')
                panel.bumpRefresh()
                setOpen(false)
              }}>
                {t('重新核对本地状态')}
              </Button>
            </div>
          )}
          {panel.issues.length + panel.notices.length > 0 && (
            <GitAlerts issues={panel.issues} notices={panel.notices}>
              {abortReview && (
                <Button type="button" size="xs" variant="destructive" className="rounded-full" disabled={aborting}
                  onClick={() => { setOpen(false); onRequestAbort(abortReview) }}>
                  {t('中止{0}', gitInProgressLabels[abortReview.snapshot.inProgressOp])}
                </Button>
              )}
              {panel.boundBranch && panel.boundRef !== panel.currentRef && (
                <Button type="button" size="xs" variant="outline" className="rounded-full" disabled={panel.operationsDisabled}
                  onClick={() => {
                    setOpen(false)
                    panel.heading.current?.focus({ preventScroll: true })
                    panel.requestBranchAction({ kind: 'checkout', branch: panel.boundBranch! })
                  }}>
                  <GitPullRequestArrow aria-hidden="true" />{t('切换到需求分支')}
                </Button>
              )}
              <GitConflictLinks request={request} onOpen={item => { setOpen(false); onOpenConflict(item) }} />
              {panel.boundRef && panel.boundRef !== (panel.selectedRef || panel.currentRef) && (
                <Button type="button" size="xs" variant="outline" className="rounded-full"
                  onClick={() => {
                    setOpen(false)
                    panel.heading.current?.focus({ preventScroll: true })
                    panel.showBranch(panel.boundRef!)
                  }}>
                  {t('查看需求绑定分支')}
                </Button>
              )}
            </GitAlerts>
          )}
        </ScrollArea>
      </PopoverContent>
    </Popover>
  )
}
