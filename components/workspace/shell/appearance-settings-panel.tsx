'use client'

import { Check, Monitor, Moon, Sun } from 'lucide-react'
import { useEffect, useState } from 'react'
import { isDesktopRuntime, useIsDesktopRuntime } from '@/lib/cloud/runtime'
import { t } from '@/lib/i18n'
import { useLocale } from '@/lib/i18n/use-locale'
import { Desk } from '@/lib/mygo'
import {
  type ThemeDefinition,
  type ThemeId,
  type ThemePreference,
  applyThemeToDocument,
  getThemesByPolarity,
  normalizeAppearanceMode,
  readStoredThemePair,
  readThemePreference,
  saveThemePreference,
} from '@/lib/themes'
import { Tip } from '@/components/ui/tip'
import { Button } from '@/components/ui/button'
import { useColdStartStore } from '@/lib/onboarding/cold-start-store'
import { cn, readableError } from '@/lib/utils'
import { AppIconSettings } from './app-icon-settings'
import { AppearanceChoices } from './appearance-choices'
import { ProfileSwitch } from './desktop-profiles'
import { LanguageSettings } from './language-settings'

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
    <div
      aria-hidden="true"
      className="flex h-13 w-full gap-1.5 overflow-hidden rounded-lg border border-black/10 p-1.5 dark:border-white/10"
      style={{ backgroundColor: canvas, color: `var(--rm-accent-${theme.polarity}, ${accent})` }}
    >
      <span className="flex w-[22%] flex-col gap-1 rounded-[5px] bg-current/8 p-1">
        <span className="h-1 rounded-xs bg-current opacity-50" />
        <span className="h-1 w-4/5 rounded-xs bg-current opacity-25" />
        <span className="h-1 w-3/5 rounded-xs bg-current opacity-20" />
      </span>
      <span
        className="flex min-w-0 flex-1 flex-col justify-between rounded-[6px] border border-current/12 p-1.5"
        style={{ backgroundColor: surface }}
      >
        <span className="flex items-center justify-between gap-1">
          <span className="h-1 w-2/5 rounded-xs bg-current opacity-60" />
          <span className="h-2 w-1/4 rounded-full bg-current" />
        </span>
        <span className="flex flex-col gap-1">
          <span className="h-1 w-3/4 rounded-xs bg-current opacity-35" />
          <span className="h-1 w-1/2 rounded-xs bg-current opacity-20" />
        </span>
      </span>
    </div>
  )
}

