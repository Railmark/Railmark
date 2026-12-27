'use client'

import { t } from '@/lib/i18n'
import { ArrowLeft, Bot, MessagesSquare, Palette } from 'lucide-react'
import { CollabSettingsPanel } from './collab-settings'
import { useIsDesktopRuntime } from '@/lib/cloud/runtime'
import { AISettingsPage } from '@/components/automation/ai-settings-page'
import { BrowserSettingsPage } from '@/components/automation/browser-settings-page'
import { Button } from '@/components/ui/button'
import { TabStage } from '@/components/ui/view-transition'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import board from '../dashboard/dashboard.module.scss'
import { AppearanceSettingsPanel } from './appearance-settings-panel'
import { type SettingsSection, settingsHeadingId } from './use-ai-settings-route'
import { useHasWorkspaceHeader, WorkspaceHeaderSlot } from './workspace-header-layout'

interface WorkspaceSettingsPageProps {
  section: SettingsSection
  onSection: (section: SettingsSection) => void
  onBack: () => void
  onError: (message: string) => void
}

type SettingsTab = 'appearance' | 'ai' | 'collab'

const NAV_ITEMS: Array<{ id: SettingsTab, label: string, Icon: typeof Palette }> = [
  { id: 'appearance', get label() { return t('外观与主题') }, Icon: Palette },
  { id: 'collab', get label() { return t('协作与通知') }, Icon: MessagesSquare },
  { id: 'ai', get label() { return t('AI 与网页读取') }, Icon: Bot },
]

export function WorkspaceSettingsPage({ section, onSection, onBack, onError }: WorkspaceSettingsPageProps) {
  const hasHeader = useHasWorkspaceHeader()
  const isDesktop = useIsDesktopRuntime()
  const activeTab: SettingsTab = section === 'browser' ? 'ai' : section
  const showBrowser = isDesktop || section === 'browser'

  const headerTabs = (
    <Tabs
      aria-label={t('设置分类')}
      value={activeTab}
      variant="secondary"
      className={board.views}
      onValueChange={next => onSection(next as SettingsSection)}
    >
      <TabsList className={board.tabs}>
        {NAV_ITEMS.map(item => (
          <TabsTrigger key={item.id} value={item.id} className={board.tab}>
            <span className={board.tabLabel}>{item.label}</span>
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  )

  const backButton = (
    <Button type="button" variant="outline" size="xs" onClick={onBack}
      className="shrink-0 rounded-full border-[var(--wb-border)] bg-[var(--wb-card)] px-3">
      <ArrowLeft aria-hidden="true" />{t('返回工作区')}
    </Button>
  )

  return (
    <section aria-labelledby={settingsHeadingId} className="@container rm-enter mx-auto w-full max-w-[64rem] space-y-4">
      <h1 id={settingsHeadingId} tabIndex={-1} className="sr-only">{t('工作区设置')}</h1>
      <WorkspaceHeaderSlot active={hasHeader} layer="settings" tabs={headerTabs} actions={backButton} />

      {!hasHeader && (
        <div className="sticky top-0 z-10 flex flex-wrap items-center gap-3 bg-[var(--wb-stage,var(--surface-canvas))] py-1">
          {backButton}
          <Tabs
            aria-label={t('设置分类')}
            value={activeTab}
            onValueChange={next => onSection(next as SettingsSection)}
            className="min-w-0"
          >
            <TabsList className="inline-flex h-8 items-center gap-1 rounded-full border border-[var(--wb-border,var(--border-subtle))] bg-[var(--wb-tray,var(--surface-lane))] p-0.5">
              {NAV_ITEMS.map(item => (
                <TabsTrigger
                  key={item.id}
                  value={item.id}
                  className="h-7 rounded-full px-3 text-xs font-medium text-muted transition-[background-color,color] data-[selected=true]:bg-[var(--wb-card,var(--surface))] data-[selected=true]:text-foreground data-[selected=true]:shadow-xs aria-selected:bg-[var(--wb-card,var(--surface))] aria-selected:text-foreground focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--focus)]"
                >
                  <item.Icon aria-hidden="true" className="size-3.5 shrink-0" />
                  <span className="whitespace-nowrap">{item.label}</span>
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        </div>
      )}

      <TabStage tabKey={activeTab}>
        {activeTab === 'appearance' ? (
          <AppearanceSettingsPanel onError={onError} />
        ) : activeTab === 'collab' ? (
          <CollabSettingsPanel />
        ) : (
          <div className="space-y-4">
            <AISettingsPage embedded onBack={onBack} />
            {showBrowser && <BrowserSettingsPage embedded onBack={onBack} />}
          </div>
        )}
      </TabStage>
    </section>
  )
}
