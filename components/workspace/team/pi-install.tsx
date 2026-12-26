'use client'

import { useState } from 'react'
import { copyToClipboard } from '@/lib/cloud/runtime'
import { t } from '@/lib/i18n'
import { Button } from '@/components/ui/button'

export const piCommand = 'npm install -g @mariozechner/pi-coding-agent'

export function PiInstall({ refresh }: { refresh?: () => void | Promise<void> }) {
  const [status, setStatus] = useState('')
  return <div className="flex flex-wrap items-center gap-1 rounded-2xl bg-default p-2 text-xs">
    <span className="font-medium">{t('未检测到 Pi')}</span>
    <code className="w-full wrap-anywhere">{piCommand}</code>
    <Button type="button" size="xs" variant="secondary" onClick={async () => {
      try { await copyToClipboard(piCommand); setStatus(t('已复制')) }
      catch { setStatus(t('复制失败')) }
    }}>{t('复制命令')}</Button>
    {refresh && <Button type="button" size="xs" variant="ghost" onClick={() => void refresh()}>{t('重新检测')}</Button>}
    <span role="status">{status}</span>
  </div>
}
