import { appLocale, t } from '@/lib/i18n'
import { FieldError } from '@heroui/react/field-error'
import { TextField } from '@heroui/react/textfield'
import { Archive, Box, ClockAlert, PackageCheck, Pencil, Pin, PinOff, TextCursorInput, Trash2, Undo2 } from 'lucide-react'
import { useRef, useState } from 'react'
import type { Version } from '@/lib/mygo'
import { useWorkspace } from '@/lib/workspace-store'
import { cn, readableError } from '@/lib/utils'
import { ContextMenuContent, ContextMenuItem, ContextMenuSeparator } from '@/components/ui/context-menu'
import { Input } from '@/components/ui/input'
import { OverflowTip, Tip } from '@/components/ui/tip'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { dateLabel } from '../dashboard/dashboard-data'
import { DirectionDots } from '../shared/direction-badge'

export function SidebarVersionItem({ version, directions = [], canDrag, renaming, moveDisabled, onEdit, onDelete, onRename, onRenamed, onCancelRename, onPin, onMoveState }: {
  version: Version
  directions?: Array<{ name: string, count: number }>
  canDrag: boolean
  renaming: boolean
  moveDisabled?: boolean
  onEdit: () => void
  onDelete: (trigger: HTMLElement | null) => void
  onRename: () => void
  onRenamed: () => void
  onCancelRename: () => void
  onPin: (pinned: boolean) => void
  onMoveState: (state: string) => void
}) {
  const trigger = useRef<HTMLDivElement>(null)
  const afterClose = useRef<(() => void) | null>(null)
  const late = version.state === 'open' && version.health === 'off_track'
  const Icon = version.pinned ? Pin : version.state === 'released' ? Archive : late ? ClockAlert : Box

  const option = () => trigger.current?.closest<HTMLElement>('[role="option"]') ?? null

  return (
    <>
      <div ref={trigger} className={cn(
        'flex min-w-0 flex-1 items-center gap-2 outline-none',
        canDrag && !renaming && 'cursor-grab',
      )}>
        {renaming ? (
          <VersionNameEditor version={version} onSaved={onRenamed} onCancel={onCancelRename} />
        ) : (
          <>
            <Icon aria-hidden="true" className="size-3.5 shrink-0 text-muted" />
            <OverflowTip as="span" className="min-w-0 flex-1 tracking-tight" side="right" text={version.name} />
            {directions.length > 0 && <DirectionDots directions={directions} />}
            {version.state === 'open' && <ReleaseDate releaseDate={version.releaseDate} late={late} />}
          </>
        )}
      </div>
      <ContextMenuContent aria-label={t('版本 {0} 的操作', version.name)} className="text-sm data-[state=closed]:animate-none! motion-reduce:animate-none! [&_svg]:size-4"
        onCloseAutoFocus={event => {
          event.preventDefault()
          option()?.focus({ preventScroll: true })
          const action = afterClose.current
          afterClose.current = null
          action?.()
        }}>
        <ContextMenuItem textValue={t('重命名')} onSelect={() => { afterClose.current = onRename }}>
          <TextCursorInput aria-hidden="true" className="size-4" />{t('重命名')}
        </ContextMenuItem>
        <ContextMenuItem textValue={version.pinned ? t('取消置顶') : t('置顶')} onSelect={() => { afterClose.current = () => onPin(!version.pinned) }}>
          {version.pinned ? <PinOff aria-hidden="true" className="size-4" /> : <Pin aria-hidden="true" className="size-4" />}
          {version.pinned ? t('取消置顶') : t('置顶')}
        </ContextMenuItem>
        <ContextMenuItem textValue={version.state === 'released' ? t('移回进行中') : t('标记为已发布')} disabled={moveDisabled} onSelect={() => { afterClose.current = () => onMoveState(version.state === 'released' ? 'open' : 'released') }}>
          {version.state === 'released'
            ? <Undo2 aria-hidden="true" className="size-4" />
            : <PackageCheck aria-hidden="true" className="size-4" />}
          {version.state === 'released' ? t('移回进行中') : t('标记为已发布')}
        </ContextMenuItem>
        <ContextMenuItem textValue={t('编辑版本')} onSelect={() => { afterClose.current = onEdit }}>
          <Pencil aria-hidden="true" className="size-4" />{t('编辑版本')}
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem textValue={t('删除版本')} variant="destructive" onSelect={() => { afterClose.current = () => onDelete(option()) }}>
          <Trash2 aria-hidden="true" className="size-4" />{t('删除版本')}
        </ContextMenuItem>
      </ContextMenuContent>
    </>
  )
}

function ReleaseDate({ releaseDate, late }: { releaseDate: string, late: boolean }) {
  const label = !releaseDate && appLocale === 'en-US' ? t('待定') : dateLabel(releaseDate)
  const base = '-mx-1 inline-flex h-[18px] w-10 shrink-0 items-center justify-center rounded-full text-[11px] font-medium tabular-nums'
  if (!late) {
    return <Tip content={releaseDate || t('未排期')} side="right"><span className={cn(base, 'text-muted')}>
      {label}
    </span></Tip>
  }

  const description = releaseDate ? t('延期 · 原定 {0}', releaseDate) : t('延期 · 未定发布日期')
  return (
    <Tooltip delayDuration={220}>
      <TooltipTrigger asChild>
        <span tabIndex={-1} className={cn(base, 'bg-danger-soft text-danger-soft-foreground')}>
          <span className="sr-only">{description}</span>
          <span aria-hidden="true">{label}</span>
        </span>
      </TooltipTrigger>
      <TooltipContent side="right" sideOffset={8} className="text-xs">{description}</TooltipContent>
    </Tooltip>
  )
}

function VersionNameEditor({ version, onSaved, onCancel }: {
  version: Version
  onSaved: () => void
  onCancel: () => void
}) {
  const saveVersion = useWorkspace(state => state.saveVersion)
  const [basePlanRev] = useState(() => useWorkspace.getState().data?.planning?.revision)
  const [name, setName] = useState(version.name)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const skipBlur = useRef(false)
  const closed = useRef(false)

  async function commit(): Promise<void> {
    const next = name.trim()
    if (!next) {
      setError(t('请填写版本名称'))
      return
    }
    if (next === version.name) {
      closed.current = true
      onSaved()
      return
    }
    if (busy) return
    setBusy(true)
    try {
      await saveVersion({ ...version, name: next }, basePlanRev)
      setError('')
      closed.current = true
      onSaved()
    } catch (error) {
      setError(readableError(error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <TextField aria-label={t('版本名称')} value={name} isInvalid={!!error} isDisabled={busy} variant="secondary"
      className="min-w-0 flex-1" onChange={value => { setName(value); setError('') }}
      onKeyDown={event => {
        if (event.key === 'Enter') {
          event.preventDefault()
          void commit()
        }
        if (event.key === 'Escape') {
          event.preventDefault()
          skipBlur.current = true
          closed.current = true
          onCancel()
        }
      }}
      onBlur={() => { if (closed.current || skipBlur.current) { skipBlur.current = false; return } void commit() }}>
      <Input autoFocus fullWidth className={cn('font-mono')}
        onPointerDown={event => event.stopPropagation()} onClick={event => event.stopPropagation()} />
      <FieldError className="text-xs">{error}</FieldError>
    </TextField>
  )
}
