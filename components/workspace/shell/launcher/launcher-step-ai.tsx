'use client'

import { useState } from 'react'
import { ArrowLeft, ChevronRight, Info, KeyRound, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useAutomationConfiguration, type ProviderId } from '@/components/automation/automation-settings-state'
import { Automation } from '@/lib/mygo-automation'
import { t } from '@/lib/i18n'
import { cn, readableError } from '@/lib/utils'
import {
  AnthropicIcon, AntigravityGlyph, ClaudeCodeIcon, CodexIcon, CursorGlyph,
  GeminiGlyph, GrokGlyph, OpenAIGlyph, OpenCodeGlyph, PiAgentIcon,
} from './launcher-brand-icons'
import { PRIMARY_IDS, RUNNER_IDS, type ToolRuntime } from './use-launcher-state'
import shell from './launcher.module.scss'
import rows from './launcher-rows.module.scss'

interface StepAIProps {
  mode: 'ai' | 'api'
  scanning: boolean
  tools: Record<string, ToolRuntime>
  logTarget: string | null
  onSwitchMode: (mode: 'ai' | 'api') => void
  onRecheck: () => void
  onInstall: (id: string) => void
  onCancel: (id: string) => void
  onOpenExternal: (target: string) => void
  onOpenLog: (id: string, trigger?: HTMLElement | null) => void
}

const API_ITEMS = [
  { id: 'anthropic', name: 'Anthropic', fallbackModel: 'claude-sonnet-4-6', placeholder: 'sk-ant-api03-…', Icon: AnthropicIcon },
  { id: 'openai', name: 'OpenAI', fallbackModel: 'gpt-5.4', placeholder: 'sk-proj-…', Icon: OpenAIGlyph },
  { id: 'gemini', name: 'Google Gemini', fallbackModel: 'gemini-2.5-pro', placeholder: 'AIzaSy…', Icon: GeminiGlyph },
  { id: 'grok', name: 'xAI Grok', fallbackModel: 'grok-4', placeholder: 'xai-…', Icon: GrokGlyph },
] as const

const RUNNER_META: Record<typeof RUNNER_IDS[number], { name: string; cmd: string; ide?: boolean }> = {
  gemini: { name: 'Gemini CLI', cmd: 'gemini' },
  antigravity: { name: 'Antigravity', cmd: 'agy', ide: true },
  cursor: { name: 'Cursor CLI', cmd: 'cursor-agent', ide: true },
  opencode: { name: 'OpenCode', cmd: 'opencode' },
  pi: { name: 'Pi Agent', cmd: 'pi' },
}

function RunnerIcon({ id }: { id: typeof RUNNER_IDS[number] }) {
  switch (id) {
    case 'gemini': return <GeminiGlyph className="size-[17px]" />
    case 'antigravity': return <AntigravityGlyph className="size-[17px]" />
    case 'cursor': return <CursorGlyph className="size-[16px]" />
    case 'opencode': return <OpenCodeGlyph className="h-[17px] w-[14px]" />
    case 'pi': return <PiAgentIcon size={15} />
  }
}

