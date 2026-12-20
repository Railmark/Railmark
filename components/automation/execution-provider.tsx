import { ContentSkeleton } from '../ui/content-skeleton'
import { t } from '../../lib/i18n'
import { Cloud, Terminal } from 'lucide-react'
import { Badge } from '../ui/badge'
import { Button } from '../ui/button'
import { ErrorLine } from '../ui/form-parts'
import type { useAutomationConfiguration } from './automation-settings-state'

export function ExecutionProvider({ settings }: { settings: ReturnType<typeof useAutomationConfiguration> }) {
  const { providerLabel, available, detecting, loading, saving, preferenceError, detectionError, defaultDirect, load, detect } = settings
  const busy = detecting || loading || !!saving
  const error = preferenceError || detectionError

  return (
    <div className="min-w-0 space-y-1.5">
      <div className="flex min-h-6 items-center gap-2 text-xs text-muted-foreground">
        <span>{t('执行工具')}</span>
        {defaultDirect ? (
          <Badge variant="outline">
            <Cloud aria-hidden="true" />
            {t('直连 SDK ·')} {defaultDirect.label}（{defaultDirect.model}）
          </Badge>
        ) : providerLabel ? (
          <Badge variant="outline"><Terminal aria-hidden="true" />{providerLabel}</Badge>
        ) : (
          error ? <span>{t('不可用')}</span> : <ContentSkeleton rows={1} label={t('正在读取…')} />
        )}
      </div>
      {!defaultDirect && (error ? (
        <div className="space-y-1">
          <ErrorLine message={preferenceError ? t('无法读取 AI 设置：{0}', preferenceError) : t('无法检测 CLI：{0}', detectionError)} />
          <Button type="button" variant="outline" size="xs" isPending={busy} disabled={busy} onClick={() => { void load(); void detect() }}>
            {busy ? t('正在检查…') : t('重试')}
          </Button>
        </div>
      ) : providerLabel && !available && (
        busy ? <ContentSkeleton rows={1} label={t('正在检查执行工具…')} />
          : <div className="flex flex-wrap items-center gap-1.5">
              <p className="text-xs text-muted-foreground">{t('未找到')} {providerLabel}{t('。可在「AI 设置」配置官方直连密钥或安装本机 CLI。')}</p>
              <Button type="button" variant="outline" size="xs" isPending={busy} disabled={busy} onClick={() => void detect()}>
                {busy ? t('正在检测…') : t('重新检测')}
              </Button>
            </div>
      ))}
    </div>
  )
}
