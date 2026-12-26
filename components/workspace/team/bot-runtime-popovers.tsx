'use client'

import { Button } from '@heroui/react/button'
import { Check, Copy, RefreshCw, X } from 'lucide-react'
import { useState, type RefObject } from 'react'
import type { BotRunnerSnapshot } from '@/lib/bot-assist-client'
import { BOT_ENGINE_META, BOT_ENGINE_MODELS, BOT_ENGINE_ORDER } from '@/lib/cloud/bot-templates'
import { copyToClipboard } from '@/lib/cloud/runtime'
import type { BotEngine, BotReasoningEffort, TeamSquad } from '@/lib/cloud/types'
import { t } from '@/lib/i18n'
import { BotAnchoredPopover } from './bot-anchored-popover'
import { BotEngineIcon } from './bot-engine-avatar'
import { BotModelFields } from './bot-model-select'
import { PiInstall } from './pi-install'
import { BotReasoningSlider } from './bot-reasoning-slider'
import styles from './team-bots-popovers.module.scss'

const pillStyle = (active: boolean) => ({
  background: active ? 'var(--accent-soft)' : 'var(--bot-card)',
  color: active ? 'var(--accent-soft-foreground)' : 'var(--muted)',
})

export function BotEngineConfigPopover({
  open,
  anchor,
  botEngine,
  modelOverride,
  reasoningEffort,
  customCommand,
  runnerSnapshot,
  onSelectEngine,
  onChangeModelOverride,
  onChangeReasoningEffort,
  onChangeCustomCommand,
  onClose,
}: {
  open: boolean
  anchor: RefObject<HTMLElement | null>
  botEngine: BotEngine
  modelOverride: string
  reasoningEffort?: BotReasoningEffort
  customCommand: string
  runnerSnapshot: BotRunnerSnapshot
  onSelectEngine: (engine: BotEngine) => void
  onChangeModelOverride: (model: string) => void
  onChangeReasoningEffort: (effort: BotReasoningEffort | undefined) => void
  onChangeCustomCommand: (cmd: string) => void
  onClose: () => void
}) {
  const [copyResult, setCopyResult] = useState<'copied' | 'failed'>()

  const detected = runnerSnapshot.runners.find(item => item.id === botEngine)
  const isUnready = runnerSnapshot.runtime === 'desktop' && botEngine !== 'grok' && botEngine !== 'custom' && !detected?.available
  const installCmd = botEngine === 'gemini' ? 'npm install -g @google/gemini-cli' : ''
  const models = BOT_ENGINE_MODELS[botEngine] ?? []

  const copyInstall = async () => {
    if (!installCmd) return
    try { await copyToClipboard(installCmd); setCopyResult('copied') } catch { setCopyResult('failed') }
    window.setTimeout(() => setCopyResult(undefined), 1600)
  }

  return (
    <BotAnchoredPopover open={open} anchor={anchor} placement="top start" onClose={onClose}
      label={t('配置执行器与模型')} className={styles.engineCfgPopover}>
      <div className={styles.runtimePopoverBody}>
        <div className={styles.popoverHead}>
          <span className="text-[13px] font-semibold">{t('执行器与模型配置')}</span>
          <button type="button" aria-label={t('关闭配置')} className="inline-grid size-6 place-items-center rounded-full text-muted hover:text-foreground" onClick={onClose}>
            <X className="size-3.5" aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-2">
          <div className={styles.cfgSectionLabel}>{t('CLI 执行引擎')}</div>
          <div className={styles.engineGrid}>
            {BOT_ENGINE_ORDER.map(engine => {
              const meta = BOT_ENGINE_META[engine]
              const runner = runnerSnapshot.runners.find(r => r.id === engine)
              const ok = Boolean(runner?.available || engine === 'grok' || engine === 'custom' )
              return (
                <button key={engine} type="button" aria-selected={botEngine === engine} className={styles.engineOption} onClick={() => onSelectEngine(engine)}>
                  <span className="flex min-w-0 items-center gap-1.5">
                    <BotEngineIcon engine={engine} className="size-3.5 shrink-0" />
                    <span className="truncate">{meta.label}</span>
                  </span>
                  <span className="size-1.5 shrink-0 rounded-full" style={{ background: ok ? 'var(--success)' : 'var(--warning)' }} />
                </button>
              )
            })}
          </div>
          {isUnready && installCmd ? (
            <div className={styles.copyCodeRow}>
              <code className="truncate font-mono text-[11px]">{installCmd}</code>
              <button type="button" className="inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px]" onClick={() => void copyInstall()}>
                {copyResult === 'copied' ? <Check className="size-3" aria-hidden="true" /> : <Copy className="size-3" aria-hidden="true" />}
                <span aria-live="polite">{copyResult === 'copied' ? t('已复制') : copyResult === 'failed' ? t('复制失败') : t('复制命令')}</span>
              </button>
            </div>
          ) : null}
        </div>

        {botEngine === 'pi' ? <>
          {!detected?.available && <PiInstall refresh={runnerSnapshot.refresh} />}
          <BotModelFields botEngine={botEngine} modelOverride={modelOverride} reasoningEffort={reasoningEffort}
            detectedModel={detected?.detectedModel || ''} detectedModels={detected?.detectedModels}
            isDesktop={runnerSnapshot.runtime === 'desktop'} refreshingRunners={false} onRefreshRunners={runnerSnapshot.refresh}
            onChangeModelOverride={onChangeModelOverride} onChangeReasoningEffort={onChangeReasoningEffort} />
        </> : <>
        <div className="space-y-1.5">
          <div className={styles.cfgSectionLabel}>{t('模型选择')}</div>
          {models.length > 0 ? (
            <div className="flex flex-wrap gap-1">
              <button type="button" aria-pressed={!modelOverride.trim()} className="rounded-full px-2.5 py-0.5 text-[11px]"
                style={pillStyle(!modelOverride.trim())} onClick={() => onChangeModelOverride('')}>
                {t('默认模型')}
              </button>
              {models.slice(0, 6).map(m => (
                <button key={m.value} type="button" aria-pressed={modelOverride === m.value} className="rounded-full px-2.5 py-0.5 text-[11px]"
                  style={pillStyle(modelOverride === m.value)} onClick={() => onChangeModelOverride(m.value)}>
                  {m.label}
                </button>
              ))}
            </div>
          ) : null}
          <input aria-label={t('自定义模型 ID')} className={styles.fieldPill}
            placeholder={BOT_ENGINE_META[botEngine].modelPlaceholder} value={modelOverride}
            onChange={e => onChangeModelOverride(e.target.value)} />
        </div>

        <BotReasoningSlider engine={botEngine} modelId={modelOverride}
          effort={reasoningEffort} onChange={onChangeReasoningEffort} />
        </>}

        {botEngine === 'custom' ? (
          <div className="space-y-1">
            <div className={styles.cfgSectionLabel}>{t('自定义 CLI 命令')}</div>
            <input aria-label={t('自定义 CLI 命令')} className={styles.fieldPill} placeholder="aider --yes --message-file"
              value={customCommand} onChange={e => onChangeCustomCommand(e.target.value)} />
          </div>
        ) : null}

        <div className={styles.popoverFoot}>
          <Button size="sm" variant="primary" className="rounded-full px-4" onPress={onClose}>{t('完成配置')}</Button>
        </div>
      </div>
    </BotAnchoredPopover>
  )
}

