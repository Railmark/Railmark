'use client'

import { t } from '@/lib/i18n'
import { AgentBinding } from '../workspace/kickoff/agent-binding'
import { Chip } from '@heroui/react/chip'
import { ArrowLeft, Check, RefreshCw } from 'lucide-react'
import { useState } from 'react'
import type { BotEngine } from '@/lib/cloud/types'
import { BOT_ENGINE_LABELS } from '@/lib/cloud/workflow-templates'
import { SectionHeader } from '../workspace/shared/section-header'
import { BotEngineIcon } from '../workspace/team/bot-engine-avatar'
import { aiSettingsHeadingId } from '../workspace/shell/use-ai-settings-route'
import { Button } from '../ui/button'
import { Card } from '../ui/card'
import { ErrorLine } from '../ui/form-parts'
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from '../ui/item'
import { Separator } from '../ui/separator'
import { PROVIDERS, providerIds, useAutomationConfiguration } from './automation-settings-state'
import { DirectProvidersSection } from './direct-providers-section'

export function AISettingsPage({ onBack, embedded = false }: { onBack: () => void, embedded?: boolean }) {
  const settings = useAutomationConfiguration()
  const {
    capabilities, provider, directProviders, runners,
    saving, detecting, loading, loadingDirect,
    detectionError, preferenceError, saveError, directError,
    load, detect, detectRunners, saveDirect, setProvider,
  } = settings
  const [feedback, setFeedback] = useState('')

  return (
    <section
      aria-labelledby={embedded ? undefined : aiSettingsHeadingId}
      aria-label={embedded ? t('AI 引擎与模型设置') : undefined}
      className={embedded
        ? '@container rm-enter w-full space-y-5 rounded-[18px] border border-[var(--wb-border,var(--border-subtle))] bg-[var(--wb-shell,var(--surface))] p-4 sm:p-5'
        : '@container rm-enter w-full space-y-5'}
    >
      {!embedded && (
        <header className="space-y-1.5 border-b border-separator pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h1 id={aiSettingsHeadingId} tabIndex={-1} className="text-[length:var(--text-heading-page)] font-semibold tracking-tight outline-none">
              {t('AI 设置')}
            </h1>
            <Button type="button" variant="ghost" size="xs" onClick={onBack} className="text-muted hover:text-foreground">
              <ArrowLeft aria-hidden="true" />{t('返回工作区')}
            </Button>
          </div>
          <p className="text-xs text-muted">
            {t('官方 SDK / API 直连用于文档解析与轻量草拟；本地 Agent Runner 用于代码改动与多仓校验。')}
          </p>
        </header>
      )}

      <AgentBinding />
      <div className="grid grid-cols-1 items-start gap-6 @min-[82rem]:grid-cols-2">
        <DirectProvidersSection
          providers={directProviders}
          loading={loadingDirect}
          error={directError}
          onSave={saveDirect}
        />

        <Separator isDecorative className="@min-[82rem]:hidden" />

        <section aria-labelledby="ai-providers-heading" className="min-w-0 space-y-2.5">
        <SectionHeader
          id="ai-providers-heading"
          title={t('轨道二 · 本地 Agent Runner')}
          actions={
            <Button type="button" variant="ghost" size="sm" className="text-muted hover:text-foreground"
              isPending={detecting || loading} disabled={detecting || loading}
              onClick={() => {
                if (detecting || loading) return
                setFeedback('')
                void load()
                void detect()
                void detectRunners()
              }}>
              {detecting || loading ? t('正在检测…') : <><RefreshCw aria-hidden="true" />{t('重新检测')}</>}
            </Button>
          }
        />
        <p className="text-xs text-muted">
          {t('在隔离 Worktree / 副本中修改代码与执行项目测试时，复用本机已登录订阅的 Agent CLI。')}
        </p>
        {preferenceError && <ErrorLine message={t('无法读取 AI 设置：{0}', preferenceError)} />}
        {detectionError && <ErrorLine message={t('无法检测 CLI：{0}', detectionError)} />}
        {saveError && <ErrorLine message={t('无法保存默认工具：{0}', saveError)} />}
        <Card variant="default" className="gap-0 overflow-hidden border border-[var(--wb-border,var(--border))] bg-[var(--wb-card,var(--surface))] p-0 shadow-none">
          <ItemGroup className="gap-0 divide-y divide-[var(--wb-divider,var(--separator))]">
            {providerIds.map(id => {
              const tool = capabilities?.providers.find(item => item.id === id)
              const selected = id === provider
              const pending = saving === id
              const description = id === 'claude' ? t('使用本机 Claude Code 的模型和网关配置') : t('使用本机 Codex CLI 的登录凭据')
              const statusLabel = detecting ? t('检测中') : tool ? (tool.available ? t('已安装') : t('未找到 CLI')) : t('待检测')
              return (
                <Item key={id} role="listitem" size="sm" tabIndex={-1} id={`ai-tool-${id}`}
                  className="gap-3 rounded-none border-x-0 border-t-0 px-3.5 py-2 transition-colors motion-reduce:transition-none data-[active=true]:bg-default/30"
                  data-active={selected}>
                  <ItemMedia className="self-center text-muted">
                    <BotEngineIcon engine={id === 'claude' ? 'claude' : 'codex'} className="size-4" />
                  </ItemMedia>
                  <ItemContent className="min-w-36 gap-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <ItemTitle>{PROVIDERS[id]}</ItemTitle>
                      {tool?.model && (
                        <Chip size="sm" variant="secondary">
                          <Chip.Label className="font-mono text-[11px]">{t('模型')} {tool.model}</Chip.Label>
                        </Chip>
                      )}
                      {tool?.customGateway && (
                        <Chip size="sm" variant="secondary">
                          <Chip.Label className="text-[11px]">{t('自定义网关')}</Chip.Label>
                        </Chip>
                      )}
                    </div>
                    <ItemDescription className="line-clamp-none text-muted [text-wrap:pretty]">{description}</ItemDescription>
                  </ItemContent>
                  <ItemActions className="ms-auto shrink-0 self-center items-center gap-2">
                    <Chip size="sm" variant={tool?.available ? 'soft' : 'secondary'} color={tool?.available ? 'success' : undefined}>
                      <Chip.Label>{statusLabel}</Chip.Label>
                    </Chip>
                    {selected ? (
                      <Chip size="sm" variant="soft" color="accent" className="min-w-19 justify-center gap-1">
                        <Check aria-hidden="true" className="size-3 shrink-0" />
                        <Chip.Label>{t('默认')}</Chip.Label>
                      </Chip>
                    ) : tool?.available ? (
                      <Button type="button" size="xs" variant="outline" className="min-w-19"
                        aria-label={pending ? t('正在保存') : t('将 {0} 设为默认', PROVIDERS[id])}
                        isPending={pending}
                        disabled={!provider || detecting || !!saving}
                        onClick={async () => {
                          if (!provider || !tool?.available || detecting || saving) return
                          setFeedback('')
                          if (await setProvider(id)) {
                            setFeedback(t('默认工具已切换为 {0}', PROVIDERS[id]))
                            document.getElementById(`ai-tool-${id}`)?.focus({ preventScroll: true })
                          }
                        }}>{pending ? t('正在保存…') : t('设为默认')}</Button>
                    ) : null}
                  </ItemActions>
                </Item>
              )
            })}
          </ItemGroup>
        </Card>

        {runners.filter(item => item.id !== 'codex' && item.id !== 'claude').length > 0 && (
          <div className="space-y-2 border-t border-separator/70 pt-3">
            <p className="text-xs font-medium text-muted">{t('其余本地 Bot 编排引擎探测')}</p>
            <div className="flex flex-wrap gap-1.5">
              {runners
                .filter(item => item.id !== 'codex' && item.id !== 'claude')
                .map(item => (
                <Chip key={item.id} size="sm" variant="soft" color={item.available ? 'success' : 'default'}
                  className={item.available ? 'gap-1.5' : 'gap-1.5 border border-border/80 text-muted'}>
                  <BotEngineIcon engine={item.id as BotEngine} className="size-3" />
                  <Chip.Label className="text-[11px]">
                    {BOT_ENGINE_LABELS[item.id as BotEngine] ?? item.id}
                    {item.detectedModel
                      ? ` · ${item.detectedModel}`
                      : item.available
                        ? t(' · 已安装')
                        : capabilities ? t(' · 未安装') : t(' · 待检测')}
                  </Chip.Label>
                </Chip>
              ))}
            </div>
          </div>
        )}
        <p role="status" className="sr-only">{feedback}</p>
        </section>
      </div>
    </section>
  )
}