export function LauncherStepAI({
  mode, scanning, tools, logTarget, onSwitchMode, onRecheck, onInstall, onCancel, onOpenExternal, onOpenLog,
}: StepAIProps) {
  const { provider, setProvider, directProviders, saveDirect } = useAutomationConfiguration()
  const [keys, setKeys] = useState<Record<string, string>>({})
  const [apiBusy, setApiBusy] = useState<Record<string, boolean>>({})
  const [apiFeedback, setApiFeedback] = useState<Record<string, { ok: boolean; text: string }>>({})

  const readyPrimary = PRIMARY_IDS.filter(id => tools[id]?.status === 'ready')
  const installingPrimary = PRIMARY_IDS.find(id => tools[id]?.status === 'installing')
  const failedPrimary = PRIMARY_IDS.find(id => tools[id]?.status === 'failed')
  const summaryText = installingPrimary
    ? t('正在安装 {0}…', installingPrimary === 'claude' ? 'Claude Code' : 'Codex CLI')
    : failedPrimary
      ? t('{0} 安装未完成', failedPrimary === 'claude' ? 'Claude Code' : 'Codex CLI')
      : readyPrimary.length > 0
        ? t('已检测到 {0} 个主力 CLI', readyPrimary.length)
        : t('未检测到可用主力 CLI')

  async function saveAndVerify(item: typeof API_ITEMS[number]) {
    const apiKey = (keys[item.id] ?? '').trim()
    if (!apiKey || apiBusy[item.id]) return
    const existing = directProviders.find(p => p.id === item.id)
    setApiBusy(prev => ({ ...prev, [item.id]: true }))
    setApiFeedback(prev => { const n = { ...prev }; delete n[item.id]; return n })
    try {
      const ok = await saveDirect({ id: item.id, apiKey, clearKey: false, baseUrl: existing?.baseUrl || '', model: existing?.model || item.fallbackModel, default: !existing?.isDefault })
      if (!ok) {
        setApiFeedback(prev => ({ ...prev, [item.id]: { ok: false, text: t('保存失败') } }))
        return
      }
      await Automation.testDirectProvider(item.id)
      setKeys(prev => ({ ...prev, [item.id]: '' }))
      setApiFeedback(prev => ({ ...prev, [item.id]: { ok: true, text: t('已保存') } }))
    } catch (err) {
      setApiFeedback(prev => ({ ...prev, [item.id]: { ok: false, text: readableError(err) } }))
    } finally {
      setApiBusy(prev => ({ ...prev, [item.id]: false }))
    }
  }

  if (mode === 'api') {
    return (
      <div className={shell.stageTray} id="pane-api" role="region" aria-label={t('云端 API Key 直连配置')}>
        <div className={shell.trayHeader}>
          <div className={shell.trayHeaderLeft}>
            <Button type="button" variant="ghost" size="xs" id="btn-back-cli" onClick={() => onSwitchMode('ai')} className="-ms-1.5 text-foreground">
              <ArrowLeft aria-hidden="true" className="size-3.5" />
              <span>{t('返回本机 CLI 检测')}</span>
            </Button>
            <span className={shell.trayHeaderSep} aria-hidden="true" />
            <span className="truncate">{t('云端 API Key 直连（4 家服务商）')}</span>
          </div>
          <span className={rows.code}>{t('仅存本机钥匙串')}</span>
        </div>
        <div className={shell.trayInner}>
          {API_ITEMS.map(item => {
            const existing = directProviders.find(p => p.id === item.id)
            const fb = apiFeedback[item.id]
            const busy = Boolean(apiBusy[item.id])
            const configured = existing?.configured || fb?.ok
            return (
              <div key={item.id} className={rows.apiProviderRow} id={`api-row-${item.id}`}>
                <div className={rows.iconWell}><item.Icon className="size-[18px]" /></div>
                <div className={rows.apiProviderInfo}>
                  <strong>{item.name}</strong>
                  <span className={fb && !fb.ok ? rows.statusDanger : fb?.ok ? rows.statusReady : undefined}>
                    {fb ? fb.text : existing?.model || item.fallbackModel}
                  </span>
                </div>
                <input
                  type="password"
                  className={rows.apiKeyInput}
                  value={keys[item.id] ?? ''}
                  onChange={e => setKeys(prev => ({ ...prev, [item.id]: e.target.value }))}
                  placeholder={configured ? t('已配置 · 输入新 Key 可更新') : item.placeholder}
                  aria-label={`${item.name} API Key`}
                />
                <div className={rows.rowSlot}>
                  {configured && !(keys[item.id] ?? '').trim() ? (
                    <span className={cn(rows.pillReady, rows.pillReadyRow)}>✓ {t('已就绪')}</span>
                  ) : (
                    <Button type="button" variant="outline" size="xs" disabled={busy || !(keys[item.id] ?? '').trim()}
                      className={rows.btnRowFixed} onClick={() => void saveAndVerify(item)}>
                      {busy ? t('验证中…') : t('保存验证')}
                    </Button>
                  )}
                </div>
              </div>
            )
          })}
          <div className={rows.apiSecurityFoot}>
            <span className="truncate">{t('API Key 仅写入本机 macOS 钥匙串 / Windows 凭据管理器，不上传云端。')}</span>
            <span className="shrink-0">{t('支持随时切换回本机 CLI')}</span>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className={shell.stageTray} id="pane-step1" role="region" aria-label={t('主力需求与研发 CLI')}>
      <div className={shell.trayHeader}>
        <div className={shell.trayHeaderLeft}>
          <span className={shell.trayHeaderTitle}>{t('主力需求与研发 CLI')}</span>
          <span className={shell.trayHeaderSep} aria-hidden="true" />
          <span role="status" className="truncate">{summaryText}</span>
        </div>
        <Button type="button" variant="ghost" size="xs" id="btn-recheck-ai" onClick={onRecheck} disabled={scanning}>
          <RefreshCw aria-hidden="true" className={cn('size-3', scanning && 'motion-safe:animate-spin')} />
          <span>{t('重新检测')}</span>
        </Button>
      </div>
      <div className={shell.trayInner}>
        {PRIMARY_IDS.map((id, idx) => {
          const rt = tools[id]!
          const isClaude = id === 'claude'
          const isDefault = provider === id
          const meta = rt.status === 'installing'
            ? t('正在后台下载 {0}（{1}%）', isClaude ? '@anthropic-ai/claude-code' : '@openai/codex', rt.percent)
            : rt.status === 'failed'
              ? rt.message || t('安装中断（{0}%）· 请检查网络后重试', rt.percent)
              : rt.status === 'ready'
                ? `${t('已就绪')}${rt.binaryPath ? ` · ${rt.binaryPath}` : ''}`
                : isClaude ? t('未安装 · 预计占用约 180 MB，需联网下载') : t('未安装 · 预计占用约 110 MB，需 Node.js 18+')
          return (
            <article key={id} className={rows.cliRow} id={`row-${id}`}>
              <div className={rows.iconWell}>{isClaude ? <ClaudeCodeIcon size={22} /> : <CodexIcon size={22} />}</div>
              <div className={rows.itemCopy}>
                <div className={rows.titleLine}>
                  <h2>{isClaude ? 'Claude Code' : 'Codex CLI'}</h2>
                  <span className={rows.code}>{id}</span>
                  <span className={cn(rows.tag, !isClaude && rows.tagNeutral)}>{isClaude ? t('推荐') : t('可选')}</span>
                </div>
                <p className={rows.desc}>{isClaude ? t('需求拆解、跨文件代码审查与 Worktree 隔离交付副本执行。') : t('OpenAI 官方终端编程引擎，复用本机登录订阅凭据。')}</p>
                <div className={cn(rows.statusLine, rt.status === 'ready' && rows.statusReady, rt.status === 'failed' && rows.statusDanger)}>
                  <span className={rows.statusMsg}>{meta}</span>
                  {(rt.status === 'installing' || rt.status === 'failed') && (
                    <button type="button" data-log-trigger="true" className={rows.logTrigger} aria-expanded={logTarget === id}
                      aria-controls="launcher-log-popover" onClick={e => onOpenLog(id, e.currentTarget)}>
                      {t('查看日志')}
                    </button>
                  )}
                </div>
              </div>
              <div className={rows.rowSlot}>
                {rt.status === 'installing' ? (
                  <Button type="button" variant="outline" size="xs" className={rows.btnRowFixed} onClick={() => onCancel(id)}>
                    {rt.percent}% {t('取消')}
                  </Button>
                ) : rt.status === 'failed' ? (
                  <Button type="button" variant="ghost" size="xs" className={cn(rows.btnRowFixed, rows.btnDangerSoft)} onClick={() => onInstall(id)}>
                    {t('重试安装')}
                  </Button>
                ) : rt.status === 'ready' ? (
                  isDefault ? (
                    <span className={cn(rows.pillReady, rows.pillReadyRow)}>✓ {t('默认引擎')}</span>
                  ) : (
                    <Button type="button" variant="outline" size="xs" className={rows.btnRowFixed} onClick={() => void setProvider(id as ProviderId)}>
                      {t('设为默认')}
                    </Button>
                  )
                ) : (
                  <Button type="button" variant={idx === 0 ? 'default' : 'outline'} size="xs" className={rows.btnRowFixed} onClick={() => onInstall(id)}>
                    {t('一键安装')}
                  </Button>
                )}
              </div>
              <div className={rows.edgeProgress} aria-hidden="true">
                <div className={cn(rows.edgeFill, rt.status === 'failed' && rows.edgeDanger)}
                  style={{ width: rt.status === 'installing' || rt.status === 'failed' ? `${rt.percent}%` : '0%' }} />
              </div>
            </article>
          )
        })}

        <div className={rows.subhead}>
          <span>{t('其他受支持的本地 Bot 引擎 · 供编排流多 Agent 协作调用')}</span>
          <span className="font-mono">{t('{0} 款', RUNNER_IDS.length)}</span>
        </div>

        <div className={rows.botListWrap} id="bot-list-wrap">
          {RUNNER_IDS.map(id => {
            const rt = tools[id]!
            const info = RUNNER_META[id]
            return (
              <div key={id} className={rows.botItem}>
                <div className={rows.iconWellSm}><RunnerIcon id={id} /></div>
                <div className={rows.botInfo}>
                  <span className={rows.botName}>{info.name}</span>
                  <span className={rows.botCmd}>{info.cmd}</span>
                </div>
                <div className={rows.botSlot}>
                  {rt.status === 'ready' ? (
                    <span className={cn(rows.pillReady, rows.pillReadyBot)}>✓ {t('已就绪')}</span>
                  ) : rt.status === 'installing' ? (
                    <Button type="button" variant="outline" size="xs" className={rows.btnBotFixed} disabled>{rt.percent}%</Button>
                  ) : info.ide && !rt.installable ? (
                    <Button type="button" variant="outline" size="xs" className={rows.btnBotFixed} onClick={() => onOpenExternal(id)}>{t('获取')}</Button>
                  ) : (
                    <Button type="button" variant="outline" size="xs" className={rows.btnBotFixed} onClick={() => onInstall(id)}>{t('安装')}</Button>
                  )}
                </div>
              </div>
            )
          })}
          <div className={rows.botNoteSlot}>
            <Info aria-hidden="true" className="size-[13px] shrink-0" />
            <span className="truncate">{t('更多引擎可在「Bot 机器」自定义 CLI 接入')}</span>
          </div>
        </div>

        <button type="button" className={rows.apiSwitchRow} id="btn-open-api-view" onClick={() => onSwitchMode('api')}>
          <div className={rows.apiSwitchLeft}>
            <span className={rows.apiSwitchTitle}><KeyRound aria-hidden="true" className="size-[13px]" /><span>{t('或配置云端 API Key 直连')}</span></span>
            <span className={rows.apiSwitchSub}>{t('在当前面板原位切换，不改变窗口或卡片尺寸')}</span>
          </div>
          <span className={rows.apiLogos} aria-hidden="true">
            <span className={rows.apiLogoItem}><AnthropicIcon size={13} />Anthropic</span>
            <span className={rows.apiLogoItem}><OpenAIGlyph className="size-[13px]" />OpenAI</span>
            <span className={rows.apiLogoItem}><GeminiGlyph className="size-[13px]" />Gemini</span>
            <span className={rows.apiLogoItem}><GrokGlyph className="size-[13px]" />Grok</span>
          </span>
          <ChevronRight aria-hidden="true" className="size-[15px] shrink-0 text-muted" />
        </button>
      </div>
    </div>
  )
}
