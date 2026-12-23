'use client'

import { Tooltip } from '@heroui/react/tooltip'
import { mergeProps, mergeRefs } from '@react-aria/utils'
import { cloneElement, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ComponentProps, HTMLAttributes, PointerEvent as ReactPointerEvent, ReactElement, ReactNode, Ref } from 'react'
import { cn } from '@/lib/utils'
import styles from './requirement-calendar.module.scss'

type Placement = ComponentProps<typeof Tooltip.Content>['placement']
type TriggerChildProps = HTMLAttributes<HTMLElement> & { ref?: Ref<HTMLElement>; [key: string]: unknown }

export function isCalendarElementTruncated(root: HTMLElement): boolean {
  const targets = root.querySelectorAll<HTMLElement>('[data-ellipsis]')
  for (const el of targets) {
    if (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1) return true
  }
  const hidden = root.querySelectorAll<HTMLElement>('[data-clipped-when-hidden]')
  for (const el of hidden) {
    if (getComputedStyle(el).display === 'none') return true
  }
  if (targets.length === 0) {
    return root.scrollWidth > root.clientWidth + 1 || root.scrollHeight > root.clientHeight + 1
  }
  const computed = getComputedStyle(root)
  if ((computed.overflowY === 'hidden' || computed.overflowY === 'clip') && root.scrollHeight > root.clientHeight + 1) {
    return true
  }
  if ((computed.overflowX === 'hidden' || computed.overflowX === 'clip') && root.scrollWidth > root.clientWidth + 1) {
    return true
  }
  return false
}

export function CalendarOverflowTooltip({
  content,
  children,
  placement = 'top',
  delay = 220,
  compact = false,
  excludeFromTabOrder,
  watchKey,
}: {
  content: ReactNode
  children: ReactElement
  placement?: Placement
  delay?: number
  compact?: boolean
  excludeFromTabOrder?: boolean
  watchKey?: unknown
}) {
  const rootRef = useRef<HTMLElement | null>(null)
  const actionHoveredRef = useRef(false)
  const [truncated, setTruncated] = useState(false)
  const [open, setOpen] = useState(false)
  const typedChild = children as ReactElement<TriggerChildProps>

  const measure = useCallback(() => {
    const root = rootRef.current
    if (!root) return false
    const next = isCalendarElementTruncated(root)
    setTruncated(next)
    if (!next) setOpen(false)
    return next
  }, [])

  useLayoutEffect(() => {
    const root = rootRef.current
    if (!root) return
    measure()
    const observer = new ResizeObserver(() => { measure() })
    observer.observe(root)
    for (const el of root.querySelectorAll<HTMLElement>('[data-ellipsis]')) observer.observe(el)
    let active = true
    void document.fonts?.ready?.then(() => { if (active) measure() })
    return () => { active = false; observer.disconnect() }
  }, [measure, watchKey])

  useEffect(() => {
    if (!excludeFromTabOrder) return
    const fcEvent = rootRef.current?.closest<HTMLElement>('.fc-event')
    if (!fcEvent) return
    const onFocusIn = (e: FocusEvent) => {
      if (e.target === fcEvent && fcEvent.matches(':focus-visible') && rootRef.current && isCalendarElementTruncated(rootRef.current)) {
        setTruncated(true)
        setOpen(true)
      }
    }
    const close = () => setOpen(false)
    const onKeyDown = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    fcEvent.addEventListener('focusin', onFocusIn)
    fcEvent.addEventListener('focusout', close)
    fcEvent.addEventListener('pointerdown', close)
    fcEvent.addEventListener('keydown', onKeyDown)
    return () => {
      fcEvent.removeEventListener('focusin', onFocusIn)
      fcEvent.removeEventListener('focusout', close)
      fcEvent.removeEventListener('pointerdown', close)
      fcEvent.removeEventListener('keydown', onKeyDown)
    }
  }, [excludeFromTabOrder])

  const handleOpenChange = useCallback((next: boolean) => {
    if (!next || actionHoveredRef.current || !rootRef.current) {
      setOpen(false)
      return
    }
    const clipped = isCalendarElementTruncated(rootRef.current)
    setTruncated(clipped)
    setOpen(clipped)
  }, [])

  const childProps = typedChild.props
  const isDomTag = typeof typedChild.type === 'string'
  const nativeInteractive = typedChild.type === 'button' || typedChild.type === 'a'
  const tabIndex = nativeInteractive
    ? (childProps.tabIndex ?? 0)
    : excludeFromTabOrder
      ? -1
      : truncated
        ? 0
        : undefined

  return (
    <Tooltip delay={delay} closeDelay={0} isOpen={open} onOpenChange={handleOpenChange}>
      {isDomTag ? (
        <Tooltip.Trigger
          render={domProps => {
            const { className: _cls, role: _role, tabIndex: _tab, ref: triggerRef, ...triggerEvents } = domProps
            const merged = mergeProps(
              triggerEvents,
              {
                onPointerOver: (e: ReactPointerEvent<HTMLElement>) => {
                  const overAction = Boolean((e.target as Element | null)?.closest?.('[data-cal-action]'))
                  actionHoveredRef.current = overAction
                  if (overAction) setOpen(false)
                },
                onPointerLeave: () => { actionHoveredRef.current = false },
              },
              childProps,
            )
            return cloneElement(typedChild, {
              ...merged,
              role: childProps.role,
              tabIndex,
              className: cn(childProps.className, !nativeInteractive && !excludeFromTabOrder && truncated && styles.tooltipFocusable),
              ref: mergeRefs(triggerRef as Ref<HTMLElement>, rootRef, childProps.ref),
            })
          }}
        />
      ) : (
        cloneElement(typedChild, { ref: mergeRefs(rootRef, childProps.ref) })
      )}
      <Tooltip.Content
        data-slot="tooltip-content"
        placement={placement}
        offset={6}
        containerPadding={12}
        className={cn(styles.calendarTooltip, compact && styles.calendarTooltipCompact)}
      >
        {content}
      </Tooltip.Content>
    </Tooltip>
  )
}

