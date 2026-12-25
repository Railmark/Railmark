'use client'

import { t } from '@/lib/i18n'
import { ArrowLeft, Bot, Globe, Palette } from 'lucide-react'
import { useIsDesktopRuntime } from '@/lib/cloud/runtime'
import { AISettingsPage } from '@/components/automation/ai-settings-page'
import { BrowserSettingsPage } from '@/components/automation/browser-settings-page'
import { Button } from '@/components/ui/button'
import { TabStage } from '@/components/ui/view-transition'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { AppearanceSettingsPanel } from './appearance-settings-panel'
import { type SettingsSection, settingsHeadingId } from './use-ai-settings-route'

interface WorkspaceSettingsPageProps {
  section: SettingsSection
  onSection: (section: SettingsSection) => void
  onBack: () => void
  onError: (message: string) => void
}

const ALL_ITEMS: Array<{ id: SettingsSection, label: string, Icon: typeof Palette, desktopOnly?: boolean }> = [
  { id: 'appearance', get label() { return t('外观与主题') }, Icon: Palette },
  { id: 'ai', get label() { return t('AI 引擎与模型') }, Icon: Bot },
  { id: 'browser', get label() { return t('网页读取') }, Icon: Globe, desktopOnly: true },
]

export function WorkspaceSettingsPage({ section, onSection, onBack, onError }: WorkspaceSettingsPageProps) {
  const isDesktop = useIsDesktopRuntime()
  const showBrowser = isDesktop || section === 'browser'
  const navItems = ALL_ITEMS.filter(item => !item.desktopOnly || showBrowser)

  return (
    <section aria-labelledby={settingsHeadingId} className="@container rm-enter mx-auto w-full max-w-[68rem] space-y-4">
      <h1 id={settingsHeadingId} tabIndex={-1} className="sr-only">{t('工作区设置')}</h1>

      <div className="sticky top-0 z-10 flex flex-wrap items-center gap-3 bg-[var(--surface-canvas)] py-1">
        <Button type="button" variant="outline" size="xs" onClick={onBack} className="shrink-0 rounded-full px-3">
          <ArrowLeft aria-hidden="true" />{t('返回工作区')}
        </Button>
        <Tabs
          aria-label={t('设置分类')}
          value={section}
          onValueChange={next => onSection(next as SettingsSection)}
          className="min-w-0"
        >
          <TabsList className="inline-flex h-8 items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-lane)] p-0.5">
            {navItems.map(item => (
              <TabsTrigger
                key={item.id}
                value={item.id}
                className="h-7 rounded-full px-3 text-xs font-medium text-muted transition-[background-color,color] data-[selected=true]:bg-[var(--surface)] data-[selected=true]:text-foreground data-[selected=true]:shadow-xs aria-selected:bg-[var(--surface)] aria-selected:text-foreground focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--focus)]"
              >
                <item.Icon aria-hidden="true" className="size-3.5 shrink-0" />
                <span className="whitespace-nowrap">{item.label}</span>
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </div>

      <div className="min-w-0 rounded-[var(--rm-radius-xl)] border border-[var(--border-subtle)] bg-[var(--surface-lane)] p-4 sm:p-5">
        <TabStage tabKey={section}>
          {section === 'appearance' && <AppearanceSettingsPanel onError={onError} />}
          {section === 'ai' && <AISettingsPage embedded onBack={onBack} />}
          {section === 'browser' && <BrowserSettingsPage embedded onBack={onBack} />}
        </TabStage>
      </div>
    </section>
  )
}
