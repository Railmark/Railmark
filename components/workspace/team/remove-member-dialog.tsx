'use client'

import { ScrollShadow } from '@heroui/react/scroll-shadow'
import { useEffect, useRef, useState } from 'react'
import type { TeamActor, TeamInvite, TeamSquad } from '../../../lib/cloud/types'
import { readableError } from '../../../lib/utils'
import { Button } from '../../ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../ui/dialog'
import { ErrorLine } from '../../ui/form-parts'
import { Spinner } from '../../ui/spinner'

export function RemoveMemberDialog({
  member,
  memberSquads,
  pendingInvites,
  onConfirm,
  restoreFocus,
  onClose,
}: {
  member?: TeamActor
  memberSquads: TeamSquad[]
  pendingInvites: TeamInvite[]
  onConfirm: (actorId: number) => Promise<void>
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
  }, [member?.id])

  if (!member) return null

  const hasImpact = memberSquads.length > 0 || pendingInvites.length > 0

  async function handleConfirm(): Promise<void> {
    if (!member || saving.current) return
    saving.current = true
    setBusy(true)
    setError('')
    try {
      await onConfirm(member.id)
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
          <DialogTitle className="wrap-anywhere">移除成员「{member.displayName}」？</DialogTitle>
          <DialogDescription>
            {hasImpact
              ? '移除后将一并解除其所属小团队并清理关联的待认领邀请，此操作无法撤销。'
              : member.userId
                ? '确认移除后该成员将失去当前空间访问权限，且操作无法撤销。'
                : '将移除该待认领占位成员记录，此操作无法撤销。'}
          </DialogDescription>
        </DialogHeader>

        {hasImpact ? (
          <div className="overflow-hidden rounded-xl border border-border/70 bg-[var(--surface-lane)]">
            <ScrollShadow size={24} orientation="vertical" className="max-h-40 divide-y divide-border/60 overscroll-contain text-xs">
              {memberSquads.map(sq => (
                <div key={`sq-${sq.id}`} className="flex items-baseline justify-between gap-2 px-3 py-2">
                  <span className="min-w-0 truncate text-foreground">小团队 · {sq.name}</span>
                  <span className="shrink-0 font-mono text-[11px] text-muted">{sq.issuePrefix}</span>
                </div>
              ))}
              {pendingInvites.map(inv => (
                <div key={`inv-${inv.token}`} className="flex items-baseline justify-between gap-2 px-3 py-2">
                  <span className="min-w-0 truncate text-foreground">专属认领邀请链接</span>
                  <span className="shrink-0 text-[11px] text-muted">自动失效</span>
                </div>
              ))}
            </ScrollShadow>
          </div>
        ) : null}

        <ErrorLine message={error} />

        <DialogFooter className="flex-row justify-end gap-2">
          <Button type="button" variant="outline" disabled={busy} onClick={onClose}>取消</Button>
          <Button type="button" variant="destructive" disabled={busy} onClick={() => void handleConfirm()}>
            {busy && <Spinner aria-hidden="true" />}
            {busy ? '正在移除…' : '确认移除'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
