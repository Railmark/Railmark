'use client'

import { AnimatePresence, MotionConfig, motion, useReducedMotion } from 'motion/react'
import type { ReactNode } from 'react'

export const WORKSPACE_EASE = [0.23, 1, 0.32, 1] as const

function isNativeHidden() {
  return typeof document !== 'undefined' && document.documentElement.hasAttribute('data-native-hidden')
}

export function WorkspaceMotionProvider({ children }: { children: ReactNode }) {
  return (
    <MotionConfig reducedMotion="user" transition={{ duration: 0.2, ease: WORKSPACE_EASE }}>
      {children}
    </MotionConfig>
  )
}

export function ViewTransition({
  transitionKey,
  className,
  children,
}: {
  transitionKey: string
  className?: string
  children: ReactNode
}) {
  const reduced = useReducedMotion()
  const hidden = isNativeHidden()
  if (hidden) return <div className={className}>{children}</div>
  return (
    <motion.div
      key={transitionKey}
      className={className}
      initial={reduced ? { opacity: 0 } : { opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: reduced ? 0.12 : 0.22, ease: WORKSPACE_EASE }}
    >
      {children}
    </motion.div>
  )
}

export function TabStage({
  tabKey,
  className,
  children,
}: {
  tabKey: string
  className?: string
  children: ReactNode
}) {
  const reduced = useReducedMotion()
  const hidden = isNativeHidden()
  if (hidden) return <div className={className}>{children}</div>
  return (
    <motion.div
      key={tabKey}
      className={className}
      initial={reduced ? { opacity: 0 } : { opacity: 0, y: 5 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: reduced ? 0.12 : 0.18, ease: WORKSPACE_EASE }}
    >
      {children}
    </motion.div>
  )
}

export function CollapsePanel({
  open,
  className,
  children,
}: {
  open: boolean
  className?: string
  children: ReactNode
}) {
  const reduced = useReducedMotion()
  return (
    <AnimatePresence initial={false}>
      {open && (
        <motion.div
          className={className}
          initial={reduced ? { opacity: 0 } : { height: 0, opacity: 0 }}
          animate={reduced ? { opacity: 1 } : { height: 'auto', opacity: 1 }}
          exit={reduced ? { opacity: 0 } : { height: 0, opacity: 0 }}
          transition={{ duration: reduced ? 0.12 : 0.2, ease: WORKSPACE_EASE }}
          style={{ overflow: 'hidden' }}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  )
}
