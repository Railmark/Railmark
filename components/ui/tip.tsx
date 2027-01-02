'use client'

import { cloneElement, useCallback, useEffect, useRef, useState, type HTMLAttributes, type ReactElement, type ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { Kbd } from './kbd'
import { Tooltip, TooltipContent, TooltipTrigger } from './tooltip'
import styles from './tip.module.scss'

export const DISMISS_TIPS_EVENT = 'railmark:dismiss-tips'

const WARM_WINDOW_MS = 350
let lastClosedAt = 0

const resolveWarmDelay = (preferred: number) => (Date.now() - lastClosedAt < WARM_WINDOW_MS ? 0 : preferred)
const recordTipClose = () => { lastClosedAt = Date.now() }

export function dismissAllTips(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(DISMISS_TIPS_EVENT))
}

function isBlockedTrigger(el: HTMLElement | null): boolean {
  if (!el || !el.isConnected) return false
  if (el.closest('[inert]')) return true
  return el.getClientRects().length === 0
}

function useGlobalTipDismiss(open: boolean, dismissed: boolean, dismiss: () => void): void {
  useEffect(() => {
    if (dismissed) return
    window.addEventListener(DISMISS_TIPS_EVENT, dismiss)
    return () => {
      window.removeEventListener(DISMISS_TIPS_EVENT, dismiss)
    }
  }, [dismissed, dismiss])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' || event.key === 'Enter' || event.key === ' ') dismiss()
    }
    const onVisibility = () => { if (document.hidden) dismiss() }
    document.addEventListener('pointerdown', dismiss, true)
    document.addEventListener('click', dismiss, true)
    document.addEventListener('keydown', onKeyDown, true)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      document.removeEventListener('pointerdown', dismiss, true)
      document.removeEventListener('click', dismiss, true)
      document.removeEventListener('keydown', onKeyDown, true)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [open, dismiss])
}

export interface TipProps {
  content?: ReactNode
  kbd?: string
  side?: 'top' | 'bottom' | 'left' | 'right'
  align?: 'start' | 'center' | 'end'
  delay?: number
  disabled?: boolean
  className?: string
  children: ReactElement
}

export function Tip({ content, kbd, side = 'top', align = 'center', delay = 420, disabled = false, className, children }: TipProps): ReactElement {
  const triggerElRef = useRef<HTMLElement | null>(null)
  const [open, setOpen] = useState(false)
  const [dismissed, setDismissed] = useState(true)
  const [warmDelay, setWarmDelay] = useState(delay)
  const close = useCallback(() => { setOpen(false); recordTipClose() }, [])
  const dismiss = useCallback(() => { setOpen(false); setDismissed(true); recordTipClose() }, [])
  useGlobalTipDismiss(open, dismissed, dismiss)
  useEffect(() => { if (disabled || !content) dismiss() }, [disabled, content, dismiss])

  const handleOpenChange = useCallback((next: boolean) => {
    if (!next) return close()
    if (disabled || !content || isBlockedTrigger(triggerElRef.current)) return
    setWarmDelay(resolveWarmDelay(delay))
    setDismissed(false)
    setOpen(true)
  }, [disabled, content, delay, close])

  if (!content || disabled) return children
  const childProps = children.props as Record<string, unknown>
  const captureTrigger = (event: unknown) => {
    const target = (event as { currentTarget?: EventTarget | null } | null)?.currentTarget
    if (target instanceof HTMLElement) triggerElRef.current = target
  }
  const trigger = cloneElement(children, {
    onPointerEnter: (event: unknown) => {
      captureTrigger(event)
      setWarmDelay(resolveWarmDelay(delay))
      if (typeof childProps.onPointerEnter === 'function') (childProps.onPointerEnter as (e: unknown) => void)(event)
    },
    onFocus: (event: unknown) => {
      captureTrigger(event)
      setWarmDelay(resolveWarmDelay(delay))
      if (typeof childProps.onFocus === 'function') (childProps.onFocus as (e: unknown) => void)(event)
    },
    onClick: (event: unknown) => {
      captureTrigger(event)
      if (open || !dismissed) dismiss()
      if (typeof childProps.onClick === 'function') (childProps.onClick as (e: unknown) => void)(event)
    },
  } as Partial<unknown>)

  return (
    <Tooltip isOpen={open} onOpenChange={handleOpenChange} delayDuration={warmDelay} closeDelay={0}>
      <TooltipTrigger asChild>{trigger}</TooltipTrigger>
      {!dismissed && (
        <TooltipContent showArrow={false} side={side} align={align} sideOffset={6} collisionPadding={12} className={cn(styles.bubble, className)}>
          {kbd ? <span className={styles.row}><span>{content}</span><Kbd className={styles.kbd}>{kbd}</Kbd></span> : content}
        </TooltipContent>
      )}
    </Tooltip>
  )
}

