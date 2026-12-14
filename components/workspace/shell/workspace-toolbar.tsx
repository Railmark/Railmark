'use client'

import { Bot, ChevronRight, Globe, Search } from 'lucide-react'
import type { ReactNode } from 'react'
import { Breadcrumbs } from '@heroui/react/breadcrumbs'
import { useIsDesktopRuntime } from '../../../lib/cloud/runtime'
import { Button, buttonVariants } from '../../ui/button'
import { Kbd } from '../../ui/kbd'
import { Separator } from '../../ui/separator'
import { SidebarTrigger } from '../../ui/sidebar'
import { useSidebar } from '../../ui/sidebar-provider'
import { Tooltip, TooltipContent, TooltipTrigger } from '../../ui/tooltip'
import { AppearancePicker } from './appearance-picker'
import styles from './shell.module.scss'
import { aiSettingsRoute, aiSettingsTriggerId, browserSettingsRoute, browserSettingsTriggerId } from './use-ai-settings-route'

export function WorkspaceToolbar({
  area, context, details, onHome, onContext, onSearch, loaded, onActionError,
  aiSettingsOpen, onAISettings, browserSettingsOpen, onBrowserSettings,
}: {
  area?: string
  context?: string
  details: boolean
  onHome: () => void
  onContext?: () => void
  onSearch: () => void
  loaded: boolean
  onActionError: (message: string) => void
  aiSettingsOpen: boolean
  onAISettings: () => void
  browserSettingsOpen: boolean
  onBrowserSettings: () => void
}) {
  const isDesktop = useIsDesktopRuntime()
  const { isMobile, state } = useSidebar()
  const showSidebarTrigger = isMobile || state === 'collapsed'

  return (
    <header className={styles.canvasHeader}>
      <div className="flex min-w-0 items-center gap-2 sm:gap-2.5">
        {showSidebarTrigger && (
          <span className={isMobile ? 'inline-flex items-center gap-2' : styles.canvasExpandEnter}>
            <SidebarTrigger
              id="sidebar-expand-trigger"
              aria-label={isMobile ? '打开导航菜单' : '展开侧栏'}
              onClick={!isMobile ? () => {
                requestAnimationFrame(() => document.getElementById('sidebar-collapse-trigger')?.focus({ preventScroll: true }))
              } : undefined}
            />
            {area && <Separator orientation="vertical" isDecorative className="h-4 self-center" />}
          </span>
        )}
        {!area && <span className="font-semibold select-none">Railmark</span>}
        {area && (
          <Breadcrumbs aria-label="当前位置" className={`min-w-0 ${styles.canvasBreadcrumbs}`} separator={<ChevronRight aria-hidden="true" />}>
            <Breadcrumbs.Item id="area" onPress={context ? onHome : undefined}>{area}</Breadcrumbs.Item>
            {context && <Breadcrumbs.Item id="context" onPress={onContext}>{context}</Breadcrumbs.Item>}
            {details && <Breadcrumbs.Item id="detail">需求详情</Breadcrumbs.Item>}
          </Breadcrumbs>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        <Button type="button" variant="outline" size="xs" disabled={!loaded} onClick={onSearch}
          aria-label="搜索或命令 (⌘K)" title="搜索或命令 (⌘K)"
          className={`${styles.searchTrigger} gap-1.5 px-2 font-normal`}>
          <Search aria-hidden="true" className="size-3.5 shrink-0" />
          <span className="hidden sm:inline">搜索或命令</span>
          <Kbd className="hidden text-[11px] sm:inline-flex">⌘K</Kbd>
        </Button>
        {isDesktop && (
          <>
            <SettingsLink id={browserSettingsTriggerId} href={browserSettingsRoute} label="网页读取" open={browserSettingsOpen}
              onOpen={onBrowserSettings}><Globe aria-hidden="true" /></SettingsLink>
            <SettingsLink id={aiSettingsTriggerId} href={aiSettingsRoute} label="AI 设置" open={aiSettingsOpen}
              onOpen={onAISettings}><Bot aria-hidden="true" /></SettingsLink>
          </>
        )}
        <AppearancePicker loaded={loaded} onError={onActionError} />
      </div>
    </header>
  )
}

function SettingsLink({ id, href, label, open, onOpen, children }: {
  id: string
  href: string
  label: string
  open: boolean
  onOpen: () => void
  children: ReactNode
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <a id={id} href={href} aria-label={label} aria-current={open ? 'page' : undefined}
          className={buttonVariants({ variant: open ? 'secondary' : 'ghost', size: 'icon-sm' })} onClick={event => {
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
            event.preventDefault()
            onOpen()
          }}>{children}</a>
      </TooltipTrigger>
      <TooltipContent side="bottom">{label}</TooltipContent>
    </Tooltip>
  )
}
