'use client'

import type { CSSProperties, ReactNode } from 'react'
import { t } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import styles from './floating-island-tray.module.scss'

export interface FloatingInspectorTrayProps {
  header?: ReactNode
  footer?: ReactNode
  children: ReactNode
  ariaLabel?: string
  className?: string
  bodyClassName?: string
  surfaceClassName?: string
}

export function FloatingInspectorTray({
  header,
  footer,
  children,
  ariaLabel,
  className,
  bodyClassName,
  surfaceClassName,
}: FloatingInspectorTrayProps) {
  return (
    <aside
      aria-label={ariaLabel ?? t('检视面板')}
      data-floating-inspector-tray=""
      className={cn(styles.tray, className)}
    >
      {header ? <div className={styles.trayHeader}>{header}</div> : null}
      <div className={cn(styles.traySurface, surfaceClassName)}>
        <div className={cn(styles.trayBody, bodyClassName)}>{children}</div>
      </div>
      {footer ? <div className={styles.trayFooter}>{footer}</div> : null}
    </aside>
  )
}

export interface FloatingIslandSplitProps {
  toolbar?: ReactNode
  table: ReactNode
  inspector?: ReactNode
  inspectorWidth?: number
  className?: string
  tableClassName?: string
  inspectorClassName?: string
}

export function FloatingIslandSplit({
  toolbar,
  table,
  inspector,
  inspectorWidth = 368,
  className,
  tableClassName,
  inspectorClassName,
}: FloatingIslandSplitProps) {
  const hasInspector = inspector !== undefined && inspector !== null && inspector !== false
  return (
    <div
      data-floating-island-split=""
      className={cn(styles.split, className)}
      style={{ '--inspector-w': `${inspectorWidth}px` } as CSSProperties}
    >
      {toolbar ? <div className={styles.toolbar}>{toolbar}</div> : null}
      <div className={styles.grid} data-has-inspector={hasInspector}>
        <div className={cn(styles.tablePane, tableClassName)}>{table}</div>
        {hasInspector ? (
          <div className={cn(styles.inspectorPane, inspectorClassName)}>{inspector}</div>
        ) : null}
      </div>
    </div>
  )
}
