'use client'

import { t } from '@/lib/i18n'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'

export function WorkflowDeleteDialog({ name, busy, onCancel, onConfirm }: { name: string, busy: boolean, onCancel: () => void, onConfirm: () => void }) {
  return (
    <Dialog open onOpenChange={open => { if (!open && !busy) onCancel() }}>
      <DialogContent role="alertdialog" showCloseButton={false} onInteractOutside={event => event.preventDefault()} className="sm:max-w-sm">
        <DialogHeader className="text-left">
          <DialogTitle>{t('删除编排流「{0}」？', name)}</DialogTitle>
          <DialogDescription>{t('删除后无法恢复。引用该编排流的小团队和需求会改为使用默认编排流。')}</DialogDescription>
        </DialogHeader>
        <DialogFooter className="flex-row justify-end">
          <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>{t('取消')}</Button>
          <Button type="button" variant="destructive" disabled={busy} onClick={onConfirm}>{t('确认删除')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
