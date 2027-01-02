'use client'

import { t } from '@/lib/i18n'
import { usePlatform } from '@/lib/platform'
import { ChevronRight, Search, Settings, UserCheck } from 'lucide-react'
import { useRef } from 'react'
import type { ReactNode } from 'react'
import { Breadcrumbs } from '@heroui/react/breadcrumbs'
import { Button, buttonVariants } from '@/components/ui/button'
import { Kbd } from '@/components/ui/kbd'
import { SidebarTrigger } from '@/components/ui/sidebar'
import { useSidebar } from '@/components/ui/sidebar-provider'
import { OverflowTip, Tip } from '@/components/ui/tip'
import styles from './shell-topbar.module.scss'
import { settingsRoute, settingsTriggerId } from './use-ai-settings-route'
import { WorkspaceHeaderActionsTarget, WorkspaceHeaderTabsTarget, useWorkspaceHeaderRef } from './workspace-header-layout'

export function WorkspaceToolbar({
  messages, area, context, details, onHome, onContext, onSearch, loaded,
  settingsOpen, onSettings, onMyWork, myWorkSummary,
}: {
  messages?: ReactNode
  area?: string
  context?: string
  details: boolean
  onHome: () => void
  onContext?: () => void
  onSearch: () => void
  loaded: boolean
  settingsOpen: boolean
  onSettings: () => void
  onMyWork?: () => void
  myWorkSummary?: { active: boolean; pendingCount: number; openCount: number }
}) {
  const { chord } = usePlatform()
  const searchLabel = t('搜索或命令 ({0})', chord("K"))
  const { isMobile, state } = useSidebar()
  const expandByKey = useRef(false)
  const setHeaderRef = useWorkspaceHeaderRef()
  const showSidebarTrigger = isMobile || state === 'collapsed'
  const standaloneTitle = area === t('需求池') || area === t('本地项目')

  return (
    <header ref={setHeaderRef} className={styles.canvasHeader}>
      <div className="flex min-w-0 flex-1 items-center gap-2.5 overflow-hidden">
        {showSidebarTrigger && (
          <span className={isMobile ? 'inline-flex shrink-0 items-center gap-2' : styles.canvasExpandEnter}>
            <SidebarTrigger
              id="sidebar-expand-trigger"
              aria-label={isMobile ? t('打开导航菜单') : t('展开侧栏')}
              onKeyDown={!isMobile ? event => {
                if (event.key === 'Enter' || event.key === ' ') expandByKey.current = true
              } : undefined}
              onClick={!isMobile ? event => {
                if (expandByKey.current) {
                  expandByKey.current = false
                  requestAnimationFrame(() => document.getElementById('sidebar-collapse-trigger')?.focus({ preventScroll: true }))
                } else {
                  event.currentTarget.blur()
                }
              } : undefined}
            />
            {area && <span aria-hidden="true" className="mx-0.5 h-4 w-px shrink-0 self-center bg-foreground/20" />}
          </span>
        )}
        {!area && <span className="font-semibold select-none">Railmark</span>}
        {area && !context && !details && <span className={styles.areaTitle} aria-current="page" role={standaloneTitle ? 'heading' : undefined}
          aria-level={standaloneTitle ? 1 : undefined}>{area}</span>}
        {area && (context || details) && (
          <Breadcrumbs aria-label={t('当前位置')} className={`${styles.canvasBreadcrumbs} ${details && context ? styles.detailTrail : ''}`} separator={<ChevronRight aria-hidden="true" />}>
            <Breadcrumbs.Item id="area" onPress={onHome}>
              <OverflowTip as="span" className={styles.breadcrumbLabel} side="bottom" text={area} />
            </Breadcrumbs.Item>
            {context && <Breadcrumbs.Item id="context" onPress={onContext}>
              <OverflowTip as="span" className={styles.breadcrumbLabel} side="bottom" text={context} />
            </Breadcrumbs.Item>}
            {details && <Breadcrumbs.Item id="detail"><OverflowTip as="span" className={styles.breadcrumbLabel} side="bottom" text={t('需求详情')} /></Breadcrumbs.Item>}
          </Breadcrumbs>
        )}
        <WorkspaceHeaderTabsTarget />
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        <WorkspaceHeaderActionsTarget />
        {!isMobile && state === 'collapsed' && !settingsOpen && onMyWork && myWorkSummary && (
          <button
            type="button"
            onClick={onMyWork}
            aria-label={t('我的工作')}
            aria-current={myWorkSummary.active ? 'page' : undefined}
            data-active={myWorkSummary.active || undefined}
            className={styles.myWorkTopbarPill}
          >
            <UserCheck aria-hidden="true" className="size-3.5 shrink-0" />
            <span>{t('我的工作')}</span>
            {myWorkSummary.pendingCount > 0 ? (
              <span className={styles.myWorkTopbarBadge}>{t('{0} 待处理', myWorkSummary.pendingCount)}</span>
            ) : myWorkSummary.openCount > 0 ? (
              <span className={styles.myWorkTopbarCount}>{myWorkSummary.openCount}</span>
            ) : null}
          </button>
        )}
        <Tip content={t('搜索')} kbd={chord('K')} side="bottom" disabled={!loaded}>
          <Button type="button" variant="ghost" size="xs" disabled={!loaded} onClick={onSearch}
            aria-label={searchLabel}
            className={`${styles.searchTrigger} font-normal`}>
            <Search aria-hidden="true" className="size-3.5 shrink-0" />
            <span className={`${styles.searchText} hidden truncate text-xs sm:inline`}>{t('搜索')}</span>
            <Kbd className={`${styles.searchKbd} ms-auto hidden h-[18px] rounded-full px-1.5 text-[10.5px] leading-none sm:inline-flex`}>{chord('K')}</Kbd>
          </Button>
        </Tip>
        {messages}
        <SettingsLink id={settingsTriggerId} href={settingsRoute} label={t('工作区设置 ({0})', chord(','))} open={settingsOpen} onToggle={onSettings}>
          <Settings aria-hidden="true" />
        </SettingsLink>
      </div>
    </header>
  )
}

function SettingsLink({ id, href, label, open, onToggle, children }: {
  id: string
  href: string
  label: string
  open: boolean
  onToggle: () => void
  children: ReactNode
}) {
  return (
    <Tip content={label} side="bottom" disabled={open} className={styles.settingsHint}>
      <a id={id} href={href} aria-label={label} aria-current={open ? 'page' : undefined}
        className={buttonVariants({ variant: open ? 'secondary' : 'ghost', size: 'icon-sm' })}
        onClick={event => {
          if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
          event.preventDefault()
          onToggle()
        }}>{children}</a>
    </Tip>
  )
}
