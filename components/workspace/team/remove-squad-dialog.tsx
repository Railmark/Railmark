'use client'

import { t } from '@/lib/i18n'
import { ScrollShadow } from '@heroui/react/scroll-shadow'
import { useEffect, useRef, useState } from 'react'
import type { TeamActor, TeamSquad } from '@/lib/cloud/types'
import { readableError } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { ErrorLine } from '@/components/ui/form-parts'
import { BotCharacterAvatar } from './bot-character-avatar'

export function RemoveSquadDialog({
  squad,
  humans,
  bots,
  onConfirm,
  restoreFocus,
  onClose,
}: {
  squad?: TeamSquad
  humans: TeamActor[]
  bots: TeamActor[]
  onConfirm: (squadId: number) => Promise<void>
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
  }, [squad?.id])

  if (!squad) return null

  const hasMembers = humans.length > 0 || bots.length > 0

  async function handleConfirm(): Promise<void> {
    if (!squad || saving.current) return
    saving.current = true
    setBusy(true)
    setError('')
    try {
      await onConfirm(squad.id)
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
          <DialogTitle className="wrap-anywhere">{t('移除小团队「{0}」？', squad.name)}</DialogTitle>
          <DialogDescription>
            {hasMembers
              ? t('确认移除后将解除以下成员与 Bot 机器的编组绑定（不会删除其账号或 Bot 配置），此操作无法撤销。')
              : t('该小团队暂未编入任何成员或 Bot。确认移除后编组将被删除且无法撤销。')}
          </DialogDescription>
        </DialogHeader>

        {hasMembers ? (
          <div className="overflow-hidden rounded-xl border border-border/70 bg-[var(--surface-lane)]">
            <ScrollShadow size={24} orientation="vertical" className="max-h-40 divide-y divide-border/60 overscroll-contain text-xs">
              {humans.map(member => (
                <div key={`hm-${member.id}`} className="flex items-baseline justify-between gap-2 px-3 py-2">
                  <span className="min-w-0 wrap-anywhere text-foreground">{t('成员 ·')} {member.displayName}</span>
                  <span className="shrink-0 text-[11px] text-muted">{t('解除编组')}</span>
                </div>
              ))}
              {bots.map(bot => (
                <div key={`bt-${bot.id}`} className="flex items-center justify-between gap-2 px-3 py-2">
                  <span className="flex min-w-0 items-center gap-2 text-foreground">
                    <BotCharacterAvatar
                      avatar={bot.botConfig?.avatar}
                      seed={{ id: bot.id, name: bot.displayName, role: bot.botRole, slotKey: bot.botConfig?.slotKey }}
                      size={20}
                      disabled={!bot.enabled}
                    />
                    <span className="truncate">Bot · {bot.displayName}</span>
                  </span>
                  <span className="shrink-0 whitespace-nowrap text-[11px] text-muted">{t('解除编组')}</span>
                </div>
              ))}
            </ScrollShadow>
          </div>
        ) : null}

        <ErrorLine message={error} />

        <DialogFooter className="flex-row justify-end gap-2">
          <Button type="button" variant="outline" disabled={busy} onClick={onClose}>{t('取消')}</Button>
          <Button type="button" variant="destructive" disabled={busy} isPending={busy} onClick={() => void handleConfirm()}>
            {t('确认移除')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
