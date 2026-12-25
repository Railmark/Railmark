import { t } from '@/lib/i18n'
import { primaryKey, usePlatform } from '@/lib/platform'
import { Tooltip } from '@heroui/react/tooltip'
import { ArrowDown, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { Button } from '../ui/button'
import { FieldSet } from '../ui/field'
import { ErrorLine } from '../ui/form-parts'
import { ScrollArea } from '../ui/scroll-area'
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '../ui/sheet'
import { DiscardChangesDialog } from './discard-changes-dialog'
import { useEditorScroll } from './use-editor-scroll'

type SubmitEditor = (event: FormEvent<HTMLFormElement>) => Promise<(() => void) | undefined>

export function EditorSheet({ title, description, headerAction, submitLabel, cancelLabel = t('取消'), busy,
  submitDisabled, footerActions, dirty, error, wide, initialFocus, children, onBack, onClose, onInterrupt, onSubmit }: {
  title: string
  description?: string
  headerAction?: ReactNode
  submitLabel: string
  cancelLabel?: string
  busy: boolean
  submitDisabled?: boolean
  footerActions?: ReactNode
  dirty: boolean
  error: string
  wide?: boolean
  initialFocus?: string
  children: ReactNode
  onBack?: () => void
  onClose: () => void
  onInterrupt?: () => void
  onSubmit: SubmitEditor
}) {
  const { chord, submit } = usePlatform()
  const [open, setOpen] = useState(true)
  const [confirming, setConfirming] = useState(false)
  const { setViewport, more } = useEditorScroll()
  const opener = useRef<HTMLElement>(null)
  const afterClose = useRef<(() => void) | null>(null)
  const closeTimer = useRef<number | null>(null)
  const closed = useRef(false)
  const canDismiss = !busy && !onInterrupt
  const canSubmit = open && !busy && !submitDisabled

  function finishClose(): void {
    const action = afterClose.current
    if (!action || closed.current) return
    closed.current = true
    afterClose.current = null
    if (closeTimer.current !== null) {
      window.clearTimeout(closeTimer.current)
      closeTimer.current = null
    }
    if (opener.current?.isConnected) opener.current.focus({ preventScroll: true })
    action()
  }

  useEffect(() => () => {
    if (closeTimer.current !== null) window.clearTimeout(closeTimer.current)
  }, [])

  function cancel(): void {
    if (dirty) setConfirming(true)
    else close(onClose)
  }

  function close(action: () => void): void {
    if (closed.current) return
    afterClose.current = action
    setOpen(false)
    if (closeTimer.current !== null) window.clearTimeout(closeTimer.current)
    closeTimer.current = window.setTimeout(finishClose, 260)
  }

  return (
    <>
      <Sheet open={open} onOpenChange={next => { if (!next && canDismiss && open && !confirming) cancel() }}>
        <SheetContent side="right" showCloseButton={canDismiss && !headerAction} onInteractOutside={event => event.preventDefault()}
          onEscapeKeyDown={event => {
            if (!canDismiss || confirming || event.isComposing
              || (event.target instanceof Element && event.target.closest('[data-editor-picker]'))) {
              event.preventDefault()
            } else if (onBack) {
              event.preventDefault()
              onBack()
            }
          }}
          onOpenAutoFocus={event => {
            if (document.activeElement instanceof HTMLElement) opener.current = document.activeElement
            const focus = initialFocus && document.getElementById(initialFocus)
            if (focus) {
              event.preventDefault()
              focus.focus()
            }
          }}
          onCloseAutoFocus={event => {
            event.preventDefault()
            finishClose()
          }}
          {...(!description && { 'aria-describedby': undefined })}
          className={cn('w-full overflow-hidden', wide ? 'max-w-[38rem]' : 'max-w-lg')}>
          <SheetHeader className="shrink-0">
            {headerAction ? (
              <div className="flex min-w-0 items-center gap-2">
                <SheetTitle className="min-w-0 flex-1 wrap-anywhere">{title}</SheetTitle>
                {headerAction}
                {canDismiss && (
                  <SheetClose asChild>
                    <Button type="button" variant="ghost" size="icon-sm" aria-label={t('关闭')}>
                      <X aria-hidden="true" />
                    </Button>
                  </SheetClose>
                )}
              </div>
            ) : <SheetTitle>{title}</SheetTitle>}
            {description && <SheetDescription className="wrap-anywhere text-xs">{description}</SheetDescription>}
          </SheetHeader>
          <form noValidate data-workspace-dirty={dirty} className="flex min-h-0 flex-1 flex-col"
            aria-keyshortcuts={canSubmit ? submit : undefined}
            onKeyDown={event => {
              if (!canSubmit || !primaryKey(event.nativeEvent) || event.key !== 'Enter'
                || !(event.target instanceof Node) || !event.currentTarget.contains(event.target)) return
              event.preventDefault()
              event.currentTarget.requestSubmit()
            }}
            onSubmit={async event => {
              if (!open || submitDisabled) {
                event.preventDefault()
                return
              }
              const saved = await onSubmit(event)
              if (saved) close(saved)
            }}>
            <ScrollArea type="hover" scrollbarSize="thin"
              viewportProps={{ ref: setViewport, size: 16, className: 'h-auto min-w-0 [scrollbar-gutter:stable]' }}
              className="-ms-1 -me-3 grid min-h-0 min-w-0 flex-1 grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)] overflow-hidden">
              <FieldSet disabled={busy} className="@container w-full min-w-0 gap-4 px-1 py-4">
                {children}
              </FieldSet>
            </ScrollArea>
            {error && !footerActions && <div className="shrink-0 px-4 pb-2.5"><ErrorLine message={error} /></div>}
            <SheetFooter className="shrink-0 flex-row flex-wrap items-center justify-end border-t border-separator pt-3">
              {more && (
                <span aria-hidden="true" className="me-auto flex items-center gap-1 text-xs text-muted-foreground">
                  <ArrowDown className="size-3" />{footerActions ? t('下方还有内容') : t('下方还有字段')}
                </span>
              )}
              {footerActions ?? <>
                <Button variant="ghost" type="button" onClick={onInterrupt ?? cancel} disabled={!open || (busy && !onInterrupt)}>{cancelLabel}</Button>
                <Tooltip delay={400} isDisabled={!canSubmit}>
                  <Button type="submit" variant={!submitDisabled || busy ? 'default' : 'secondary'} isPending={busy}
                    disabled={!canSubmit && !busy}>
                    {submitLabel}
                  </Button>
                  <Tooltip.Content>{t('快捷提交（{0}）', chord('Enter'))}</Tooltip.Content>
                </Tooltip>
              </>}
            </SheetFooter>
          </form>
        </SheetContent>
      </Sheet>
      {confirming && <DiscardChangesDialog onKeep={() => setConfirming(false)} onDiscard={() => {
        setConfirming(false)
        close(onClose)
      }} />}
    </>
  )
}
