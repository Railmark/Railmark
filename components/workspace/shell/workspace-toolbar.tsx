'use client'

import { Bot, ChevronRight, Globe, Search } from 'lucide-react'
import type { ReactNode } from 'react'
import { Breadcrumbs } from '@heroui/react/breadcrumbs'
import { useIsDesktopRuntime } from '../../../lib/cloud/runtime'
import { Button, buttonVariants } from '../../ui/button'
import { Kbd } from '../../ui/kbd'
import { Separator } from '../../ui/separator'
import { SidebarTrigger } from '../../ui/sidebar'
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
  return (
    <header className={`${styles.toolbar} shrink-0`}>
      <div className="flex min-w-0 items-center gap-2 sm:gap-3">
        <span className="hidden font-semibold select-none min-[650px]:inline">Railmark</span>
        <SidebarTrigger aria-label="切换侧栏" />
        {area && (
          <>
            <Separator orientation="vertical" isDecorative className="h-4 self-center" />
            <Breadcrumbs aria-label="当前位置" className="min-w-0" separator={<ChevronRight aria-hidden="true" />}>
              <Breadcrumbs.Item id="area" onPress={context ? onHome : undefined}>{area}</Breadcrumbs.Item>
              {context && <Breadcrumbs.Item id="context" onPress={onContext}>{context}</Breadcrumbs.Item>}
              {details && <Breadcrumbs.Item id="detail">需求详情</Breadcrumbs.Item>}
            </Breadcrumbs>
          </>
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
