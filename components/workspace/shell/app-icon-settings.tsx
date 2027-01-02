'use client'

import { useId, useState } from 'react'
import { APP_ICONS, APP_ICON_KEY, type AppIconMode } from '@/lib/appearance-catalog'
import { saveAppearanceOption, useAppIcon } from '@/lib/appearance-options'
import { isDesktopRuntime } from '@/lib/cloud/runtime'
import { t } from '@/lib/i18n'
import { Desk } from '@/lib/mygo'
import { readableError } from '@/lib/utils'
import { Tip } from '@/components/ui/tip'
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
    <div className={styles.iconRow}>
      <div className="min-w-0 space-y-0.5">
        <h3 id="app-icon-settings-heading" className="text-sm font-semibold">{t('应用图标')}</h3>
        <p className="text-xs text-muted">{t('程序坞与窗口图标外观')}</p>
      </div>
      <div role="radiogroup" aria-labelledby="app-icon-settings-heading" className={styles.iconSeg}>
        {APP_ICONS.map(item => {
          const checked = current === item.id
          return (
            <Tip key={item.id} content={item.description}>
              <label className={styles.iconPill}>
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
                  ? <RailmarkDualAppIcon className={`${styles.iconThumb} size-[18px]`} />
                  : <RailmarkAppIcon variant={item.id} className={`${styles.iconThumb} size-[18px]`} />}
                <span>{item.label}</span>
              </label>
            </Tip>
          )
        })}
      </div>
    </div>
  )
}
