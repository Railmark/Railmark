'use client'

import { ProfileSwitch } from './desktop-profiles'
import { Chip } from '@heroui/react/chip'
import { Check, Monitor, Moon, Sun } from 'lucide-react'
import { useEffect, useState } from 'react'
import { isDesktopRuntime } from '../../../lib/cloud/runtime'
import { Desk } from '../../../lib/mygo'
import {
  type AppearanceMode,
  type ThemePreference,
  applyThemeToDocument,
  normalizeAppearanceMode,
  readStoredThemePair,
  readThemePreference,
  saveThemePreference,
} from '../../../lib/themes'
import { cn, readableError } from '../../../lib/utils'
import { Card } from '../../ui/card'
import { SectionHeader } from '../shared/section-header'

interface ThemeOption {
  mode: AppearanceMode
  title: string
  subtitle: string
  preview: 'system' | 'light' | 'dark'
  badge?: string
}

const THEME_OPTIONS: ThemeOption[] = [
  {
    mode: 'system',
    title: '跟随系统',
    subtitle: '随系统外观在亮色与暗色之间自动切换',
    preview: 'system',
  },
  {
    mode: 'light',
    title: 'GitHub 亮色',
    subtitle: '标准 GitHub Primer 亮色阶梯、冷灰边框与高对比蓝主色',
    preview: 'light',
  },
  {
    mode: 'dark',
    title: 'Linear 暗色 · 深邃炭石',
    subtitle: '炭石墨五层表面阶梯、低眩光柔白文字与清晰边框',
    preview: 'dark',
  },
]

function ThemePreviewThumb({ variant }: { variant: ThemeOption['preview'] }) {
  if (variant === 'system') {
    return (
      <div aria-hidden="true" className="grid h-[4.5rem] w-full grid-cols-2 overflow-hidden rounded-lg border border-border/80">
        <div className="flex flex-col gap-1.5 bg-[#f6f8fa] p-2">
          <div className="h-2 w-8 rounded-xs bg-[#d1d9e0]" />
          <div className="flex-1 rounded-sm border border-[#d1d9e0] bg-white p-1.5">
            <div className="h-1.5 w-10 rounded-xs bg-[#0969da]/80" />
          </div>
        </div>
        <div className="flex flex-col gap-1.5 bg-[#0f1014] p-2">
          <div className="h-2 w-8 rounded-xs bg-[#2b2f3b]" />
          <div className="flex-1 rounded-sm border border-[#2b2f3b] bg-[#1b1d23] p-1.5">
            <div className="h-1.5 w-10 rounded-xs bg-[#5c6ce0]/85" />
          </div>
        </div>
      </div>
    )
  }

  const isDark = variant === 'dark'
  return (
    <div
      aria-hidden="true"
      className={cn(
        'flex h-[4.5rem] w-full gap-1.5 overflow-hidden rounded-lg border p-2',
        isDark ? 'border-[#2b2f3b] bg-[#0f1014]' : 'border-[#d1d9e0] bg-[#f6f8fa]',
      )}
    >
      <div className="flex w-7 shrink-0 flex-col gap-1 pt-0.5">
        <span className={cn('h-1.5 w-full rounded-xs', isDark ? 'bg-[#2b2f3b]' : 'bg-[#d1d9e0]')} />
        <span className={cn('h-1.5 w-4/5 rounded-xs', isDark ? 'bg-[#22252e]' : 'bg-[#dce3ea]')} />
        <span className={cn('h-1.5 w-5/6 rounded-xs', isDark ? 'bg-[#22252e]' : 'bg-[#dce3ea]')} />
      </div>
      <div
        className={cn(
          'flex flex-1 flex-col gap-1.5 rounded-md border p-2',
          isDark ? 'border-[#2b2f3b] bg-[#15161b]' : 'border-[#d1d9e0] bg-white',
        )}
      >
        <div className="flex items-center justify-between">
          <span className={cn('h-1.5 w-12 rounded-xs', isDark ? 'bg-[#f1f2f6]/80' : 'bg-[#1f2328]/80')} />
          <span className={cn('h-2.5 w-6 rounded-xs', isDark ? 'bg-[#4e5ed0]' : 'bg-[#0969da]')} />
        </div>
        <div className={cn('flex-1 rounded-sm border', isDark ? 'border-[#2b2f3b] bg-[#1b1d23]' : 'border-[#d1d9e0] bg-[#f6f8fa]')} />
      </div>
    </div>
  )
}

