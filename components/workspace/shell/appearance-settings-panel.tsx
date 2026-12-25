'use client'

import { t } from '@/lib/i18n'
import { useLocale } from '@/lib/i18n/use-locale'
import { AppIconSettings } from './app-icon-settings'
import { AppearanceChoices } from './appearance-choices'
import { ArchetypeSettings } from './archetype-settings'
import { LanguageSettings } from './language-settings'
import { ProfileSwitch } from './desktop-profiles'
import { Check, Monitor, Moon, Sun } from 'lucide-react'
import { useEffect, useState } from 'react'
import { isDesktopRuntime } from '@/lib/cloud/runtime'
import { Desk } from '@/lib/mygo'
import {
  THEME_COLLECTION,
  type ThemeDefinition,
  type ThemeId,
  type ThemePreference,
  applyThemeToDocument,
  normalizeAppearanceMode,
  readStoredThemePair,
  readThemePreference,
  saveThemePreference,
} from '@/lib/themes'
import { cn, readableError } from '@/lib/utils'
import { Card } from '@/components/ui/card'

type OptionId = 'system' | ThemeId
interface ThemeOption {
  id: OptionId
  title: string
  subtitle: string
  theme?: ThemeDefinition
}

function ThemePreviewThumb({ theme }: { theme: ThemeDefinition }) {
  const { canvas, surface, accent } = theme.swatches
  return (
    <div aria-hidden="true" className="flex h-14 w-full gap-2 overflow-hidden rounded-lg border border-border p-2"
      style={{ backgroundColor: canvas, color: `var(--rm-accent-${theme.polarity}, ${accent})` }}>
      <span className="flex w-1/5 flex-col gap-1 pt-1">
        <span className="h-1.5 rounded-xs bg-current opacity-40" />
        <span className="h-1.5 w-4/5 rounded-xs bg-current opacity-20" />
        <span className="h-1.5 rounded-xs bg-current opacity-20" />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <span className="flex items-center justify-between">
          <span className="h-1.5 w-2/5 rounded-xs bg-current opacity-60" />
          <span className="h-2.5 w-1/4 rounded-xs bg-current" />
        </span>
        <span className="flex flex-1 flex-col justify-center gap-1.5 rounded-sm border border-current/15 px-2"
          style={{ backgroundColor: surface }}>
          <span className="h-1 w-2/3 rounded-xs bg-current opacity-60" />
          <span className="h-1 w-1/2 rounded-xs bg-current opacity-25" />
        </span>
      </div>
    </div>
  )
}

