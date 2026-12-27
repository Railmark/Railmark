'use client'

import { useEffect, useState } from 'react'
import { isDesktopRuntime } from '@/lib/cloud/runtime'
import {
  browserLocale, LANGUAGE_STORAGE_KEY, type LanguagePreference, readWebLanguagePreference, resolveLocale, setAppLocale, t,
} from '@/lib/i18n'
import { useLocale } from '@/lib/i18n/use-locale'
import { Desk } from '@/lib/mygo'
import { readableError } from '@/lib/utils'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'

export function LanguageSettings({ onError }: { onError: (message: string) => void }) {
  useLocale()
  const [preference, setPreference] = useState<LanguagePreference>(readWebLanguagePreference)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (isDesktopRuntime()) {
      let active = true
      setBusy(true)
      void Desk.languagePreference().then(value => {
        if (active) setPreference(value === 'zh-CN' || value === 'en-US' ? value : 'system')
      }).catch(error => {
        if (active) onError(t('无法读取界面语言：{0}', readableError(error)))
      }).finally(() => { if (active) setBusy(false) })
      return () => { active = false }
    }
    function sync(event: StorageEvent) {
      if (event.key === LANGUAGE_STORAGE_KEY || event.key === null) setPreference(readWebLanguagePreference())
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [onError])

  async function selectLanguage(next: string) {
    if (busy || next === preference || (next !== 'system' && next !== 'zh-CN' && next !== 'en-US')) return
    onError('')
    setBusy(true)
    try {
      if (isDesktopRuntime()) {
        setAppLocale(resolveLocale([], await Desk.setLanguagePreference(next)))
      } else {
        if (next === 'system') window.localStorage.removeItem(LANGUAGE_STORAGE_KEY)
        else window.localStorage.setItem(LANGUAGE_STORAGE_KEY, next)
        setAppLocale(browserLocale(next))
      }
      setPreference(next)
    } catch (error) {
      onError(t('无法保存界面语言：{0}', readableError(error)))
    } finally {
      setBusy(false)
    }
  }

  return <div className="flex flex-wrap items-center justify-between gap-2">
    <div className="min-w-0 space-y-0.5">
      <h3 id="language-settings-heading" className="text-sm font-semibold">{t('界面语言')}</h3>
      <p className="text-xs text-muted">{t('菜单、操作按钮与提示文案的显示语言')}</p>
    </div>
    <Select aria-labelledby="language-settings-heading" value={preference} disabled={busy} onValueChange={next => void selectLanguage(next)}>
      <SelectTrigger className="min-w-40" aria-labelledby="language-settings-heading"><SelectValue /></SelectTrigger>
      <SelectContent>
        <SelectItem value="system">{t('跟随系统语言')}</SelectItem>
        <SelectItem value="zh-CN" textValue="简体中文"><span lang="zh-CN">简体中文</span></SelectItem>
        <SelectItem value="en-US" textValue="English"><span lang="en">English</span></SelectItem>
      </SelectContent>
    </Select>
  </div>
}
