import { t } from '../../lib/i18n'
import { useRef } from 'react'
import { Button } from '../ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog'

export function DiscardChangesDialog({ onKeep, onDiscard, description }: { onKeep: () => void, onDiscard: () => void, description?: string }) {
  const opener = useRef<HTMLElement>(null)
  const discarded = useRef(false)

  return (
    <Dialog open onOpenChange={open => { if (!open) onKeep() }}>
      <DialogContent role="alertdialog" showCloseButton={false} onInteractOutside={event => event.preventDefault()}
        onOpenAutoFocus={() => {
          if (document.activeElement instanceof HTMLElement) opener.current = document.activeElement
        }}
        onCloseAutoFocus={event => {
          event.preventDefault()
          if (!discarded.current && opener.current?.isConnected && !opener.current.closest('[data-state="closed"][data-slot="sheet-content"]')) {
            opener.current.focus({ preventScroll: true })
          }
        }}
        className="sm:max-w-sm">
        <DialogHeader className="text-left">
          <DialogTitle>{t('放弃未保存的修改？')}</DialogTitle>
          <DialogDescription>{description ?? t('关闭后，本次表单修改会丢失。')}</DialogDescription>
        </DialogHeader>
        <DialogFooter className="flex-row justify-end">
          <Button type="button" variant="outline" onClick={onKeep}>{t('继续编辑')}</Button>
          <Button type="button" variant="destructive" onClick={() => {
            discarded.current = true
            onDiscard()
          }}>{t('放弃修改')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