export interface OverflowTipProps extends Omit<HTMLAttributes<HTMLElement>, 'title'> {
  text?: string | null
  as?: 'span' | 'div' | 'p' | 'strong' | 'h2' | 'h3' | 'h4' | 'code' | 'time' | 'label' | 'i'
  side?: 'top' | 'bottom' | 'left' | 'right'
  align?: 'start' | 'center' | 'end'
  delay?: number
  lines?: number
  children?: ReactNode
}

function isElementTruncated(el: HTMLElement | null): boolean {
  return Boolean(el && (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1))
}

export function OverflowTip({
  text, as = 'span', side = 'top', align = 'center', delay = 260, lines,
  className, style, children, onPointerEnter, onFocus, onClick, ...props
}: OverflowTipProps): ReactElement {
  const ref = useRef<HTMLElement | null>(null)
  const [open, setOpen] = useState(false)
  const [dismissed, setDismissed] = useState(true)
  const [warmDelay, setWarmDelay] = useState(delay)
  const label = text ?? (typeof children === 'string' ? children : undefined)
  const close = useCallback(() => { setOpen(false); recordTipClose() }, [])
  const dismiss = useCallback(() => { setOpen(false); setDismissed(true); recordTipClose() }, [])
  useGlobalTipDismiss(open, dismissed, dismiss)

  const checkOpen = useCallback(() => {
    if (!label || isBlockedTrigger(ref.current) || !isElementTruncated(ref.current)) { setOpen(false); return false }
    setWarmDelay(resolveWarmDelay(delay))
    return true
  }, [label, delay])

  const handleOpenChange = useCallback((next: boolean) => {
    if (!next) return close()
    if (checkOpen()) {
      setDismissed(false)
      setOpen(true)
    }
  }, [checkOpen, close])

  const clampStyle = lines && lines > 1
    ? { display: '-webkit-box', WebkitBoxOrient: 'vertical' as const, WebkitLineClamp: lines, overflow: 'hidden', ...style }
    : style

  const Tag = as
  const node = (
    <Tag
      ref={ref as never}
      className={cn(!lines && !className?.includes('line-clamp-') && 'truncate', className)}
      style={clampStyle}
      onPointerEnter={event => { checkOpen(); onPointerEnter?.(event) }}
      onFocus={event => { checkOpen(); onFocus?.(event) }}
      onClick={event => { if (open || !dismissed) dismiss(); onClick?.(event) }}
      {...props}
    >
      {children ?? text}
    </Tag>
  )

  if (!label) return node
  return (
    <Tooltip isOpen={open} onOpenChange={handleOpenChange} delayDuration={warmDelay} closeDelay={0}>
      <TooltipTrigger asChild>{node}</TooltipTrigger>
      {!dismissed && (
        <TooltipContent showArrow={false} side={side} align={align} sideOffset={6} collisionPadding={12} className={styles.bubble}>
          {label}
        </TooltipContent>
      )}
    </Tooltip>
  )
}