export function AppearanceSettingsPanel({ onError }: { onError: (message: string) => void }) {
  const [pref, setPref] = useState<ThemePreference>(() => readThemePreference())
  const [savingMode, setSavingMode] = useState<AppearanceMode | null>(null)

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
      if (!ignore) onError(`无法读取外观偏好：${readableError(error)}`)
    })
    return () => { ignore = true }
  }, [onError])

  async function selectMode(mode: AppearanceMode): Promise<void> {
    if (savingMode || pref.mode === mode) return
    const next: ThemePreference = { ...pref, mode }
    setSavingMode(mode)
    onError('')
    try {
      if (isDesktopRuntime()) {
        await Desk.setAppearance(mode)
      }
      saveThemePreference(next)
      applyThemeToDocument(next)
      setPref(next)
    } catch (error) {
      onError(`无法保存外观偏好：${readableError(error)}`)
    } finally {
      setSavingMode(null)
    }
  }

  return (
    <section aria-labelledby="appearance-settings-heading" className="@container space-y-4">
      <SectionHeader
        id="appearance-settings-heading"
        title="外观与主题"
        actions={
          <Chip size="sm" variant="soft" color="default">
            <Chip.Label className="text-[11px]">
              当前：{THEME_OPTIONS.find(item => item.mode === pref.mode)?.title ?? '跟随系统'}
            </Chip.Label>
          </Chip>
        }
      />
      <p className="text-xs text-muted">
        选择工作区的明暗表面层次；设置会即时生效并持久化保留。
      </p>

      <div role="radiogroup" aria-label="外观模式选择" className="grid grid-cols-1 gap-3 @min-[36rem]:grid-cols-3">
        {THEME_OPTIONS.map(option => {
          const selected = pref.mode === option.mode
          const ModeIcon = option.mode === 'system' ? Monitor : option.mode === 'light' ? Sun : Moon
          return (
            <button
              key={option.mode}
              type="button"
              role="radio"
              aria-checked={selected}
              disabled={savingMode !== null}
              onClick={() => void selectMode(option.mode)}
              className="group min-w-0 text-start outline-none"
            >
              <Card
                variant="default"
                className={cn(
                  'h-full gap-2.5 p-3 transition-[border-color,background-color,box-shadow,transform] duration-150 group-active:scale-[0.985] motion-reduce:transition-opacity motion-reduce:group-active:scale-none',
                  selected
                    ? 'border-accent bg-surface shadow-[0_0_0_2px_var(--accent-soft)]'
                    : 'border-border bg-surface shadow-[var(--surface-shadow)] hover:border-[var(--border-hover)] hover:bg-[var(--surface-card-hover)]',
                )}
              >
                <ThemePreviewThumb variant={option.preview} />
                <div className="flex items-center justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-1.5 text-[13px] font-semibold text-foreground">
                    <ModeIcon aria-hidden="true" className="size-3.5 shrink-0 text-muted" />
                    <span className="truncate">{option.title}</span>
                  </span>
                  {selected && (
                    <span className="inline-flex size-4.5 shrink-0 items-center justify-center rounded-full bg-accent text-accent-foreground">
                      <Check aria-hidden="true" className="size-2.5" />
                    </span>
                  )}
                </div>
                <p className="text-[11.5px] leading-relaxed text-muted">{option.subtitle}</p>
              </Card>
            </button>
          )
        })}
      </div>
      <ProfileSwitch />
    </section>
  )
}
