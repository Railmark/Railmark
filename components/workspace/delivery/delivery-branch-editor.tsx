import { t } from '@/lib/i18n'
import { Tooltip } from '@heroui/react/tooltip'
import { Check, GitBranch, Plus } from 'lucide-react'
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import type { Delivery } from '@/lib/mygo'
import { cn, readableError } from '@/lib/utils'
import { localBranchName } from '@/lib/workspace-data'
import { useWorkspace } from '@/lib/workspace-store'
import { DevelopmentBranchFields } from '@/components/editors/development-branch-fields'
import { fromDelivery } from '@/components/editors/link-draft'
import { Button } from '@/components/ui/button'
import { DialogBody, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { ErrorLine } from '@/components/ui/form-parts'

export function DeliveryBranchEditor({ requirementId, requirementRevision, delivery, currentBranch, directoryHint = '' }: {
  requirementId: number, requirementRevision?: number, delivery: Delivery, currentBranch?: string, directoryHint?: string,
}) {
  const fieldId = useId()
  const pending = useRef(false)
  const baseRevision = useRef(requirementRevision)
  const branchLabel = useRef<HTMLSpanElement>(null)
  const update = useWorkspace(state => state.updateDeliveryField)
  const projects = useWorkspace(state => state.data?.projects)
  const branchPrefix = projects?.find(p => p.id === delivery.projectId)?.branchPrefix ?? ''
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState(delivery.branch)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [labelClipped, setLabelClipped] = useState(false)
  const branch = localBranchName(draft)
  const savedBranch = localBranchName(delivery.branch)
  const bound = Boolean(savedBranch)
  const showBranchTooltip = bound && labelClipped
  const removing = bound && !branch

  useLayoutEffect(() => {
    const label = branchLabel.current
    if (!label) return
    const measure = () => setLabelClipped(label.scrollHeight > label.clientHeight || label.scrollWidth > label.clientWidth)
    const resize = new ResizeObserver(measure)
    resize.observe(label)
    measure()
    return () => resize.disconnect()
  }, [delivery.branch])

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(''), 2000)
    return () => window.clearTimeout(timer)
  }, [notice])

  async function save(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    if (pending.current || branch === savedBranch) return
    pending.current = true
    setBusy(true)
    setError('')
    try {
      await update(requirementId, delivery, 'branch', branch, baseRevision.current)
      setNotice(branch ? t('已保存') : t('已解除绑定'))
      setOpen(false)
    } catch (problem) {
      setError(readableError(problem))
    } finally {
      pending.current = false
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={next => {
      if (pending.current) return
      if (next) {
        baseRevision.current = requirementRevision
        setDraft(delivery.branch)
        setError('')
        setNotice('')
      }
      setOpen(next)
    }}>
      <DialogTrigger asChild>
        <Tooltip delay={400} isDisabled={!showBranchTooltip}>
          <Button type="button" variant="ghost" size="xs" aria-label={t('{0} {1} 的开发分支{2}', bound ? t('修改') : t('绑定'), delivery.projectName, directoryHint)}
            aria-description={[directoryHint ? delivery.path : '', delivery.branch].filter(Boolean).join('；') || undefined}
            className={cn(
              'h-auto min-h-6 max-w-[calc(100%+var(--spacing))] min-w-0 justify-start px-2 py-0.5 text-start whitespace-normal',
              bound
                ? '-ms-1'
                : 'border border-dashed border-border bg-surface/60 text-muted hover:border-foreground/30 hover:text-foreground',
            )}>
            {bound ? <GitBranch aria-hidden="true" className="mx-0 text-muted" /> : <Plus aria-hidden="true" className="mx-0" />}
            {bound ? (
              <span ref={branchLabel} className="line-clamp-2 min-w-0 font-mono wrap-anywhere">{delivery.branch}</span>
            ) : <span className="wrap-anywhere">{t('绑定分支')}</span>}
            {notice && <Check aria-hidden="true" className="mx-0 size-3 shrink-0 text-muted" />}
          </Button>
          {showBranchTooltip && <Tooltip.Content placement="top start" className="font-mono">{delivery.branch}</Tooltip.Content>}
        </Tooltip>
      </DialogTrigger>
      <span role="status" className="sr-only">{notice}</span>
      <DialogContent showCloseButton={!busy} onInteractOutside={event => event.preventDefault()}
        scroll="inside" className="sm:max-w-md">
        <DialogHeader className="text-left">
          <DialogTitle>{bound ? t('修改开发分支') : t('绑定开发分支')}</DialogTitle>
          <DialogDescription className="space-y-1 wrap-anywhere">
            <span className="block">{delivery.projectName} · {delivery.path}</span>
            <span className="block">{t('记录此需求预期使用的开发分支。')}</span>
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={save} className="flex min-h-0 flex-1 flex-col gap-3">
          <DialogBody className="space-y-3">
          <fieldset disabled={busy} className="min-w-0">
            <DevelopmentBranchFields id={fieldId} label={t('分支名称')}
              link={{ ...fromDelivery(delivery, branchPrefix), branch: draft, currentBranch: currentBranch ?? '' }}
              onChange={value => setDraft(value.branch)} />
          </fieldset>
          <ErrorLine message={error} />
          </DialogBody>
          <DialogFooter className="flex-row flex-wrap justify-end">
            <Button type="button" variant="outline" disabled={busy} onClick={() => setOpen(false)}>{t('取消')}</Button>
            <Button type="submit" variant={removing ? 'destructive' : 'default'} disabled={busy || branch === savedBranch} isPending={busy}>
              {removing ? t('解除绑定') : t('保存分支')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
