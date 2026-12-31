import { ChevronRight } from 'lucide-react'
import { useEffect, useId, useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { SidebarGroup, SidebarGroupActions, SidebarGroupContent } from '@/components/ui/sidebar-items'
import styles from './sidebar.module.scss'

export function SidebarSection({ label, active, actions, children, collapsed = false }: {
  label: string
  active?: number | string
  actions?: ReactNode
  children: ReactNode
  collapsed?: boolean
}) {
  const id = useId()
  const [expanded, setExpanded] = useState(!collapsed || !!active)
  useEffect(() => {
    if (active) setExpanded(true)
  }, [active])

  return (
    <SidebarGroup className={styles.section} onDragEnter={() => setExpanded(true)}>
      <div className={`grid grid-cols-[minmax(0,1fr)_auto] items-center ${styles.sectionHeader}`}>
        <h2 className="flex min-w-0">
          <Button type="button" variant="ghost" size="sm" aria-expanded={expanded} aria-controls={id}
            className="w-full justify-between bg-transparent! px-2 text-xs font-medium text-muted hover:text-foreground"
            onClick={() => setExpanded(previous => !previous)}>
            <span className="truncate">{label}</span>
            <ChevronRight aria-hidden="true" className={`rm-chevron ${expanded ? 'rotate-90' : ''}`} />
          </Button>
        </h2>
        {actions && <SidebarGroupActions className="static">{actions}</SidebarGroupActions>}
      </div>
      <SidebarGroupContent id={id} hidden={!expanded}>
        {expanded && children}
      </SidebarGroupContent>
    </SidebarGroup>
  )
}
