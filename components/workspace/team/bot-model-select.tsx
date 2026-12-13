'use client'

import { RefreshCw } from 'lucide-react'
import { useEffect, useState } from 'react'
import { BOT_ENGINE_MODELS } from '../../../lib/cloud/bot-templates'
import type { BotEngine } from '../../../lib/cloud/types'
import { cn } from '../../../lib/utils'
import { Button } from '../../ui/button'
import { Field as FormField, FieldLabel } from '../../ui/field'
import { Field } from '../../ui/form-parts'
import { Input } from '../../ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select'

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
  detectedModel,
  isDesktop,
  refreshingRunners,
  onChangeModelOverride,
  onRefreshRunners,
}: {
  botEngine: BotEngine
  modelOverride: string
  detectedModel: string
  isDesktop: boolean
  refreshingRunners: boolean
  onChangeModelOverride: (value: string) => void
  onRefreshRunners?: () => void
}) {
  const presets = BOT_ENGINE_MODELS[botEngine]
  const knownValues = new Set<string>([
    ...presets.map(item => item.value),
    ...(detectedModel ? [detectedModel] : []),
  ])
  const trimmed = modelOverride.trim()
  const isUnknownOverride = trimmed.length > 0 && !knownValues.has(trimmed)
  const [customMode, setCustomMode] = useState(isUnknownOverride)

  useEffect(() => {
    setCustomMode(isUnknownOverride)
  }, [botEngine, isUnknownOverride])

  const defaultLabel = botEngine === 'grok'
    ? '默认模型'
    : detectedModel
      ? `沿用 CLI 默认 (${detectedModel})`
      : '沿用 CLI 默认'

  const selectValue = customMode || isUnknownOverride
    ? CUSTOM_MODEL_KEY
    : trimmed || DEFAULT_MODEL_KEY

  const matchedPreset = presets.find(item => item.value === selectValue)
  const selectedLabel = selectValue === DEFAULT_MODEL_KEY
    ? defaultLabel
    : selectValue === CUSTOM_MODEL_KEY
      ? (trimmed || '自定义模型 ID')
      : matchedPreset?.label ?? selectValue

  const modelOptions: ModelListItem[] = [
    { value: DEFAULT_MODEL_KEY, label: defaultLabel },
    ...(detectedModel && !presets.some(p => p.value === detectedModel)
      ? [{ value: detectedModel, label: detectedModel, tag: '本机检测', mono: true, tagSuccess: true }]
      : []),
    ...presets.map(item => ({ value: item.value, label: item.label, tag: item.tag })),
    { value: CUSTOM_MODEL_KEY, label: '自定义模型 ID…', muted: true },
  ]

  function handleChange(next: string): void {
    if (next === DEFAULT_MODEL_KEY) {
      setCustomMode(false)
      onChangeModelOverride('')
      return
    }
    if (next === CUSTOM_MODEL_KEY) {
      setCustomMode(true)
      requestAnimationFrame(() => document.getElementById('bot-model-custom')?.focus())
      return
    }
    setCustomMode(false)
    onChangeModelOverride(next)
  }

  return (
    <>
      <FormField className="min-w-0">
        <div className="flex items-center justify-between gap-2">
          <FieldLabel id="bot-model-label" htmlFor="bot-model">模型</FieldLabel>
          {isDesktop && onRefreshRunners ? (
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              aria-label="重新检测本机 CLI"
              title="重新检测本机 CLI"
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
          <SelectContent className="max-w-72">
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
          <Field id="bot-model-custom" label="自定义模型 ID">
            <Input
              id="bot-model-custom"
              className="font-mono text-xs"
              placeholder="输入完整模型 ID，如 deepseek-reasoner"
              value={modelOverride}
              onChange={e => onChangeModelOverride(e.target.value)}
            />
          </Field>
        </div>
      ) : null}
    </>
  )
}