export function AppearanceSettingsPanel({ onError }: { onError: (message: string) => void }) {
  useLocale()
  const themeOptions: ThemeOption[] = [
    { id: 'system', title: t('跟随系统'), subtitle: t('按系统外观切换上次选择的亮色和暗色主题') },
    ...THEME_COLLECTION.map(theme => ({ id: theme.id, title: theme.name, subtitle: theme.description, theme })),
  ]
  const [pref, setPref] = useState<ThemePreference>(() => readThemePreference())
  const [savingMode, setSavingMode] = useState<OptionId | null>(null)
  const current = pref.mode === 'system' ? 'system' : pref.mode === 'light' ? pref.lightThemeId : pref.darkThemeId

  useEffect(() => {
    let ignore = false
    if (!isDesktopRuntime()) {
      const saved = readThemePreference()
      setPref(saved)
      return
    }
    void Desk.appearance().then(value => {
      if (ignore) return
      const next: ThemePreference = {
        mode: normalizeAppearanceMode(value),
        ...readStoredThemePair(),
      }
      saveThemePreference(next)
      applyThemeToDocument(next)
      setPref(next)
    }).catch(error => {
      if (!ignore) onError(t('无法读取外观偏好：{0}', readableError(error)))
    })
    return () => { ignore = true }
  }, [onError])

  async function selectMode({ id, theme }: ThemeOption): Promise<void> {
    if (savingMode || current === id) return
    const mode = theme?.polarity ?? 'system'
    const next: ThemePreference = {
      mode,
      lightThemeId: theme?.polarity === 'light' ? theme.id : pref.lightThemeId,
      darkThemeId: theme?.polarity === 'dark' ? theme.id : pref.darkThemeId,
    }
    setSavingMode(id)
    onError('')
    try {
      if (isDesktopRuntime()) {
        await Desk.setAppearance(mode)
      }
      saveThemePreference(next)
      applyThemeToDocument(next)
      setPref(next)
    } catch (error) {
      onError(t('无法保存外观偏好：{0}', readableError(error)))
    } finally {
      setSavingMode(null)
    }
  }

  return (
    <section aria-labelledby="appearance-settings-heading" className="@container space-y-4">
      <h2 id="appearance-settings-heading" className="sr-only">{t('外观与主题')}</h2>

      <LanguageSettings onError={onError} />
      <AppIconSettings onError={onError} />
      <ArchetypeSettings onError={onError} />
      <AppearanceChoices onError={onError} />
      <div className="space-y-2">
        <h3 id="appearance-mode-heading" className="text-sm font-semibold">{t('基础主题')}</h3>
        <div role="radiogroup" aria-labelledby="appearance-mode-heading"
          className="grid grid-cols-2 gap-2 @min-[29rem]:grid-cols-3"
          onKeyDown={event => {
            if (savingMode !== null) return
            const delta = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1
              : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0
            if (!delta) return
            event.preventDefault()
            const index = themeOptions.findIndex(option => option.id === current)
            const next = themeOptions[(index + delta + themeOptions.length) % themeOptions.length]
            const group = event.currentTarget
            void selectMode(next)
            requestAnimationFrame(() => {
              group.querySelectorAll<HTMLButtonElement>('[role="radio"]')[themeOptions.indexOf(next)]?.focus()
            })
          }}>
        {themeOptions.map(option => {
          const selected = current === option.id
          const ModeIcon = !option.theme ? Monitor : option.theme.polarity === 'light' ? Sun : Moon
          return (
            <button
              key={option.id}
              type="button"
              role="radio"
              aria-checked={selected}
              tabIndex={selected ? 0 : -1}
              disabled={savingMode !== null}
              title={option.subtitle}
              onClick={() => void selectMode(option)}
              className={cn('group min-w-0 rounded-xl text-start', !option.theme && 'col-span-full')}
            >
              <Card
                variant="default"
                className={cn(
                  'h-full gap-2 rounded-xl border p-2.5 shadow-none transition-[border-color,background-color] duration-150',
                  !option.theme && 'flex-row items-center',
                  selected ? 'border-focus bg-surface' : 'border-border bg-surface hover:border-[var(--border-hover)] hover:bg-[var(--surface-card-hover)]',
                )}
              >
                {option.theme && <ThemePreviewThumb theme={option.theme} />}
                <div className={cn('flex items-center justify-between gap-2', !option.theme && 'flex-1')}>
                  <span className="flex min-w-0 items-center gap-1.5 text-[13px] font-semibold text-foreground">
                    <ModeIcon aria-hidden="true" className="size-3.5 shrink-0 text-muted" />
                    <span className="truncate">{option.title}</span>
                  </span>
                  {!option.theme && <span className="hidden flex-1 text-xs text-muted @min-[27rem]:inline">{option.subtitle}</span>}
                  {selected && (
                    <span className="inline-flex size-4.5 shrink-0 items-center justify-center rounded-full bg-accent text-accent-foreground">
                      <Check aria-hidden="true" className="size-2.5" />
                    </span>
                  )}
                </div>
              </Card>
            </button>
          )
        })}
        </div>
      </div>
      <div className="border-t border-separator pt-4">
        <ProfileSwitch />
      </div>
    </section>
  )
}
