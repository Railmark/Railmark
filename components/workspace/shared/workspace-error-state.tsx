'use client'

import { t } from '@/lib/i18n'
import { AlertCircle, Check, Copy, RotateCw, Settings } from 'lucide-react'
import { useState } from 'react'
import { Desk } from '@/lib/mygo'
import { Button } from '@/components/ui/button'
import { Tip } from '@/components/ui/tip'
import styles from './workspace-error-state.module.scss'

export function WorkspaceErrorState({
  message,
  onReload,
  onSettings,
}: {
  message: string
  onReload: () => void
  onSettings?: () => void
}) {
  const [copied, setCopied] = useState(false)

  async function copyMessage() {
    try {
      try { await Desk.copyText(message) } catch { await navigator.clipboard.writeText(message) }
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    } catch {
      setCopied(false)
    }
  }

  return (
    <div className={styles.canvas} role="alert" aria-live="polite">
      <div className={styles.stack}>
        <div className={styles.glyph} aria-hidden="true">
          <AlertCircle className="size-5" strokeWidth={1.75} />
        </div>
        <h2 className={styles.title}>{t('当前工作区读取中断')}</h2>
        <p className={styles.subtitle}>
          {t('为避免在不一致的状态下写入数据，当前页面已暂停加载。请重试读取或检查工作区设置。')}
        </p>
        <div className={styles.diagnostic}>
          <span className={styles.dot} aria-hidden="true" />
          <span className={styles.message}>{message}</span>
          <Tip content={copied ? t('已复制') : t('复制错误信息')}>
            <button
              type="button"
              className={styles.copyBtn}
              aria-label={copied ? t('已复制') : t('复制错误信息')}
              onClick={() => void copyMessage()}
            >
              {copied ? <Check className="size-3" aria-hidden="true" /> : <Copy className="size-3" aria-hidden="true" />}
            </button>
          </Tip>
        </div>
        <div className={styles.actions}>
          <Button type="button" size="sm" onClick={onReload}>
            <RotateCw aria-hidden="true" className="size-3.5" />{t('重试读取')}
          </Button>
          {onSettings && (
            <Button type="button" size="sm" variant="outline" onClick={onSettings}>
              <Settings aria-hidden="true" className="size-3.5" />{t('工作区设置')}
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}
