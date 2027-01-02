'use client'

import { Check } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { t } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import {
  CuaDriverIcon, DingTalkIcon, EgoLiteIcon, GitIcon,
  McpIcon, MySqlIcon, NodeJsIcon, PlaywrightIcon, PostgresIcon, SqliteIcon,
} from './launcher-brand-icons'
import { EXTENSION_IDS, TOOL_SIZE_MB, type ToolRuntime } from './use-launcher-state'
import shell from './launcher.module.scss'
import rows from './launcher-rows.module.scss'

interface StepExtensionsProps {
  platform: string
  tools: Record<string, ToolRuntime>
  selectedCaps: Set<string>
  logTarget: string | null
  onToggleCap: (id: string) => void
  onInstall: (id: string) => void
  onCancel: (id: string) => void
  onOpenLog: (id: string, trigger?: HTMLElement | null) => void
  onOpenExternal: (target: string) => void
}

function ExtIcon({ id }: { id: typeof EXTENSION_IDS[number] }) {
  switch (id) {
    case 'ego': return <EgoLiteIcon size={24} />
    case 'playwright': return <PlaywrightIcon size={22} />
    case 'dingtalk': return <DingTalkIcon size={21} />
    case 'cua': return <CuaDriverIcon size={21} />
  }
}

export function LauncherStepExtensions({
  platform, tools, selectedCaps, logTarget, onToggleCap, onInstall, onCancel, onOpenLog, onOpenExternal,
}: StepExtensionsProps) {
  const readyCount = EXTENSION_IDS.filter(id => tools[id]?.status === 'ready').length
  const installingIds = EXTENSION_IDS.filter(id => tools[id]?.status === 'installing' || tools[id]?.status === 'queued')
  const failedCount = EXTENSION_IDS.filter(id => tools[id]?.status === 'failed').length
  const selIds = EXTENSION_IDS.filter(id => selectedCaps.has(id) && tools[id]?.installable && tools[id]?.status !== 'ready')
  const selMb = selIds.reduce((sum, id) => sum + (TOOL_SIZE_MB[id] ?? 0), 0)

  const summary = installingIds.length > 0
    ? t('正在安装 · 剩余 {0} 项', installingIds.length)
    : failedCount > 0
      ? t('{0} 项已就绪 · {1} 项安装中断', readyCount, failedCount)
      : readyCount === EXTENSION_IDS.length
        ? t('全部 4 项扩展能力已就绪')
        : selIds.length > 0
          ? t('已选 {0} 项 · 约 {1} MB', selIds.length, selMb)
          : t('未勾选可选组件')

  const platformLabel = platform === 'darwin' ? 'macOS' : platform === 'windows' || platform === 'win32' ? 'Windows' : 'Linux'

  function renderCapRow(id: typeof EXTENSION_IDS[number]) {
    const rt = tools[id]!
    const checked = selectedCaps.has(id)
    const isSelected = checked && rt.status === 'uninstalled'
    const name = id === 'ego' ? 'Ego Lite' : id === 'playwright' ? 'Playwright' : id === 'dingtalk' ? t('钉钉 CLI') : 'Cua Driver'
    const code = id === 'ego' ? 'ego-browser' : id === 'playwright' ? 'playwright' : id === 'dingtalk' ? 'dws' : 'cua-driver'
    const idleDesc = id === 'ego'
      ? t('已登录网页读取与人机协同浏览 · 约 140 MB · 无需辅助功能权限')
      : id === 'playwright'
        ? t('受控网页交互测试与验收取证 · 约 210 MB · 需 Chrome / Edge')
        : id === 'dingtalk'
          ? t('直接读取钉钉文档与知识库需求链接 · 约 18 MB · 授权后只读')
          : t('原生 GUI 窗口无障碍树快照与受控操作 · 约 65 MB · 受限模式')
    const readyDesc = id === 'ego'
      ? t('已就绪 · 可直接读取已登录标签页')
      : id === 'playwright'
        ? t('已就绪 · Chromium 校验通过')
        : id === 'dingtalk'
          ? t('已就绪 · 可读取钉钉文档链接')
          : rt.needsPerm
            ? t('已就绪 · 待开启辅助功能权限')
            : t('已就绪 · 可进行受控桌面窗口自动化')
    const showPermAction = id === 'cua' && rt.status === 'ready' && Boolean(rt.needsPerm)

    const msg = rt.status === 'installing'
      ? t('正在安装 {0}（{1}%）', code, rt.percent)
      : rt.status === 'queued'
        ? t('排队等待前置任务完成后自动安装…')
        : rt.status === 'failed'
          ? rt.message || t('安装中断（{0}%）· 请检查网络后重试', rt.percent)
          : rt.status === 'ready' ? readyDesc : idleDesc

    return (
      <div
        key={id}
        id={`row-${id}`}
        className={cn(rows.capRow, isSelected && rows.capRowSelected)}
        onClick={e => {
          if ((e.target as Element).closest('button, label, input')) return
          onToggleCap(id)
        }}
      >
        <input
          id={`chk-${id}`}
          type="checkbox"
          className={cn('sr-only', rows.checkInput)}
          checked={checked && rt.installable && rt.status !== 'ready'}
          disabled={!rt.installable || rt.status === 'ready' || rt.status === 'installing' || rt.status === 'queued'}
          aria-label={t('选择 {0}', name)}
          onChange={() => onToggleCap(id)}
        />
        <label htmlFor={`chk-${id}`} className={rows.checkBox} aria-hidden="true">
          <Check className="size-[11px]" strokeWidth={3.2} />
        </label>
        <div className={rows.iconWell}><ExtIcon id={id} /></div>
        <div className={rows.itemCopy}>
          <div className={rows.titleLine}>
            <h2>{name}</h2>
            <span className={rows.code}>{code}</span>
            <span className={cn(rows.tag, id !== 'ego' && rows.tagNeutral)}>{id === 'ego' ? t('推荐') : t('按需')}</span>
          </div>
          <div className={cn(
            rows.statusLine,
            rt.status === 'ready' && (showPermAction ? rows.statusWarning : rows.statusReady),
            rt.status === 'failed' && rows.statusDanger,
          )}>
            <span className={rows.statusMsg}>{msg}</span>
            {(rt.status === 'installing' || rt.status === 'failed') && (
              <button type="button" data-log-trigger="true" className={rows.logTrigger} aria-expanded={logTarget === id}
                aria-controls="launcher-log-popover" onClick={e => { e.stopPropagation(); onOpenLog(id, e.currentTarget) }}>
                {t('查看日志')}
              </button>
            )}
            {showPermAction && (
              <button type="button" className={rows.logTrigger} onClick={e => { e.stopPropagation(); onOpenExternal('accessibility') }}>
                {t('打开设置')}
              </button>
            )}
          </div>
        </div>
        <div className={rows.capSlot}>
          {rt.status === 'installing' ? (
            <Button type="button" variant="outline" size="xs" className={rows.btnCapFixed} onClick={e => { e.stopPropagation(); onCancel(id) }}>
              {rt.percent}% {t('取消')}
            </Button>
          ) : rt.status === 'queued' ? (
            <span className={rows.pillMutedCap}>{t('排队中…')}</span>
          ) : rt.status === 'failed' ? (
            <Button type="button" variant="ghost" size="xs" className={cn(rows.btnCapFixed, rows.btnDangerSoft)} onClick={e => { e.stopPropagation(); onInstall(id) }}>
              {t('重试安装')}
            </Button>
          ) : rt.status === 'ready' ? (
            <span className={cn(rows.pillReady, rows.pillReadyCap)}>✓ {t('已就绪')}</span>
          ) : !rt.installable ? (
            <Button type="button" variant="outline" size="xs" className={rows.btnCapFixed} onClick={e => { e.stopPropagation(); onOpenExternal(id) }}>
              {t('获取')}
            </Button>
          ) : (
            <Button type="button" variant="outline" size="xs" className={rows.btnCapFixed} onClick={e => { e.stopPropagation(); onInstall(id) }}>
              {t('安装')}
            </Button>
          )}
        </div>
        <div className={rows.edgeProgress} aria-hidden="true">
          <div className={cn(rows.edgeFill, rt.status === 'failed' && rows.edgeDanger)}
            style={{ width: rt.status === 'installing' || rt.status === 'failed' ? `${rt.percent}%` : '0%' }} />
        </div>
      </div>
    )
  }

  return (
    <div className={shell.stageTray} id="pane-step2" role="region" aria-label={t('本机扩展能力与外部集成')}>
      <div className={shell.trayHeader}>
        <div className={shell.trayHeaderLeft}>
          <span className={shell.trayHeaderTitle}>{t('可选安装项')}</span>
          <span className={shell.trayHeaderSep} aria-hidden="true" />
          <span className="tabular-nums truncate" role="status">{summary}</span>
        </div>
        <span className={rows.code}>{platformLabel}</span>
      </div>
      <div className={shell.trayInner}>
        <div className={cn(rows.subhead, rows.subheadCompact, rows.subheadFirst)}>
          <span>{t('网页读取、文档协同与受控浏览器')}</span>
          <span>{t('按任务单独授权')}</span>
        </div>
        {renderCapRow('ego')}
        {renderCapRow('playwright')}
        {renderCapRow('dingtalk')}
        <div className={cn(rows.subhead, rows.subheadCompact)}>
          <span>{t('本机桌面窗口自动化')}</span>
          <span>{t('系统级权限校验')}</span>
        </div>
        {renderCapRow('cua')}
        <div className={rows.builtinFoot} role="region" aria-label={t('内置驱动与工程基座')}>
          <div className={rows.builtinHead}>
            <span><strong>{t('内置驱动与工程基座')}</strong> · {t('免额外安装，随客户端自动就绪')}</span>
            <span>{t('可在能力中心按需绑定库')}</span>
          </div>
          <div className={rows.builtinPills}>
            <span className={rows.builtinChip}><GitIcon size={14} /><span>Git</span><small className={tools.git?.status === 'ready' ? undefined : rows.builtinMuted}>{tools.git?.status === 'ready' ? t('已就绪') : t('未检测')}</small></span>
            <span className={rows.builtinChip}><NodeJsIcon size={14} /><span>Node.js</span><small className={tools.node?.status === 'ready' ? undefined : rows.builtinMuted}>{tools.node?.status === 'ready' ? t('已就绪') : t('未检测')}</small></span>
            <span className={rows.builtinChip}><PostgresIcon size={14} /><span>PostgreSQL</span><small className={rows.builtinMuted}>{t('只读')}</small></span>
            <span className={rows.builtinChip}><MySqlIcon size={14} /><span>MySQL</span><small className={rows.builtinMuted}>{t('只读')}</small></span>
            <span className={rows.builtinChip}><SqliteIcon size={14} /><span>SQLite</span><small className={rows.builtinMuted}>{t('只读')}</small></span>
            <span className={rows.builtinChip}><McpIcon size={13} /><span>MCP</span><small className={rows.builtinMuted}>{t('受控')}</small></span>
          </div>
        </div>
      </div>
    </div>
  )
}