export function BotRunnerHealthPopover({
  open,
  anchor,
  runnerSnapshot,
  refreshing,
  onRefresh,
  onClose,
}: {
  open: boolean
  anchor: RefObject<HTMLElement | null>
  runnerSnapshot: BotRunnerSnapshot
  refreshing: boolean
  onRefresh: () => void
  onClose: () => void
}) {
  const rows = runnerSnapshot.runtime === 'desktop' && runnerSnapshot.runners.length > 0
    ? runnerSnapshot.runners
    : BOT_ENGINE_ORDER.filter(e => e !== 'custom' && e !== 'grok').map(id => ({ id, available: false, detectedModel: '', version: '' }))

  return (
    <BotAnchoredPopover open={open} anchor={anchor} placement="bottom end" onClose={onClose}
      label={t('本机执行引擎诊断')} className={styles.runnerPopover}>
      <div className={styles.runtimePopoverBody}>
        <div className={styles.popoverHead}>
          <span className="text-[13px] font-semibold">{t('本机执行引擎诊断')}</span>
          <div className="flex items-center gap-1">
            <button type="button" disabled={refreshing} aria-label={t('重新扫描本机 CLI')}
              className="inline-flex h-6 items-center gap-1 rounded-full px-2 text-[11px] text-muted hover:text-foreground" onClick={onRefresh}>
              <RefreshCw className={`size-3 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>{t('重新扫描')}</span>
            </button>
            <button type="button" aria-label={t('关闭诊断')} className="inline-grid size-6 place-items-center rounded-full text-muted hover:text-foreground" onClick={onClose}>
              <X className="size-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
        <div className="space-y-1.5">
          {rows.map(item => (
            <div key={item.id} className={styles.runnerRow}>
              <span className="flex min-w-0 items-center gap-2">
                <BotEngineIcon engine={item.id as BotEngine} className="size-3.5 shrink-0" />
                <span className="truncate text-xs font-medium">{BOT_ENGINE_META[item.id as BotEngine]?.label ?? item.id}</span>
              </span>
              <span className="shrink-0 text-[11px]" style={{ color: item.available ? 'var(--success)' : 'var(--muted)' }}>
                {item.available ? (item.detectedModel || t('已安装')) : runnerSnapshot.runtime === 'desktop' ? t('未检测到') : t('浏览器预览')}
              </span>
            </div>
          ))}
        </div>
      </div>
    </BotAnchoredPopover>
  )
}

export function BotSquadsPopover({
  open,
  anchor,
  botName,
  squads,
  selectedSquadIds,
  busySquadId,
  onToggleSquad,
  onClose,
}: {
  open: boolean
  anchor: RefObject<HTMLElement | null>
  botName: string
  squads: TeamSquad[]
  selectedSquadIds: Set<number>
  busySquadId?: number
  onToggleSquad: (squadId: number) => void
  onClose: () => void
}) {

  return (
    <BotAnchoredPopover open={open} anchor={anchor} placement="bottom end" onClose={onClose}
      label={t('调整 {0} 所属小团队', botName)} className={styles.squadPopover}>
      <div className={styles.runtimePopoverBody}>
        <div className={styles.popoverHead}>
          <span className="text-[13px] font-semibold">{t('所属小团队')}</span>
          <button type="button" aria-label={t('关闭小团队调整')} className="inline-grid size-6 place-items-center rounded-full text-muted hover:text-foreground" onClick={onClose}>
            <X className="size-3.5" aria-hidden="true" />
          </button>
        </div>
        <div className="space-y-1.5">
          {squads.length === 0 ? (
            <p className="py-2 text-center text-xs text-muted">{t('暂无小团队可绑定')}</p>
          ) : squads.map(sq => {
            const checked = selectedSquadIds.has(sq.id)
            return (
              <button key={sq.id} type="button" role="checkbox" aria-checked={checked} disabled={busySquadId === sq.id}
                className={styles.squadRow} onClick={() => onToggleSquad(sq.id)}>
                <span className="flex min-w-0 items-center gap-2">
                  <span className={styles.squadCheck} data-checked={checked ? 'true' : undefined}>
                    {checked ? <Check className="size-3" aria-hidden="true" /> : null}
                  </span>
                  <span className="truncate text-xs font-medium">{sq.name}</span>
                </span>
                <span className="shrink-0 font-mono text-[11px] text-muted">{sq.issuePrefix}</span>
              </button>
            )
          })}
        </div>
        <div className={styles.popoverFoot}>
          <span className="text-[11px] text-muted">{t('已加入 {0}/{1} 个小团队', selectedSquadIds.size, squads.length)}</span>
          <Button size="sm" variant="secondary" className="rounded-full px-3.5" onPress={onClose}>{t('完成')}</Button>
        </div>
      </div>
    </BotAnchoredPopover>
  )
}
