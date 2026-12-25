'use client'
import { Tooltip as HeroTooltip } from '@heroui/react/tooltip'
import { mergeProps, mergeRefs } from '@react-aria/utils'
import { cloneElement, isValidElement } from 'react'
import type { ComponentProps, HTMLAttributes, ReactElement, ReactNode, Ref } from 'react'

type TriggerChildProps = HTMLAttributes<HTMLElement> & { ref?: Ref<HTMLElement>; [key: string]: unknown }

export function TooltipProvider({ children }: { children: ReactNode, delayDuration?: number }) { return children }
export function Tooltip({ delayDuration, closeDelay = 0, disableHoverableContent, ...props }: ComponentProps<typeof HeroTooltip> & {
  delayDuration?: number, disableHoverableContent?: boolean,
}) {
  return <HeroTooltip delay={delayDuration} closeDelay={closeDelay} {...props} />
}
export function TooltipTrigger({ asChild, children, ...props }: ComponentProps<'div'> & { asChild?: boolean }) {
  if (asChild && isValidElement(children)) {
    if (typeof children.type === 'string') {
      const typedChild = children as ReactElement<TriggerChildProps>
      const childProps = typedChild.props
      const nativeInteractive = typedChild.type === 'button' || typedChild.type === 'a'
      return (
        <HeroTooltip.Trigger
          render={domProps => {
            const { className: _cls, role: _role, tabIndex: triggerTabIndex, 'data-slot': _slot, ref: triggerRef, ...triggerEvents } = domProps as Record<string, unknown>
            const merged = mergeProps(triggerEvents, props, childProps)
            return cloneElement(typedChild, {
              ...merged,
              role: childProps.role,
              tabIndex: childProps.tabIndex ?? (nativeInteractive ? undefined : triggerTabIndex as number | undefined),
              ref: mergeRefs(triggerRef as Ref<HTMLElement>, childProps.ref),
            })
          }}
        />
      )
    }
    // Non-intrinsic triggers (HeroUI <Button>, <ContextMenuTrigger>, etc.) consume FocusableContext directly.
    return children
  }
  return <HeroTooltip.Trigger {...props}>{children}</HeroTooltip.Trigger>
}
export function TooltipContent({ side = 'top', align = 'center', sideOffset, collisionPadding, ...props }:
  ComponentProps<typeof HeroTooltip.Content> & { side?: 'top' | 'bottom' | 'left' | 'right', align?: 'start' | 'end' | 'center',
    sideOffset?: number, collisionPadding?: number,
  }) {
  return <HeroTooltip.Content placement={(side === 'left' || side === 'right' || align === 'center') ? side : `${side} ${align}`}
    offset={sideOffset} containerPadding={collisionPadding} {...props} />
}
