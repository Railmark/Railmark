'use client'

import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { copyToClipboard } from '@/lib/cloud/runtime'
import { t } from '@/lib/i18n'
import {
  ClaudeCodeIcon,
  CodexIcon,
  CuaDriverIcon,
  DingTalkIcon,
  EgoLiteIcon,
  PlaywrightIcon,
} from './launcher-brand-icons'
import type { ToolRuntime } from './use-launcher-state'
import styles from './launcher.module.scss'

interface LogPopoverProps {
  toolId: string | null
  tool?: ToolRuntime
  onClose: (restoreFocus: boolean) => void
}

const TOOL_NAMES: Record<string, string> = {
  claude: 'Claude Code',
  codex: 'Codex CLI',
  ego: 'Ego Lite',
  playwright: 'Playwright',
  cua: 'Cua Driver',
}

function renderIcon(toolId: string) {
  switch (toolId) {
    case 'claude': return <ClaudeCodeIcon size={14} />
    case 'codex': return <CodexIcon size={14} />
    case 'ego': return <EgoLiteIcon size={14} />
    case 'playwright': return <PlaywrightIcon size={14} />
    case 'dingtalk': return <DingTalkIcon size={14} />
    case 'cua': return <CuaDriverIcon size={14} />
    default: return null
  }
}

export function LauncherLogPopover({ toolId, tool, onClose }: LogPopoverProps) {
  const [copied, setCopied] = useState(false)
  const open = Boolean(toolId && tool)
  const labelName = toolId ? (toolId === 'dingtalk' ? t('钉钉 CLI') : TOOL_NAMES[toolId] ?? toolId) : ''

  useEffect(() => {
    setCopied(false)
  }, [toolId])

  useEffect(() => {
    if (!open) return
    function onPointerDown(event: PointerEvent) {
      const target = event.target as Element | null
      if (!target?.closest('#launcher-log-popover') && !target?.closest('[data-log-trigger="true"]')) {
        onClose(false)
      }
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [open, onClose])

  async function handleCopy() {
    if (!tool?.logs.length) return
    try {
      await copyToClipboard(tool.logs.join('\n'))
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    } catch {}
  }

  const top = toolId === 'playwright' ? 186 : toolId === 'dingtalk' ? 236 : toolId === 'cua' ? 260 : 128
  const footText = tool?.status === 'failed'
    ? t('已中断于 {0}%', tool.percent)
    : tool?.status === 'ready'
      ? t('安装已完成')
      : t('正在执行本机安装脚本 · {0}%', tool?.percent ?? 0)

  return (
    <div
      id="launcher-log-popover"
      role="dialog"
      aria-label={t('安装日志')}
      aria-hidden={!open}
      data-open={open ? 'true' : 'false'}
      className={styles.logPopover}
      style={{ top }}
    >
      <div className={styles.logPopHead}>
        <span className={styles.logPopTitle}>
          {toolId && renderIcon(toolId)}
          <span className="truncate">{t('{0} 安装日志', labelName)}</span>
        </span>
        <div className={styles.logPopActions}>
          <Button type="button" variant="ghost" size="xs" onClick={() => void handleCopy()} disabled={!tool?.logs.length}>
            {copied ? t('已复制') : t('复制')}
          </Button>
          <Button type="button" variant="ghost" size="xs" onClick={() => onClose(true)}>
            {t('关闭')}
          </Button>
        </div>
      </div>
      <div className={styles.terminalBody} role="log" aria-live="polite">
        {tool?.logs.length ? tool.logs.map((line, i) => {
          const cls = line.startsWith('$') ? styles.termDim : /error|fail|timeout/i.test(line) ? styles.termErr : /ok|ready|done|✓/i.test(line) ? styles.termOk : undefined
          return <div key={i} className={cls}>{line}</div>
        }) : <div className={styles.termDim}>{t('等待安装输出…')}</div>}
      </div>
      <div className={styles.logPopFoot}>
        <span className="truncate">{footText}</span>
        <span className="font-mono">{t('Esc 关闭')}</span>
      </div>
    </div>
  )
}
