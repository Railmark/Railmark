'use client'

import { t } from '../../../lib/i18n'
import { ScrollShadow } from '@heroui/react/scroll-shadow'
import { useEffect, useRef, useState } from 'react'
import type { TeamActor, TeamSquad, TeamWorkflow } from '../../../lib/cloud/types'
import { readableError } from '../../../lib/utils'
import { Button } from '../../ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../ui/dialog'
import { ErrorLine } from '../../ui/form-parts'
import { Spinner } from '../../ui/spinner'

export function RemoveBotDialog({
  bot,
  usedSquads,
  usedWorkflows,
  onConfirm,
  restoreFocus,
  onClose,
}: {
  bot?: TeamActor
  usedSquads: TeamSquad[]
  usedWorkflows: TeamWorkflow[]
  onConfirm: (botId: number) => Promise<void>
  restoreFocus: () => void
  onClose: () => void
}) {
  const saving = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    setError('')
    setBusy(false)
    saving.current = false
  }, [bot?.id])

  if (!bot) return null

  const hasImpact = usedSquads.length > 0 || usedWorkflows.length > 0

  async function handleConfirm(): Promise<void> {
    if (!bot || saving.current) return
    saving.current = true
    setBusy(true)
    setError('')
    try {
      await onConfirm(bot.id)
      onClose()
    } catch (problem) {
      setError(readableError(problem))
    } finally {
      saving.current = false
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={open => { if (!open && !saving.current) onClose() }}>
      <DialogContent
        role="alertdialog"
        showCloseButton={false}
        onInteractOutside={event => event.preventDefault()}
        onCloseAutoFocus={event => {
          event.preventDefault()
          restoreFocus()
        }}
        className="sm:max-w-md"
      >
        <DialogHeader className="min-w-0 text-left">
          <DialogTitle className="wrap-anywhere">{t('移除 Bot「{0}」？', bot.displayName)}</DialogTitle>
          <DialogDescription>
            {hasImpact
              ? t('以下小团队成员列表和编排流节点引用了该 Bot。确认移除后将自动解除关联且无法撤销。')
              : t('该 Bot 尚未被任何小团队或编排流引用。确认移除后配置将被删除且无法撤销。')}
          </DialogDescription>
        </DialogHeader>

        {hasImpact ? (
          <div className="my-2 overflow-hidden rounded-xl border border-border/70 bg-[var(--surface-lane)]">
            <ScrollShadow size={24} orientation="vertical" className="max-h-40 divide-y divide-border/60 overscroll-contain text-xs">
              {usedSquads.map(sq => (
                <div key={`sq-${sq.id}`} className="flex items-baseline justify-between gap-2 px-3 py-2">
                  <span className="min-w-0 truncate text-foreground">{t('小团队 ·')} {sq.name}</span>
                  <span className="shrink-0 font-mono text-[11px] text-muted">{sq.issuePrefix}</span>
                </div>
              ))}
              {usedWorkflows.map(wf => (
                <div key={`wf-${wf.id}`} className="flex items-baseline justify-between gap-2 px-3 py-2">
                  <span className="min-w-0 truncate text-foreground">{t('编排流 ·')} {wf.name}</span>
                  <span className="shrink-0 text-[11px] text-muted">{t('节点解绑')}</span>
                </div>
              ))}
            </ScrollShadow>
          </div>
        ) : null}

        <ErrorLine message={error} />

        <DialogFooter className="flex-row justify-end gap-2 pt-2">
          <Button type="button" variant="outline" disabled={busy} onClick={onClose}>{t('取消')}</Button>
          <Button type="button" variant="destructive" disabled={busy} onClick={() => void handleConfirm()}>
            {busy && <Spinner aria-hidden="true" />}
            {busy ? t('正在移除…') : t('确认移除')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