export function CalendarActionTooltip({ label, placement = 'top', delay = 300, children }: {
  label: ReactNode
  placement?: Placement
  delay?: number
  children: ReactElement
}) {
  const typedChild = children as ReactElement<TriggerChildProps>
  const childProps = typedChild.props
  return (
    <Tooltip delay={delay} closeDelay={0}>
      {typeof typedChild.type === 'string' ? (
        <Tooltip.Trigger
          render={domProps => {
            const { className: _cls, role: _role, tabIndex: _tab, ref: triggerRef, ...triggerEvents } = domProps
            return cloneElement(typedChild, {
              ...mergeProps(triggerEvents, childProps),
              role: childProps.role,
              tabIndex: childProps.tabIndex ?? 0,
              'data-cal-action': 'true',
              ref: mergeRefs(triggerRef as Ref<HTMLElement>, childProps.ref),
            })
          }}
        />
      ) : (
        cloneElement(typedChild, { 'data-cal-action': 'true' })
      )}
      <Tooltip.Content
        data-slot="tooltip-content"
        placement={placement}
        offset={6}
        containerPadding={12}
        className={cn(styles.calendarTooltip, styles.calendarTooltipCompact)}
      >
        {label}
      </Tooltip.Content>
    </Tooltip>
  )
}

export function CalendarTipCard({ eyebrow, badge, badgeTone, title, meta }: {
  eyebrow?: string
  badge?: string
  badgeTone?: string
  title: string
  meta?: string
}) {
  return (
    <div className={styles.tipBody}>
      {(eyebrow || badge) && (
        <div className={styles.tipEyebrow}>
          {eyebrow && <span className={styles.tipMono}>{eyebrow}</span>}
          {badge && <span className={styles.tipBadge} data-tone={badgeTone}>{badge}</span>}
        </div>
      )}
      <div className={styles.tipTitle}>{title}</div>
      {meta && <div className={styles.tipMeta}>{meta}</div>}
    </div>
  )
}
