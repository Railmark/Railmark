'use client'

import { t } from '../../../lib/i18n'
import { primaryKey, usePlatform } from '../../../lib/platform'
import { AlertCircle, Sparkles, Undo2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { generateBotDraftClient, type BotRunnerSnapshot } from '../../../lib/bot-assist-client'
import type { BotEngine } from '../../../lib/cloud/types'
import { BOT_ENGINE_LABELS } from '../../../lib/cloud/workflow-templates'
import type { BotDraft } from '../../../lib/mygo-automation'
import { cn, readableError } from '../../../lib/utils'
import { Button } from '../../ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select'
import { Spinner } from '../../ui/spinner'
import { Textarea } from '../../ui/textarea'
import { BotEngineIcon } from './bot-engine-avatar'
import type { BotEditorStep } from './bot-stepper'
import styles from './team-bots.module.scss'

interface ProviderOption {
  id: string
  label: string
  badge?: string
  iconEngine?: BotEngine
}

const DIRECT_ICON_ENGINE: Record<string, BotEngine> = {
  openai: 'codex',
  anthropic: 'claude',
  grok: 'grok',
  gemini: 'gemini',
  custom: 'custom',
}

interface AppliedSummary {
  label: string
  rationale: string
  skillCount: number
  hasPrompt: boolean
}

export function BotAiAssistBar({
  open,
  runnerSnapshot,
  preferredEngine,
  modelOverride,
  currentName,
  currentPrompt,
  canUndo,
  onOpen,
  onClose,
  onJumpStep,
  onApplyDraft,
  onUndoDraft,
}: {
  open: boolean
  runnerSnapshot: BotRunnerSnapshot
  preferredEngine: BotEngine
  modelOverride: string
  currentName: string
  currentPrompt: string
  canUndo: boolean
  onOpen: () => void
  onClose: () => void
  onJumpStep?: (step: BotEditorStep) => void
  onApplyDraft: (draft: BotDraft) => void
  onUndoDraft: () => void
}) {
  const { chord } = usePlatform()
  const directList = (runnerSnapshot.directProviders ?? []).filter(d => d.configured)
  const assistRunners = runnerSnapshot.runners.filter(r => r.available && r.canAssist)
  const preferredDirect = directList.find(d => d.isDefault) ?? directList[0]
  const defaultProvider = assistRunners.find(r => r.id === preferredEngine)?.id
    ?? (preferredDirect ? `api:${preferredDirect.id}` : undefined)
    ?? assistRunners[0]?.id
    ?? 'offline'

  const [provider, setProvider] = useState(defaultProvider)
  const userPickedRef = useRef(false)
  const [goal, setGoal] = useState('')
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState('')
  const [error, setError] = useState('')
  const [appliedInfo, setAppliedInfo] = useState<AppliedSummary>()

  useEffect(() => {
    if (userPickedRef.current) return
    const configuredDirects = (runnerSnapshot.directProviders ?? []).filter(d => d.configured)
    const defaultDirect = configuredDirects.find(d => d.isDefault) ?? configuredDirects[0]
    const firstMatch = runnerSnapshot.runners.find(r => r.available && r.canAssist && r.id === preferredEngine)?.id
      ?? (defaultDirect ? `api:${defaultDirect.id}` : undefined)
      ?? runnerSnapshot.runners.find(r => r.available && r.canAssist)?.id
    if (firstMatch) setProvider(firstMatch)
  }, [runnerSnapshot, preferredEngine])

  useEffect(() => {
    if (!open) return
    const frame = requestAnimationFrame(() => document.getElementById('bot-ai-goal')?.focus())
    return () => cancelAnimationFrame(frame)
  }, [open])

  const providerOptions: ProviderOption[] = [
    ...directList.map(item => ({
      id: `api:${item.id}`,
      label: item.label,
      badge: t('直连 API'),
      iconEngine: DIRECT_ICON_ENGINE[item.id] ?? 'custom',
    })),
    ...assistRunners.map(item => ({
      id: item.id,
      label: BOT_ENGINE_LABELS[item.id as BotEngine] ?? item.id,
      badge: t('本机'),
      iconEngine: item.id as BotEngine,
    })),
    { id: 'offline', label: t('离线推演') },
  ]

  async function handleGenerate(): Promise<void> {
    if (busy) return
    if (!goal.trim()) {
      setError(t('请先描述希望这个 Bot 承担什么职责'))
      document.getElementById('bot-ai-goal')?.focus()
      return
    }
    setBusy(true)
    setError('')
    setProgress(t('正在生成配置草案…'))
    try {
      const result = await generateBotDraftClient(
        {
          provider,
          modelOverride: provider === preferredEngine ? modelOverride : '',
          goal,
          currentName,
          currentPrompt,
          runners: runnerSnapshot.runners,
          directProviders: runnerSnapshot.directProviders,
        },
        message => setProgress(message),
      )
      onApplyDraft(result.draft)
      setAppliedInfo({
        label: result.providerLabel,
        rationale: result.draft.rationale || t('已自动填充配置'),
        skillCount: result.draft.skillIds.length,
        hasPrompt: Boolean(result.draft.botPrompt.trim()),
      })
      onClose()
    } catch (problem) {
      setError(readableError(problem))
    } finally {
      setBusy(false)
      setProgress('')
    }
  }

  if (!open && !appliedInfo) {
    return (
      <div className={cn(styles.assistStrip, 'flex flex-wrap items-center justify-between gap-2')}>
        <div className="flex min-w-0 flex-1 items-center gap-2 text-xs text-muted">
          <Sparkles aria-hidden="true" className="size-3.5 shrink-0 text-accent" />
          <span className="leading-snug">{t('用一句话描述职责，自动填充角色、Skills 与执行规则')}</span>
        </div>
        <Button type="button" size="xs" variant="outline" aria-expanded={false} className="shrink-0" onClick={onOpen}>
          <Sparkles aria-hidden="true" className="size-3 text-accent" />
          <span>{t('AI 生成')}</span>
        </Button>
      </div>
    )
  }

  const activeOption = providerOptions.find(opt => opt.id === provider)
  const activeLabel = activeOption?.label ?? t('离线推演')

  if (!open && appliedInfo) {
    const scopeParts = [
      t('身份'),
      appliedInfo.skillCount > 0 ? `${appliedInfo.skillCount} Skills` : '',
      appliedInfo.hasPrompt ? t('规则') : '',
    ].filter(Boolean)

    return (
      <div className={cn(styles.assistSummary, styles.contextSwap)}>
        <Sparkles aria-hidden="true" className="size-3.5 shrink-0 text-accent" />
        <span className="min-w-0 flex-1 truncate text-xs text-muted">
          <span className="font-medium text-foreground">{appliedInfo.label}</span>
          <span>{t('（已填')} {scopeParts.join(' · ')}）：{appliedInfo.rationale}</span>
        </span>
        <div className="flex shrink-0 items-center gap-0.5">
          {onJumpStep && appliedInfo.skillCount > 0 ? (
            <Button type="button" size="xs" variant="ghost" className="text-muted hover:text-foreground" onClick={() => onJumpStep(1)}>
              {t('看 Skills')}
            </Button>
          ) : null}
          {onJumpStep && appliedInfo.hasPrompt ? (
            <Button type="button" size="xs" variant="ghost" className="text-muted hover:text-foreground" onClick={() => onJumpStep(2)}>
              {t('看规则')}
            </Button>
          ) : null}
          <Button type="button" size="xs" variant="ghost" className="text-muted hover:text-foreground" onClick={onOpen}>
            {t('继续调整')}
          </Button>
          {canUndo ? (
            <Button
              type="button"
              size="xs"
              variant="ghost"
              className="text-muted hover:text-foreground"
              onClick={() => {
                onUndoDraft()
                setAppliedInfo(undefined)
              }}
            >
              <Undo2 aria-hidden="true" className="size-3" />{t('撤销填充')}
            </Button>
          ) : null}
        </div>
      </div>
    )
  }

  return (
    <div className={cn(styles.assistBar, styles.contextSwap, 'space-y-2')}>
      <Textarea
        id="bot-ai-goal"
        rows={2}
        className="w-full"
        aria-label={t('描述想要的 Bot')}
        aria-invalid={error ? 'true' : undefined}
        placeholder={t('描述职责、技能偏好和限制（{0} 生成）…', chord('Enter'))}
        value={goal}
        onChange={e => {
          setGoal(e.target.value)
          if (error) setError('')
        }}
        onKeyDown={e => {
          if (primaryKey(e.nativeEvent) && e.key === 'Enter') { e.preventDefault(); void handleGenerate() }
        }}
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Select aria-label={t('选择 AI 草拟引擎')} value={provider} className="w-40"
          onValueChange={next => { userPickedRef.current = true; setProvider(next) }}>
          <SelectTrigger className="h-7 w-full text-xs">
            <SelectValue>
              {activeOption?.iconEngine ? <BotEngineIcon engine={activeOption.iconEngine} className="size-3.5 shrink-0" />
                : <Sparkles aria-hidden="true" className="size-3.5 shrink-0 text-accent" />}
              <span className="truncate">{activeLabel}</span>
            </SelectValue>
          </SelectTrigger>
          <SelectContent className="max-w-64">
            {providerOptions.map(item => (
              <SelectItem key={item.id} value={item.id} textValue={item.label}>
                <div className="flex w-full items-center justify-between gap-2 py-0.5 text-xs">
                  <span className="flex items-center gap-1.5 font-medium">
                    {item.iconEngine ? <BotEngineIcon engine={item.iconEngine} className="size-3.5 shrink-0" />
                      : <Sparkles aria-hidden="true" className="size-3.5 shrink-0 text-accent" />}
                    <span>{item.label}</span>
                  </span>
                  {item.badge ? <span className={cn('text-[11px]', item.id.startsWith('api:') ? 'text-accent' : 'text-success')}>{item.badge}</span> : null}
                </div>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <div className="flex items-center gap-1.5">
          {busy && progress ? <span role="status" className="text-xs text-muted">{progress}</span> : null}
          <Button type="button" size="xs" variant="ghost" disabled={busy} onClick={onClose}>{t('收起')}</Button>
          <Button type="button" size="xs" variant="secondary" disabled={busy} onClick={() => void handleGenerate()}>
            {busy ? <Spinner className="size-3.5" /> : <Sparkles aria-hidden="true" className="size-3.5 text-accent" />}
            <span>{busy ? t('生成中') : t('生成配置')}</span>
          </Button>
        </div>
      </div>
      {error && (
        <p role="alert" className="flex items-center gap-1.5 text-xs text-danger-soft-foreground">
          <AlertCircle aria-hidden="true" className="size-3.5 shrink-0" />
          <span className="wrap-anywhere">{error}</span>
        </p>
      )}
    </div>
  )
}
