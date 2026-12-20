'use client'

import { t } from '../../../lib/i18n'
import { ArrowLeft, Bot, Globe, Palette } from 'lucide-react'
import { useIsDesktopRuntime } from '../../../lib/cloud/runtime'
import { cn } from '../../../lib/utils'
import { AISettingsPage } from '../../automation/ai-settings-page'
import { BrowserSettingsPage } from '../../automation/browser-settings-page'
import { Button } from '../../ui/button'
import { Tabs, TabsList, TabsTrigger } from '../../ui/tabs'
import { AppearanceSettingsPanel } from './appearance-settings-panel'
import { type SettingsSection, settingsHeadingId } from './use-ai-settings-route'

interface WorkspaceSettingsPageProps {
  section: SettingsSection
  onSection: (section: SettingsSection) => void
  onBack: () => void
  onError: (message: string) => void
}

const ALL_ITEMS: Array<{ id: SettingsSection, label: string, Icon: typeof Palette, desktopOnly?: boolean }> = [
  { id: 'appearance', label: t('外观与主题'), Icon: Palette },
  { id: 'ai', label: t('AI 引擎与模型'), Icon: Bot },
  { id: 'browser', label: t('网页读取'), Icon: Globe, desktopOnly: true },
]

export function WorkspaceSettingsPage({ section, onSection, onBack, onError }: WorkspaceSettingsPageProps) {
  const isDesktop = useIsDesktopRuntime()
  const showBrowser = isDesktop || section === 'browser'
  const navItems = ALL_ITEMS.filter(item => !item.desktopOnly || showBrowser)

  return (
    <section aria-labelledby={settingsHeadingId} className="@container rm-enter mx-auto w-full max-w-[62rem] space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-separator pb-3.5">
        <div className="min-w-0 space-y-1">
          <h1
            id={settingsHeadingId}
            tabIndex={-1}
            className="text-[length:var(--text-heading-page)] font-semibold tracking-tight text-foreground outline-none"
          >
            {t('工作区设置')}
          </h1>
          <p className="text-xs text-muted">
            {showBrowser ? t('统一管理工作区外观主题、AI 引擎与网页读取配置。') : t('统一管理工作区外观主题、AI 引擎配置。')}
          </p>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={onBack} className="shrink-0">
          <ArrowLeft aria-hidden="true" />{t('返回工作区')}
        </Button>
      </header>

      <div className="@min-[46rem]:hidden">
        <Tabs
          aria-label={t('设置分类')}
          value={section}
          onValueChange={next => onSection(next as SettingsSection)}
        >
          <TabsList className="w-full">
            {navItems.map(item => (
              <TabsTrigger key={item.id} value={item.id} className="flex-1 justify-center">
                <item.Icon aria-hidden="true" className="size-3.5" />
                <span>{item.label}</span>
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </div>

      <div className="grid grid-cols-1 items-start gap-6 @min-[46rem]:grid-cols-[11.5rem_minmax(0,1fr)]">
        <nav aria-label={t('设置导航')} className="hidden flex-col gap-1 @min-[46rem]:flex">
          {navItems.map(item => {
            const active = section === item.id
            return (
              <button
                key={item.id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => onSection(item.id)}
                className={cn(
                  'flex h-9 w-full items-center gap-2 rounded-lg px-2.5 text-start text-[12.5px] font-medium transition-[background-color,color,transform] duration-150 active:scale-[0.985] motion-reduce:transition-opacity motion-reduce:active:scale-none',
                  active
                    ? 'bg-accent-soft text-accent-soft-foreground'
                    : 'text-muted hover:bg-[var(--surface-row-hover)] hover:text-foreground',
                )}
              >
                <item.Icon aria-hidden="true" className="size-3.5 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            )
          })}
        </nav>

        <div className="min-w-0 rounded-[var(--rm-radius-xl)] border border-[var(--border-subtle)] bg-[var(--surface-lane)] p-4 sm:p-5">
          {section === 'appearance' && <AppearanceSettingsPanel onError={onError} />}
          {section === 'ai' && <AISettingsPage embedded onBack={onBack} />}
          {section === 'browser' && <BrowserSettingsPage embedded onBack={onBack} />}
        </div>
      </div>
    </section>
  )
}
