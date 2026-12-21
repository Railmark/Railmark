'use client'

import { renderScrollViewport } from '@/components/ui/scroll-area'
import { t } from '@/lib/i18n'
import { Dropdown } from '@heroui/react/dropdown'
import { Header } from '@heroui/react/header'
import { Check, Monitor, Moon, Sun } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { isDesktopRuntime } from '@/lib/cloud/runtime'
import { Desk } from '@/lib/mygo'
import {
  type ThemeDefinition,
  type ThemePreference,
  type ThemeSwatches,
  applyThemeToDocument,
  getThemeById,
  getThemesByPolarity,
  normalizeAppearanceMode,
  readStoredThemePair,
  readThemePreference,
  saveThemePreference,
} from '@/lib/themes'
import { readableError } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import { Tooltip, TooltipContent } from '@/components/ui/tooltip'

function ThemeSwatch({ swatches }: { swatches: ThemeSwatches }) {
  return (
    <span
      aria-hidden="true"
      className="relative inline-flex size-3.5 shrink-0 items-center justify-center rounded-full shadow-xs"
      style={{
        backgroundColor: swatches.canvas,
        boxShadow: 'inset 0 0 0 1px color-mix(in oklab, var(--foreground) 18%, transparent)',
      }}
    >
      <span
        className="size-2 rounded-full"
        style={{ backgroundColor: swatches.accent }}
      />
    </span>
  )
}

function SelectionIndicator({ isSelected }: { isSelected: boolean }) {
  return (
    <Check
      aria-hidden="true"
      className={isSelected ? 'size-3.5 opacity-100' : 'size-3.5 opacity-0'}
    />
  )
}

function ThemeMenuItem({
  theme,
  disabled,
}: {
  theme: ThemeDefinition
  disabled: boolean
}) {
  return (
    <Dropdown.Item key={`theme:${theme.id}`} id={`theme:${theme.id}`} isDisabled={disabled} textValue={theme.name}>
      <span className="flex min-w-0 flex-1 items-center gap-2">
        <ThemeSwatch swatches={theme.swatches} />
        <span className="truncate">{theme.name}</span>
      </span>
      <Dropdown.ItemIndicator>
        {({ isSelected }) => <SelectionIndicator isSelected={isSelected} />}
      </Dropdown.ItemIndicator>
    </Dropdown.Item>
  )
}

