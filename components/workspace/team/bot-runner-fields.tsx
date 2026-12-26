'use client'

import { t } from '@/lib/i18n'
import { MousePointerClick, Zap } from 'lucide-react'
import type { BotRunnerSnapshot } from '@/lib/bot-assist-client'
import { BOT_ENGINE_META, BOT_ENGINE_ORDER } from '@/lib/cloud/bot-templates'
import type { BotEngine, BotReasoningEffort, BotRole, BotTriggerMode } from '@/lib/cloud/types'
import { Field as FormField, FieldLabel } from '@/components/ui/field'
import { Field } from '@/components/ui/form-parts'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { BotEngineIcon } from './bot-engine-avatar'
import { PiInstall } from './pi-install'
import { BotModelFields } from './bot-model-select'

const ROLE_OPTIONS: { value: BotRole; label: string }[] = [
  { value: 'planner', get label() { return t('需求分析') } },
  { value: 'coder', get label() { return t('编码实现') } },
  { value: 'verifier', get label() { return t('测试验收') } },
  { value: 'custom', get label() { return t('自定义') } },
]

export function BotRunnerFields({
  name,
  roleLabel,
  botRole,
  botEngine,
  modelOverride,
  reasoningEffort,
  customCommand,
  triggerMode,
  runnerSnapshot,
  refreshingRunners,
  onChangeName,
  onChangeRoleLabel,
  onSelectRole,
  onSelectEngine,
  onChangeModelOverride,
  onChangeReasoningEffort,
  onChangeCustomCommand,
  onChangeTriggerMode,
  onRefreshRunners,
}: {
  name: string
  roleLabel: string
  botRole: BotRole
  botEngine: BotEngine
  modelOverride: string
  reasoningEffort?: BotReasoningEffort
  customCommand: string
  triggerMode: BotTriggerMode
  runnerSnapshot: BotRunnerSnapshot
  refreshingRunners: boolean
  onChangeName: (value: string) => void
  onChangeRoleLabel: (value: string) => void
  onSelectRole: (role: BotRole) => void
  onSelectEngine: (engine: BotEngine) => void
  onChangeModelOverride: (value: string) => void
  onChangeReasoningEffort: (value: BotReasoningEffort | undefined) => void
  onChangeCustomCommand: (value: string) => void
  onChangeTriggerMode: (mode: BotTriggerMode) => void
  onRefreshRunners?: () => void
}) {
  const engineMeta = BOT_ENGINE_META[botEngine]
  const detected = runnerSnapshot.runners.find(item => item.id === botEngine)
  const roleLabelText = ROLE_OPTIONS.find(item => item.value === botRole)?.label ?? t('自定义')

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id="bot-name" label={t('Bot 名称')} required>
          <Input
            id="bot-name"
            required
            placeholder={t('例如 前端 UI 精修 Bot')}
            value={name}
            onChange={e => onChangeName(e.target.value)}
          />
        </Field>
        <Field id="bot-role-display" label={t('职责标签')}>
          <Input
            id="bot-role-display"
            placeholder={t('如 前端 UI 精修 / 安全审计')}
            value={roleLabel}
            onChange={e => onChangeRoleLabel(e.target.value)}
          />
        </Field>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <Field id="bot-role" label={t('阶段分类')}>
          <Select
            aria-labelledby="bot-role-label"
            className="w-full"
            value={botRole}
            onValueChange={v => onSelectRole(v as BotRole)}
          >
            <SelectTrigger id="bot-role" className="w-full">
              <SelectValue>{roleLabelText}</SelectValue>
            </SelectTrigger>
            <SelectContent className="max-w-64">
              {ROLE_OPTIONS.map(option => (
                <SelectItem key={option.value} value={option.value} textValue={option.label}>
                  <span className="text-sm">{option.label}</span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>

        <FormField className="min-w-0">
          <FieldLabel id="bot-trigger-label">{t('触发方式')}</FieldLabel>
          <Tabs value={triggerMode} onValueChange={v => onChangeTriggerMode(v as BotTriggerMode)}>
            <TabsList aria-labelledby="bot-trigger-label" className="w-full">
              <TabsTrigger value="manual" className="flex-1">
                <MousePointerClick aria-hidden="true" className="size-3.5" />{t('手动确认')}
              </TabsTrigger>
              <TabsTrigger value="auto" className="flex-1">
                <Zap aria-hidden="true" className="size-3.5" />{t('自动唤醒')}
              </TabsTrigger>
            </TabsList>
          </Tabs>
        </FormField>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <FormField className="min-w-0">
          <div className="flex items-center justify-between gap-2">
            <FieldLabel id="bot-engine-label" htmlFor="bot-engine">{t('执行引擎')}</FieldLabel>
            {detected?.available ? (
              <span className="text-[11px] font-medium text-success">{t('已安装')}</span>
            ) : botEngine === 'grok' ? (
              <span className="text-[11px] text-muted">{t('云端 API')}</span>
            ) : runnerSnapshot.runtime === 'desktop' && botEngine !== 'custom' ? (
              <span className="text-[11px] text-muted">{t('未检测到')}</span>
            ) : null}
          </div>
          <Select
            aria-labelledby="bot-engine-label"
            className="w-full"
            value={botEngine}
            onValueChange={v => onSelectEngine(v as BotEngine)}
          >
            <SelectTrigger id="bot-engine" className="w-full">
              <SelectValue>
                <BotEngineIcon engine={botEngine} className="size-3.5" />
                <span className="truncate">{engineMeta.label}</span>
              </SelectValue>
            </SelectTrigger>
            <SelectContent className="max-w-72">
              {BOT_ENGINE_ORDER.map(engine => {
                const meta = BOT_ENGINE_META[engine]
                const runner = runnerSnapshot.runners.find(item => item.id === engine)
                return (
                  <SelectItem key={engine} value={engine} textValue={meta.label}>
                    <div className="flex w-full items-center justify-between gap-2 py-0.5">
                      <span className="flex min-w-0 items-center gap-2">
                        <BotEngineIcon engine={engine} className="size-3.5 shrink-0" />
                        <span className="truncate text-sm font-medium">{meta.label}</span>
                      </span>
                      <span className="shrink-0 text-[11px] text-muted">
                        {runner?.available ? <span className="text-success">{t('已安装')}</span> : meta.runtime}
                      </span>
                    </div>
                  </SelectItem>
                )
              })}
            </SelectContent>
          </Select>
        </FormField>

        <BotModelFields
          botEngine={botEngine}
          modelOverride={modelOverride}
          reasoningEffort={reasoningEffort}
          detectedModels={detected?.detectedModels}
          detectedModel={detected?.detectedModel?.trim() || ''}
          isDesktop={runnerSnapshot.runtime === 'desktop'}
          refreshingRunners={refreshingRunners}
          onChangeModelOverride={onChangeModelOverride}
          onChangeReasoningEffort={onChangeReasoningEffort}
          onRefreshRunners={onRefreshRunners}
        />
      </div>

      {botEngine === 'pi' && !detected?.available && <PiInstall refresh={onRefreshRunners} />}
      {botEngine === 'custom' && (
        <Field id="bot-custom-cmd" label={t('自定义 CLI 命令')}>
          <Input
            id="bot-custom-cmd"
            className="font-mono text-xs"
            placeholder={t('例如 aider --yes --message-file')}
            value={customCommand}
            onChange={e => onChangeCustomCommand(e.target.value)}
          />
        </Field>
      )}

      {detected?.available && (detected.detectedModel || (detected.customGateway && detected.gatewayHost)) ? (
        <p className="truncate text-[11px] text-muted">
          {t('本机已安装')}
          {detected.detectedModel ? <> {t('· 模型')} <span className="font-mono text-foreground/85">{detected.detectedModel}</span></> : null}
          {detected.customGateway && detected.gatewayHost ? t(' · 网关 {0}', detected.gatewayHost) : null}
        </p>
      ) : null}
    </div>
  )
}
