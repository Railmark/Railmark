'use client'

import { t } from '@/lib/i18n'
import { RefreshCw } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import {
  validPiModel,
  BOT_REASONING_META,
  getSupportedReasoningEfforts,
  type BotReasoningChoice,
} from '@/lib/cloud/bot-model-options'
import { BOT_ENGINE_META, BOT_ENGINE_MODELS } from '@/lib/cloud/bot-templates'
import type { BotEngine, BotReasoningEffort } from '@/lib/cloud/types'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Field as FormField, FieldLabel } from '@/components/ui/field'
import { Field } from '@/components/ui/form-parts'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import styles from './team-bots.module.scss'

const CUSTOM_MODEL_KEY = '__custom__'
const DEFAULT_MODEL_KEY = '__default__'

interface ModelListItem {
  value: string
  label: string
  tag?: string
  mono?: boolean
  tagSuccess?: boolean
  muted?: boolean
}

export function BotModelFields({
  botEngine,
  modelOverride,
  reasoningEffort,
  detectedModel,
  detectedModels = [],
  isDesktop,
  refreshingRunners,
  onChangeModelOverride,
  onChangeReasoningEffort,
  onRefreshRunners,
}: {
  botEngine: BotEngine
  modelOverride: string
  reasoningEffort?: BotReasoningEffort
  detectedModel: string
  detectedModels?: string[]
  isDesktop: boolean
  refreshingRunners: boolean
  onChangeModelOverride: (value: string) => void
  onChangeReasoningEffort: (value: BotReasoningEffort | undefined) => void
  onRefreshRunners?: () => void
}) {
  const local = botEngine === 'pi' && isDesktop ? [...new Set([detectedModel, ...detectedModels].filter(Boolean))] : []
  const presets = BOT_ENGINE_MODELS[botEngine].filter(item => !local.includes(item.value))
  const knownValues = new Set<string>([
    ...local,
    ...presets.map(item => item.value),
    ...(detectedModel ? [detectedModel] : []),
  ])
  const trimmed = modelOverride.trim()
  const isUnknownOverride = trimmed.length > 0 && !knownValues.has(trimmed)
  const [customMode, setCustomMode] = useState(isUnknownOverride)
  const prevEngineRef = useRef(botEngine)

  useEffect(() => {
    if (prevEngineRef.current !== botEngine) {
      prevEngineRef.current = botEngine
      setCustomMode(isUnknownOverride)
      return
    }
    if (isUnknownOverride) {
      setCustomMode(true)
    }
  }, [botEngine, isUnknownOverride])

  const defaultLabel = botEngine === 'pi' ? [t('沿用 Pi 默认'), detectedModel].filter(Boolean).join(' · ')
    : botEngine === 'grok'
    ? t('默认模型')
    : detectedModel
      ? t('沿用 CLI 默认 ({0})', detectedModel)
      : t('沿用 CLI 默认')

  const selectValue = customMode || isUnknownOverride
    ? CUSTOM_MODEL_KEY
    : trimmed || DEFAULT_MODEL_KEY

  const matchedPreset = presets.find(item => item.value === selectValue)
  const selectedLabel = selectValue === DEFAULT_MODEL_KEY
    ? defaultLabel
    : selectValue === CUSTOM_MODEL_KEY
      ? (trimmed ? t('自定义 · {0}', trimmed) : t('自定义模型 ID'))
      : matchedPreset?.label ?? selectValue

  const modelOptions: ModelListItem[] = [
    { value: DEFAULT_MODEL_KEY, label: defaultLabel },
    ...local.map(value => ({ value, label: value, tag: t('本机已配'), tagSuccess: true, mono: true })),
    ...(botEngine !== 'pi' && detectedModel && !presets.some(p => p.value === detectedModel)
      ? [{ value: detectedModel, label: detectedModel, tag: t('本机检测'), mono: true, tagSuccess: true }]
      : []),
    ...presets.map(item => ({ value: item.value, label: item.label, tag: item.tag })),
    { value: CUSTOM_MODEL_KEY, label: t('自定义模型 ID…'), muted: true },
  ]

  function handleChange(next: string): void {
    if (next === DEFAULT_MODEL_KEY) {
      setCustomMode(false)
      onChangeModelOverride('')
      return
    }
    if (next === CUSTOM_MODEL_KEY) {
      setCustomMode(true)
      requestAnimationFrame(() => {
        const input = document.getElementById('bot-model-custom') as HTMLInputElement | null
        if (!input) return
        input.focus()
        if (input.value) input.select()
      })
      return
    }
    setCustomMode(false)
    onChangeModelOverride(next)
  }

  const supportedEfforts = getSupportedReasoningEfforts(botEngine, trimmed || detectedModel)
  const activeChoice: BotReasoningChoice = reasoningEffort && supportedEfforts.includes(reasoningEffort)
    ? reasoningEffort
    : 'default'
  const effortMeta = BOT_REASONING_META[activeChoice]

  return (
    <>
      <FormField className="min-w-0">
        <div className="flex items-center justify-between gap-2">
          <FieldLabel id="bot-model-label" htmlFor="bot-model">{t('模型')}</FieldLabel>
          {isDesktop && onRefreshRunners ? (
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              aria-label={t('重新检测本机 CLI')}
              title={t('重新检测本机 CLI')}
              disabled={refreshingRunners}
              className="-my-1 size-5 text-muted hover:text-foreground"
              onClick={onRefreshRunners}
            >
              <RefreshCw aria-hidden="true" className={cn('size-3', refreshingRunners && 'animate-spin')} />
            </Button>
          ) : null}
        </div>
        <Select
          aria-labelledby="bot-model-label"
          className="w-full"
          value={selectValue}
          onValueChange={handleChange}
        >
          <SelectTrigger id="bot-model" className="w-full">
            <SelectValue>
              <span className="truncate">{selectedLabel}</span>
            </SelectValue>
          </SelectTrigger>
          <SelectContent className="max-h-72 min-w-56 max-w-80">
            {modelOptions.map(item => (
              <SelectItem key={item.value} value={item.value} textValue={`${item.label} ${item.value}`}>
                <div className="flex w-full items-center justify-between gap-2">
                  <span className={cn(
                    'truncate',
                    item.mono ? 'font-mono text-xs' : 'text-sm',
                    item.muted && 'text-muted',
                  )}>
                    {item.label}
                  </span>
                  {item.tag ? (
                    <span className={cn('shrink-0 text-[11px]', item.tagSuccess ? 'text-success' : 'text-muted')}>
                      {item.tag}
                    </span>
                  ) : null}
                </div>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </FormField>

      {customMode || isUnknownOverride ? (
        <div className="sm:col-span-2">
          <Field id="bot-model-custom" label={t('自定义模型 ID')}>
            <Input
              id="bot-model-custom"
              className="font-mono text-xs"
              placeholder={botEngine === 'pi' ? BOT_ENGINE_META.pi.modelPlaceholder : t('输入完整模型 ID，如 deepseek-reasoner')}
              value={modelOverride}
              onChange={e => onChangeModelOverride(e.target.value)}
            />
          </Field>
          {botEngine === 'pi' && trimmed && !validPiModel(trimmed) &&
            <p role="alert" className="text-xs text-danger">{t('请输入有效的 provider/model')}</p>}
        </div>
      ) : null}

      <div className="sm:col-span-2">
        <FormField className="min-w-0">
          <div className="flex flex-col gap-0.5 sm:flex-row sm:items-center sm:justify-between sm:gap-2">
            <FieldLabel id="bot-effort-label" className="shrink-0 whitespace-nowrap">{t('思考等级')}</FieldLabel>
            <span key={activeChoice} className={cn(styles.contextSwap, 'text-[11px] leading-snug text-muted sm:truncate')}>
              {effortMeta.description}
            </span>
          </div>
          <Tabs
            value={activeChoice}
            onValueChange={v => onChangeReasoningEffort(v === 'default' ? undefined : v as BotReasoningEffort)}
          >
            <TabsList aria-labelledby="bot-effort-label" className="w-full">
              {supportedEfforts.map(choice => (
                <TabsTrigger key={choice} value={choice} className="flex-1 justify-center px-1.5 text-xs whitespace-nowrap">
                  {BOT_REASONING_META[choice].label}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        </FormField>
      </div>
    </>
  )
}
