'use client'

import { t } from '@/lib/i18n'
import { Compass } from 'lucide-react'
import type { CSSProperties } from 'react'
import {
  BUSINESS_LINE_TONES,
  hashDirectionTone,
  normalizeDirectionName,
  UNASSIGNED_DIRECTION,
  useBusinessLines,
  type BusinessLineTone,
  type BusinessLineToneId,
} from '@/lib/business-lines'
import { Tip } from '@/components/ui/tip'
import { cn } from '@/lib/utils'

function useDirectionTone(direction: string, toneOverride?: BusinessLineToneId): BusinessLineTone {
  const catalogTone = useBusinessLines(state => {
    const clean = normalizeDirectionName(direction)
    return state.catalog.find(item => item.name === clean)?.tone
  })
  const clean = normalizeDirectionName(direction)
  const toneId = toneOverride ?? catalogTone ?? hashDirectionTone(clean)
  return BUSINESS_LINE_TONES[toneId]
}

export function DirectionDot({
  direction,
  toneId,
  className,
}: {
  direction: string
  toneId?: BusinessLineToneId
  className?: string
}) {
  const clean = normalizeDirectionName(direction)
  const tone = useDirectionTone(clean, toneId)
  if (!clean || clean === UNASSIGNED_DIRECTION) {
    return <span aria-hidden="true" className={cn('inline-block size-2 shrink-0 rounded-full bg-muted/55', className)} />
  }
  return (
    <span
      aria-hidden="true"
      style={{ backgroundColor: tone.dot }}
      className={cn('inline-block size-2 shrink-0 rounded-full', className)}
    />
  )
}

export function DirectionBadge({
  direction,
  toneId,
  count,
  active = false,
  subtle = false,
  interactive = false,
  disableTip = false,
  onClick,
  showEmpty = false,
  className,
}: {
  direction?: string
  toneId?: BusinessLineToneId
  count?: number
  active?: boolean
  subtle?: boolean
  interactive?: boolean
  disableTip?: boolean
  onClick?: () => void
  showEmpty?: boolean
  className?: string
}) {
  const clean = direction === UNASSIGNED_DIRECTION ? '' : normalizeDirectionName(direction)
  const tone = useDirectionTone(clean || 'default', toneId)

  if (!clean && !showEmpty) return null

  const label = clean || t('未归属业务线')
  const style = clean
    ? ({
        '--dir-dot': tone.dot,
        '--dir-bg': active ? tone.dot : tone.bg,
        '--dir-fg': active ? 'var(--accent-foreground)' : tone.fg,
        '--dir-border': active ? tone.dot : tone.border,
      } as CSSProperties)
    : undefined

  const content = (
    <>
      <span
        aria-hidden="true"
        style={clean ? { backgroundColor: active ? 'currentColor' : tone.dot } : undefined}
        className={cn('size-1.5 shrink-0 rounded-full', !clean && 'bg-muted/60')}
      />
      <span className="min-w-0 truncate">{label}</span>
      {count !== undefined && (
        <span className={cn('shrink-0 font-mono text-[10px] tabular-nums', active ? 'opacity-90' : 'opacity-75')}>
          {count}
        </span>
      )}
    </>
  )

  const baseClass = cn(
    subtle
      ? 'inline-flex max-w-full min-w-0 items-center gap-1.5 rounded px-1.5 text-[11px] font-normal leading-none transition-colors duration-150'
      : 'inline-flex max-w-full min-w-0 items-center gap-1 rounded-full border px-2 text-[11px] font-medium leading-none transition-[background-color,border-color,color,filter] duration-150',
    onClick ? (subtle ? 'h-5 cursor-pointer' : 'h-6 cursor-pointer') : 'h-5',
    subtle
      ? (clean ? 'text-muted hover:bg-[var(--surface-row-hover)] hover:text-foreground' : 'text-muted')
      : clean
        ? 'border-[var(--dir-border)] bg-[var(--dir-bg)] text-[var(--dir-fg)]'
        : 'border-dashed border-border bg-transparent text-muted',
    !subtle && (onClick || interactive) && clean && !active && 'hover:bg-[color-mix(in_oklab,var(--dir-dot)_20%,transparent)] hover:border-[color-mix(in_oklab,var(--dir-dot)_48%,transparent)] group-hover:bg-[color-mix(in_oklab,var(--dir-dot)_20%,transparent)] group-hover:border-[color-mix(in_oklab,var(--dir-dot)_48%,transparent)] group-data-[hovered=true]:bg-[color-mix(in_oklab,var(--dir-dot)_20%,transparent)] group-data-[hovered=true]:border-[color-mix(in_oklab,var(--dir-dot)_48%,transparent)]',
    !subtle && (onClick || interactive) && clean && active && 'hover:brightness-108 group-hover:brightness-108',
    !subtle && (onClick || interactive) && !clean && 'hover:bg-default/55 hover:text-foreground',
    className,
  )

  if (onClick) {
    const btn = (
      <button type="button" style={style} className={baseClass} onClick={event => {
        event.stopPropagation()
        onClick()
      }}>
        {content}
      </button>
    )
    return disableTip ? btn : <Tip content={t('业务线：{0}', label)}>{btn}</Tip>
  }

  const badge = (
    <span style={style} className={baseClass}>
      {content}
    </span>
  )
  return disableTip ? badge : <Tip content={t('业务线：{0}', label)}>{badge}</Tip>
}

export function DirectionDots({
  directions,
  max = 3,
  className,
}: {
  directions: Array<{ name: string, count?: number }>
  max?: number
  className?: string
}) {
  if (directions.length === 0) return null
  const visible = directions.slice(0, max)
  const extra = directions.length - visible.length
  const summary = directions
    .map(d => (d.count !== undefined ? `${d.name} (${d.count})` : d.name))
    .join('、')

  return (
    <Tip content={t('业务线：{0}', summary)}>
      <span
        className={cn('inline-flex shrink-0 items-center gap-1', className)}
        aria-label={t('关联业务线：{0}', summary)}
      >
        <span className="inline-flex items-center -space-x-0.5">
          {visible.map(item => (
            <DirectionDot key={item.name} direction={item.name} className="size-1.5 ring-1 ring-surface" />
          ))}
        </span>
        {extra > 0 && <span className="font-mono text-[11px] tabular-nums text-muted">+{extra}</span>}
      </span>
    </Tip>
  )
}

export function BusinessLineGlyph({ className }: { className?: string }) {
  return <Compass aria-hidden="true" className={cn('size-3.5 shrink-0', className)} />
}