export function AppearancePicker({ loaded, onError }: {
  loaded: boolean
  onError: (message: string) => void
}) {
  const [pref, setPref] = useState<ThemePreference>()
  const [saving, setSaving] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [tooltipOpen, setTooltipOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const pointerModeRef = useRef(false)
  const restoreBlurRef = useRef(false)

  const lightThemes = getThemesByPolarity('light')
  const darkThemes = getThemesByPolarity('dark')
  const groupedByPolarity = lightThemes.length > 1 || darkThemes.length > 1

  const activeTheme = pref
    ? getThemeById(pref.mode === 'dark' ? pref.darkThemeId : pref.lightThemeId)
    : undefined
  const activeKey = !pref || pref.mode === 'system'
    ? 'mode:system'
    : `theme:${pref.mode === 'dark' ? pref.darkThemeId : pref.lightThemeId}`

  const Icon = pref?.mode === 'light' ? Sun : pref?.mode === 'dark' ? Moon : Monitor
  const modeLabel = pref?.mode === 'system'
    ? t('跟随系统')
    : (activeTheme?.name ?? (pref?.mode === 'dark' ? t('暗色') : t('亮色')))
  const label = t('外观，{0}', modeLabel)

  useEffect(() => {
    if (!loaded) return
    if (!isDesktopRuntime()) {
      const saved = readThemePreference()
      applyThemeToDocument(saved)
      setPref(saved)
      return
    }
    let ignore = false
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
  }, [loaded, onError])

  async function selectKey(rawKey: string): Promise<void> {
    setTooltipOpen(false)
    setMenuOpen(false)
    if (pointerModeRef.current) {
      restoreBlurRef.current = true
      requestAnimationFrame(() => triggerRef.current?.blur())
    }
    if (!pref || saving || rawKey === activeKey) return
    let next: ThemePreference
    if (rawKey === 'mode:system') {
      next = { ...pref, mode: 'system' }
    } else if (rawKey.startsWith('theme:')) {
      const theme = getThemeById(rawKey.slice(6))
      if (!theme) return
      next = {
        mode: theme.polarity,
        lightThemeId: theme.polarity === 'light' ? theme.id : pref.lightThemeId,
        darkThemeId: theme.polarity === 'dark' ? theme.id : pref.darkThemeId,
      }
    } else {
      return
    }

    setSaving(true)
    onError('')
    try {
      if (isDesktopRuntime()) {
        await Desk.setAppearance(next.mode)
      }
      saveThemePreference(next)
      applyThemeToDocument(next)
      setPref(next)
    } catch (error) {
      onError(t('无法保存外观偏好：{0}', readableError(error)))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dropdown
      isOpen={menuOpen}
      onOpenChange={open => {
        setMenuOpen(open)
        if (open) {
          setTooltipOpen(false)
          restoreBlurRef.current = false
        } else if (pointerModeRef.current) {
          restoreBlurRef.current = true
          requestAnimationFrame(() => triggerRef.current?.blur())
        }
      }}
    >
      <Tooltip
        isOpen={tooltipOpen && !menuOpen}
        onOpenChange={open => {
          setTooltipOpen(menuOpen ? false : open)
        }}
      >
        <Button
          ref={triggerRef}
          type="button"
          variant="ghost"
          size="icon-sm"
          disabled={!pref}
          aria-label={label}
          aria-busy={saving}
          onPointerDown={() => { pointerModeRef.current = true }}
          onKeyDown={() => {
            pointerModeRef.current = false
            restoreBlurRef.current = false
          }}
          onFocus={event => {
            if (restoreBlurRef.current) {
              event.currentTarget.blur()
              restoreBlurRef.current = false
            }
          }}
        >
          <Icon aria-hidden="true" />
        </Button>
        <TooltipContent side="bottom">{label}</TooltipContent>
      </Tooltip>
      <Dropdown.Popover placement="bottom end">
        <Dropdown.Menu render={renderScrollViewport}
          aria-label={t('外观与主题')}
          selectionMode="single"
          selectedKeys={[activeKey]}
          onPointerDown={() => { pointerModeRef.current = true }}
          onAction={key => void selectKey(String(key))}
        >
          <Dropdown.Section>
            <Dropdown.Item key="mode:system" id="mode:system" isDisabled={saving} textValue={t('跟随系统')}>
              <span className="flex min-w-0 flex-1 items-center gap-2">
                <Monitor aria-hidden="true" className="size-3.5 shrink-0 text-muted" />
                <span>{t('跟随系统')}</span>
              </span>
              <Dropdown.ItemIndicator>
                {({ isSelected }) => <SelectionIndicator isSelected={isSelected} />}
              </Dropdown.ItemIndicator>
            </Dropdown.Item>
          </Dropdown.Section>
          <Separator className="my-1" />
          {groupedByPolarity ? (
            <>
              <Dropdown.Section>
                <Header>{t('亮色主题')}</Header>
                {lightThemes.map(theme => <ThemeMenuItem key={theme.id} theme={theme} disabled={saving} />)}
              </Dropdown.Section>
              <Separator className="my-1" />
              <Dropdown.Section>
                <Header>{t('暗色主题')}</Header>
                {darkThemes.map(theme => <ThemeMenuItem key={theme.id} theme={theme} disabled={saving} />)}
              </Dropdown.Section>
            </>
          ) : (
            <Dropdown.Section>
              {lightThemes.map(theme => <ThemeMenuItem key={theme.id} theme={theme} disabled={saving} />)}
              {darkThemes.map(theme => <ThemeMenuItem key={theme.id} theme={theme} disabled={saving} />)}
            </Dropdown.Section>
          )}
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  )
}
