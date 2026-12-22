'use client'

import { t } from '@/lib/i18n'
import { Check } from 'lucide-react'
import { useId, useState } from 'react'
import { APP_ICONS, APP_ICON_KEY, type AppIconMode } from '@/lib/appearance-catalog'
import { saveAppearanceOption, useAppIcon } from '@/lib/appearance-options'
import { isDesktopRuntime } from '@/lib/cloud/runtime'
import { Desk } from '@/lib/mygo'
import { readableError } from '@/lib/utils'
import { RailmarkAppIcon, RailmarkDualAppIcon } from '@/components/ui/railmark-icon'
import styles from './appearance.module.scss'

export function AppIconSettings({ onError }: { onError: (message: string) => void }) {
  const current = useAppIcon()
  const [busy, setBusy] = useState(false)
  const group = useId()

  async function selectIcon(mode: AppIconMode) {
    if (busy || mode === current) return
    const previous = current
    try {
      saveAppearanceOption(APP_ICON_KEY, mode)
      onError('')
      if (isDesktopRuntime()) {
        setBusy(true)
        await Desk.setAppIcon(mode)
      }
    } catch (error) {
      try { saveAppearanceOption(APP_ICON_KEY, previous) } catch {}
      onError(t('无法保存应用图标偏好：{0}', readableError(error)))
    } finally {
      setBusy(false)
    }
  }

  return (
    <fieldset className={styles.appIcons}>
      <legend>{t('应用图标')}</legend>
      {APP_ICONS.map(item => {
        const checked = current === item.id
        return (
          <label key={item.id} className={styles.iconChoice}>
            <input
              className="sr-only"
              type="radio"
              name={group + 'app-icon'}
              value={item.id}
              checked={checked}
              disabled={busy}
              aria-label={item.label}
              onChange={() => void selectIcon(item.id)}
            />
            {item.id === 'system'
              ? <RailmarkDualAppIcon className={styles.iconThumb} />
              : <RailmarkAppIcon variant={item.id} className={styles.iconThumb} />}
            <span className={styles.iconBody}>
              <span className={styles.title}>
                <span className="truncate">{item.label}</span>
                {checked && <span className={styles.checkBadge} aria-hidden><Check size={10} /></span>}
              </span>
              <span className={styles.hint}>{item.description}</span>
            </span>
          </label>
        )
      })}
    </fieldset>
  )
}
