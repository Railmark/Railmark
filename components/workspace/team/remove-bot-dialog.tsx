'use client'

import { t } from '@/lib/i18n'
import { useEffect, useRef, useState } from 'react'
import type { TeamActor, TeamSquad, TeamWorkflow } from '@/lib/cloud/types'
import { readableError } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { ErrorLine } from '@/components/ui/form-parts'
import { ScrollViewport } from '@/components/ui/scroll-area'
import { BotCharacterAvatar } from './bot-character-avatar'
import styles from './team-bots-popovers.module.scss'

export function RemoveBotDialog({
  bot,
  usedSquads,
  usedWorkflows,
  onConfirm,
  onDisableInstead,
  restoreFocus,
  onClose,
}: {
  bot?: TeamActor
  usedSquads: TeamSquad[]
  usedWorkflows: TeamWorkflow[]
  onConfirm: (botId: number) => Promise<void>
  onDisableInstead?: (botId: number) => Promise<void>
  restoreFocus: () => void
  onClose: () => void
}) {
  const saving = useRef(false)
  const cancelRef = useRef<HTMLButtonElement>(null)
  const [busy, setBusy] = useState<'remove' | 'disable' | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    setError('')
    setBusy(null)
    saving.current = false
  }, [bot?.id])

  if (!bot) return null

  const hasImpact = usedSquads.length > 0 || usedWorkflows.length > 0
  const nodeCount = usedWorkflows.reduce((count, workflow) =>
    count + workflow.nodes.filter(node => node.data.botActorId === bot.id).length, 0)

  async function runAction(kind: 'remove' | 'disable', fn: (id: number) => Promise<void>): Promise<void> {
    if (!bot || saving.current) return
    saving.current = true
    setBusy(kind)
    setError('')
    try {
      await fn(bot.id)
      onClose()
    } catch (problem) {
      setError(readableError(problem))
    } finally {
      saving.current = false
      setBusy(null)
    }
  }

  return (
    <Dialog open onOpenChange={open => { if (!open && !saving.current) onClose() }}>
      <DialogContent
        role="alertdialog"
        showCloseButton={false}
        onOpenAutoFocus={event => {
          event.preventDefault()
          cancelRef.current?.focus({ preventScroll: true })
        }}
        onInteractOutside={event => event.preventDefault()}
        onCloseAutoFocus={event => {
          event.preventDefault()
          restoreFocus()
        }}
        className="sm:max-w-md"
      >
        <div className="flex items-start gap-3">
          <div className={styles.deleteAvatarHalo}>
            <BotCharacterAvatar
              avatar={bot.botConfig?.avatar}
              seed={{ id: bot.id, name: bot.displayName, role: bot.botRole, slotKey: bot.botConfig?.slotKey }}
              mode="live"
              stateOverride="waiting"
              size={40}
              followPointer={false}
            />
          </div>
          <DialogHeader className="min-w-0 flex-1 text-left">
            <DialogTitle className="wrap-anywhere">{t('移除 Bot「{0}」？', bot.displayName)}</DialogTitle>
            <DialogDescription>
              {hasImpact
                ? t('永久移除后，将退出 {0} 个小团队，并清空 {1} 个编排节点的 Bot 指派。此操作无法撤销。', usedSquads.length, nodeCount)
                : t('该 Bot 尚未被任何小团队或编排流引用。确认移除后配置将被删除且无法撤销。')}
            </DialogDescription>
          </DialogHeader>
        </div>

        {hasImpact ? (
          <div className="my-2 overflow-hidden rounded-xl border border-border/70 bg-[var(--surface-lane)]">
            <ScrollViewport size={12} className="max-h-52 divide-y divide-border/60 overscroll-contain text-xs"
              tabIndex={0} aria-label={t('移除影响')}>
              {usedSquads.map(sq => (
                <div key={`sq-${sq.id}`} className="flex items-baseline justify-between gap-2 px-3 py-2">
                  <span className="min-w-0 wrap-anywhere text-foreground">{t('小团队 ·')} {sq.name}</span>
                  <span className="shrink-0 text-[11px] text-muted">{t('移出成员列表')}</span>
                </div>
              ))}
              {usedWorkflows.map(wf => (
                <div key={`wf-${wf.id}`} className="space-y-1 px-3 py-2">
                  <div className="wrap-anywhere text-foreground">{t('编排流 ·')} {wf.name}</div>
                  {wf.nodes.filter(node => node.data.botActorId === bot.id).map(node => (
                    <div key={node.id} className="flex flex-wrap justify-between gap-x-3 gap-y-0.5 text-[11px]">
                      <span className="wrap-anywhere text-muted">{node.data.title}</span>
                      <span className="text-warning-soft-foreground">{t('待重新指派')}</span>
                    </div>
                  ))}
                </div>
              ))}
            </ScrollViewport>
          </div>
        ) : null}

        <ErrorLine message={error} />

        <DialogFooter className="flex-wrap justify-end gap-2 pt-2 sm:flex-row">
          <Button ref={cancelRef} type="button" variant="outline" disabled={busy !== null} onClick={onClose}>{t('取消')}</Button>
          {onDisableInstead && bot.enabled ? (
            <Button
              type="button"
              variant="secondary"
              disabled={busy !== null}
              isPending={busy === 'disable'}
              onClick={() => void runAction('disable', onDisableInstead)}
            >
              {t('改为停用（保留绑定）')}
            </Button>
          ) : null}
          <Button
            type="button"
            variant="destructive"
            disabled={busy !== null}
            isPending={busy === 'remove'}
            onClick={() => void runAction('remove', onConfirm)}
          >
            {t('确认永久移除')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