export function AppearanceSettingsPanel({ onError }: { onError: (message: string) => void }) {
  useLocale()
  const isDesktop = useIsDesktopRuntime()
  const lightThemes = getThemesByPolarity('light')
  const darkThemes = getThemesByPolarity('dark')
  const themeOptions: ThemeOption[] = [
    { id: 'system', title: t('跟随系统'), subtitle: t('按系统外观切换上次选择的亮色和暗色主题') },
    ...lightThemes.map(theme => ({ id: theme.id, title: theme.name, subtitle: theme.description, theme })),
    ...darkThemes.map(theme => ({ id: theme.id, title: theme.name, subtitle: theme.description, theme })),
  ]
  const [pref, setPref] = useState<ThemePreference>(() => readThemePreference())
  const [savingMode, setSavingMode] = useState<OptionId | null>(null)
  const [guideRestored, setGuideRestored] = useState(false)
  const restoreOnboarding = useColdStartStore(s => s.restore)
  const current = pref.mode === 'system' ? 'system' : pref.mode === 'light' ? pref.lightThemeId : pref.darkThemeId

  useEffect(() => {
    let ignore = false
    if (!isDesktopRuntime()) {
      setPref(readThemePreference())
      return
    }
    void Desk.appearance().then(value => {
      if (ignore) return
      const next: ThemePreference = { mode: normalizeAppearanceMode(value), ...readStoredThemePair() }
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
      if (isDesktopRuntime()) await Desk.setAppearance(mode)
      saveThemePreference(next)
      applyThemeToDocument(next)
      setPref(next)
    } catch (error) {
      onError(t('无法保存外观偏好：{0}', readableError(error)))
    } finally {
      setSavingMode(null)
    }
  }

  function renderThemeCard(theme: ThemeDefinition) {
    const selected = current === theme.id
    const paired = current === 'system' && (theme.polarity === 'light' ? pref.lightThemeId === theme.id : pref.darkThemeId === theme.id)
    const option: ThemeOption = { id: theme.id, title: theme.name, subtitle: theme.description, theme }
    return (
      <Tip key={theme.id} content={theme.description}>
        <button
          type="button"
          role="radio"
          aria-label={theme.name}
          aria-checked={selected}
          tabIndex={selected ? 0 : -1}
          disabled={savingMode !== null}
          onClick={() => void selectMode(option)}
        className={cn(
          'group flex min-w-0 flex-col gap-2 rounded-[14px] border p-2 text-start transition-[border-color,background-color,box-shadow] duration-150 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--focus)]',
          selected
            ? 'border-[var(--focus)] bg-[var(--accent-soft)]/45 ring-1 ring-[var(--focus)]/35'
            : paired
              ? 'border-[var(--accent)]/45 bg-[var(--wb-card,var(--surface))] ring-1 ring-[var(--accent)]/20 hover:border-[var(--border-hover)]'
              : 'border-[var(--wb-border,var(--border-subtle))] bg-[var(--wb-card,var(--surface))] hover:border-[var(--border-hover)] hover:bg-[var(--surface-card-hover)]',
        )}
      >
        <ThemePreviewThumb theme={theme} />
        <div className="flex min-w-0 items-center justify-between gap-1.5 px-0.5">
          <span className="truncate text-xs font-semibold text-foreground">{theme.name}</span>
          {selected ? (
            <span className="inline-flex size-4 shrink-0 items-center justify-center rounded-full bg-accent text-accent-foreground">
              <Check aria-hidden="true" className="size-2.5" />
            </span>
          ) : paired ? (
            <span className="shrink-0 whitespace-nowrap rounded-full bg-[var(--accent-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--accent-soft-foreground)]">
              {t(theme.polarity === 'light' ? '日间配对' : '夜间配对')}
            </span>
          ) : null}
        </div>
      </button>
      </Tip>
    )
  }

  return (
    <section aria-labelledby="appearance-settings-heading" className="@container space-y-4">
      <h2 id="appearance-settings-heading" className="sr-only">{t('外观与主题')}</h2>

      <div
        role="radiogroup"
        aria-labelledby="appearance-mode-heading"
        className="space-y-3.5 rounded-[18px] border border-[var(--wb-border,var(--border-subtle))] bg-[var(--wb-shell,var(--surface))] p-4"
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
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0 space-y-0.5">
            <h3 id="appearance-mode-heading" className="text-sm font-semibold">{t('基础主题')}</h3>
            <p className="text-xs text-muted">{t('可固定单一主题，或开启跟随系统分别配对日间与夜间主题')}</p>
          </div>
          <Tip content={t('按系统外观切换上次选择的亮色和暗色主题')}>
            <button
              type="button"
              role="radio"
              aria-label={t('跟随系统')}
              aria-checked={current === 'system'}
              tabIndex={current === 'system' ? 0 : -1}
              disabled={savingMode !== null}
              onClick={() => void selectMode(themeOptions[0]!)}
              className={cn(
                'inline-flex h-7.5 shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-medium whitespace-nowrap transition-[border-color,background-color,color] duration-150 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--focus)]',
                current === 'system'
                  ? 'border-[var(--focus)] bg-[var(--accent-soft)] text-[var(--accent-soft-foreground)]'
                  : 'border-[var(--wb-border,var(--border-subtle))] bg-[var(--wb-card,var(--surface))] text-muted hover:border-[var(--border-hover)] hover:text-foreground',
              )}
            >
              <Monitor aria-hidden="true" className="size-3.5 shrink-0" />
              <span>{t('跟随系统')}</span>
              {current === 'system' && <Check aria-hidden="true" className="size-3 shrink-0" />}
            </button>
          </Tip>
        </div>

        <div className="space-y-2">
          <p className="flex items-center gap-1.5 text-xs font-medium text-muted">
            <Sun aria-hidden="true" className="size-3.5" />{t('亮色主题')}
          </p>
          <div className="grid grid-cols-2 gap-2 @min-[42rem]:grid-cols-5">
            {lightThemes.map(renderThemeCard)}
          </div>
        </div>

        <div className="space-y-2">
          <p className="flex items-center gap-1.5 text-xs font-medium text-muted">
            <Moon aria-hidden="true" className="size-3.5" />{t('暗色主题')}
          </p>
          <div className="grid grid-cols-2 gap-2 @min-[42rem]:grid-cols-5">
            {darkThemes.map(renderThemeCard)}
          </div>
        </div>
      </div>

      <div className="rounded-[18px] border border-[var(--wb-border,var(--border-subtle))] bg-[var(--wb-shell,var(--surface))] p-4">
        <AppearanceChoices onError={onError} />
      </div>

      <div className="overflow-hidden rounded-[18px] border border-[var(--wb-border,var(--border-subtle))] bg-[var(--wb-shell,var(--surface))] divide-y divide-[var(--wb-divider,var(--separator))]">
        <div className="px-4 py-3">
          <h3 className="sr-only">{t('桌面与偏好')}</h3>
          <LanguageSettings onError={onError} />
        </div>
        <div className="px-4 py-3">
          <AppIconSettings onError={onError} />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
          <div className="min-w-0 space-y-0.5">
            <h3 className="text-sm font-semibold">{t('新手引导')}</h3>
            <p className="text-xs text-muted">{t('在还没有版本的空白工作台重新显示三步引导与示例入口')}</p>
          </div>
          <div className="flex items-center gap-2">
            {guideRestored && <span role="status" className="text-xs text-[var(--success-soft-foreground)]">{t('已恢复显示')}</span>}
            <Button
              type="button"
              size="xs"
              variant="outline"
              onClick={() => {
                restoreOnboarding()
                setGuideRestored(true)
              }}
            >
              {t('重新显示新手引导')}
            </Button>
          </div>
        </div>
        {isDesktop && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
            <div className="min-w-0 space-y-0.5">
              <h3 className="text-sm font-semibold">{t('本地工作区资料库')}</h3>
              <p className="text-xs text-muted">{t('切换或新建独立的本地数据库资料')}</p>
            </div>
            <ProfileSwitch />
          </div>
        )}
      </div>
    </section>
  )
}
