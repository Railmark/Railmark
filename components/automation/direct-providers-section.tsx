'use client'

import { Skeleton } from '@heroui/react/skeleton'
import { LoadingSwap } from '../workspace/shared/loading-swap'
import { t } from '@/lib/i18n'
import { Chip } from '@heroui/react/chip'
import { Check, Cloud, KeyRound, PlugZap, Settings2, Star, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { isDesktopRuntime } from '@/lib/cloud/runtime'
import type { BotEngine } from '@/lib/cloud/types'
import { Automation, type DirectProviderInput, type DirectProviderStatus } from '@/lib/mygo-automation'
import { readableError } from '@/lib/utils'
import { Button } from '../ui/button'
import { Card } from '../ui/card'
import { ErrorLine, Field } from '../ui/form-parts'
import { Input } from '../ui/input'
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from '../ui/item'
import { SectionHeader } from '../workspace/shared/section-header'
import { BotEngineIcon } from '../workspace/team/bot-engine-avatar'

const ICON_MAP: Record<string, BotEngine | undefined> = {
  openai: 'codex',
  anthropic: 'claude',
  grok: 'grok',
  gemini: 'gemini',
  custom: 'custom',
}

interface DirectProvidersSectionProps {
  providers: DirectProviderStatus[]
  loading: boolean
  error: string
  onSave: (input: DirectProviderInput) => Promise<boolean>
}

export function DirectProvidersSection({ providers, loading, error, onSave }: DirectProvidersSectionProps) {
  const desktop = isDesktopRuntime()
  const [editingId, setEditingId] = useState<string>()
  const [apiKey, setApiKey] = useState('')
  const [baseUrl, setBaseUrl] = useState('')
  const [model, setModel] = useState('')
  const [saving, setSaving] = useState(false)
  const [testingId, setTestingId] = useState<string>()
  const [testNotice, setTestNotice] = useState<{ id: string; ok: boolean; text: string }>()

  function openEditor(item: DirectProviderStatus): void {
    if (editingId === item.id) {
      setEditingId(undefined)
      return
    }
    setEditingId(item.id)
    setApiKey('')
    setBaseUrl(item.baseUrl)
    setModel(item.model)
    setTestNotice(undefined)
  }

  async function save(item: DirectProviderStatus, clearKey = false, makeDefault = item.isDefault): Promise<void> {
    setSaving(true)
    setTestNotice(undefined)
    try {
      const ok = await onSave({
        id: item.id,
        apiKey: clearKey ? '' : apiKey,
        clearKey,
        baseUrl: clearKey ? item.baseUrl : baseUrl,
        model: clearKey ? item.model : model,
        default: makeDefault,
      })
      if (ok && !clearKey) {
        setApiKey('')
        setEditingId(undefined)
      }
    } finally {
      setSaving(false)
    }
  }

  async function runTest(id: string): Promise<void> {
    if (!desktop || testingId) return
    setTestingId(id)
    setTestNotice(undefined)
    try {
      const msg = await Automation.testDirectProvider(id)
      setTestNotice({ id, ok: true, text: msg })
    } catch (problem) {
      setTestNotice({ id, ok: false, text: readableError(problem) })
    } finally {
      setTestingId(undefined)
    }
  }

  return (
    <section aria-labelledby="ai-direct-heading" className="space-y-2.5">
      <SectionHeader
        id="ai-direct-heading"
        title={t('轨道一 · 官方 SDK / API 直连')}
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted">{t('文档草稿、Bot 润色与轻量推理，密钥仅保存在本地。')}</p>
        {!desktop && (
          <Chip size="sm" variant="secondary" className="text-muted">
            <Chip.Label className="text-[11px]">{t('网页预览只读 · 请在桌面端配置密钥与直连测试')}</Chip.Label>
          </Chip>
        )}
      </div>
      {error && <ErrorLine message={error} />}
      <Card variant="default" className="gap-0 overflow-hidden border border-border/70 p-0 shadow-none">
        <LoadingSwap loading={loading && !providers.length && !error} label={t('正在读取…')} fallback={
          <div className="divide-y divide-border/70">
            {Object.keys(ICON_MAP).map(id => <div key={id} className="flex items-center gap-3 px-3.5 py-2">
              <Skeleton animationType="none" className="size-4" />
              <div className="grid min-h-10 flex-1 content-center gap-2">
                <Skeleton animationType="none" className="h-3 w-24" />
                <Skeleton animationType="none" className="h-2 w-3/5" />
              </div>
              <Skeleton animationType="none" className="h-7 w-16 rounded-full" />
            </div>)}
          </div>
        }>
          <ItemGroup className="gap-0 divide-y divide-border/70">
            {providers.map(item => {
              const expanded = editingId === item.id
              const engineIcon = ICON_MAP[item.id]
              const testing = testingId === item.id
              return (
                <div key={item.id} className="divide-y divide-border/50">
                  <Item role="listitem" size="sm" className="gap-3 rounded-none border-0 px-3.5 py-2">
                    <ItemMedia className="self-start pt-0.5 text-muted">
                      {engineIcon ? <BotEngineIcon engine={engineIcon} className="size-4" /> : <Cloud className="size-4" />}
                    </ItemMedia>
                    <ItemContent className="min-w-40 gap-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <ItemTitle>{item.label}</ItemTitle>
                        {item.isDefault && (
                          <Chip size="sm" variant="soft" color="accent" className="gap-1">
                            <Star aria-hidden="true" className="size-2.5" />
                            <Chip.Label className="text-[11px]">{t('默认直连')}</Chip.Label>
                          </Chip>
                        )}
                      </div>
                      <ItemDescription className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-xs text-muted">
                        <span>{t('模型')} {item.model || t('未指定')}</span>
                        {item.baseUrl && <span>· {item.baseUrl}</span>}
                        {item.keyHint && <span>· {item.fromEnv ? t('环境变量') : 'Key'} {item.keyHint}</span>}
                      </ItemDescription>
                    </ItemContent>
                    <ItemActions className="ms-auto shrink-0 items-center gap-1.5">
                      <Chip size="sm" variant={item.configured ? 'soft' : 'secondary'} color={item.configured ? 'success' : undefined}
                        className={!item.configured ? 'text-muted' : undefined}>
                        <Chip.Label>{item.configured ? t('已就绪') : t('未配置')}</Chip.Label>
                      </Chip>
                      {desktop && item.configured && !item.isDefault && (
                        <Button type="button" size="xs" variant="ghost" disabled={saving}
                          onClick={() => void onSave({ id: item.id, apiKey: '', clearKey: false, baseUrl: item.baseUrl, model: item.model, default: true })}>
                          {t('设为默认')}
                        </Button>
                      )}
                      {desktop && item.configured && (
                        <Button type="button" size="xs" variant="outline" isPending={testing} disabled={!!testingId}
                          onClick={() => void runTest(item.id)}>
                          <PlugZap aria-hidden="true" className="size-3" />
                          {testing ? t('测试中…') : t('测试')}
                        </Button>
                      )}
                      {desktop && (
                        <Button type="button" size="xs" variant={expanded ? 'secondary' : 'outline'}
                          onClick={() => openEditor(item)}>
                          <Settings2 aria-hidden="true" className="size-3" />
                          {expanded ? t('收起') : t('配置')}
                        </Button>
                      )}
                    </ItemActions>
                  </Item>

                  {testNotice?.id === item.id && (
                    <p role="status" className={`px-3.5 py-2 text-xs ${testNotice.ok ? 'text-success-soft-foreground' : 'text-danger-soft-foreground'}`}>
                      {testNotice.text}
                    </p>
                  )}

                  {expanded && desktop && (
                    <div className="space-y-3 bg-default/20 px-4 py-3.5">
                      <div className="grid gap-3 sm:grid-cols-3">
                        <Field id={`direct-key-${item.id}`} label="API Key">
                          <Input
                            id={`direct-key-${item.id}`}
                            type="password"
                            value={apiKey}
                            placeholder={item.keyHint ? t('已保存 ({0})，留空保留', item.keyHint) : t('输入 API Key')}
                            onChange={e => setApiKey(e.target.value)}
                          />
                        </Field>
                        <Field id={`direct-model-${item.id}`} label={t('默认模型')}>
                          <Input
                            id={`direct-model-${item.id}`}
                            value={model}
                            placeholder={item.model || t('例如 grok-4')}
                            onChange={e => setModel(e.target.value)}
                          />
                        </Field>
                        <Field id={`direct-url-${item.id}`} label="Base URL">
                          <Input
                            id={`direct-url-${item.id}`}
                            value={baseUrl}
                            placeholder="https://api.example.com/v1"
                            onChange={e => setBaseUrl(e.target.value)}
                          />
                        </Field>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        {item.configured && !item.fromEnv ? (
                          <Button type="button" size="xs" variant="ghost" className="text-muted hover:text-danger" disabled={saving}
                            onClick={() => void save(item, true, false)}>
                            <Trash2 aria-hidden="true" className="size-3" />{t('清除已存密钥')}
                          </Button>
                        ) : <span className="inline-flex items-center gap-1 text-xs text-muted"><KeyRound className="size-3" />{t('支持官方 Key 或中转网关')}</span>}
                        <div className="flex items-center gap-1.5">
                          <Button type="button" size="xs" variant="ghost" onClick={() => setEditingId(undefined)}>{t('取消')}</Button>
                          <Button type="button" size="xs" isPending={saving} disabled={saving}
                            onClick={() => void save(item, false, item.isDefault || !providers.some(p => p.isDefault))}>
                            <Check aria-hidden="true" className="size-3" />{t('保存配置')}
                          </Button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )
            })}
          </ItemGroup>
        </LoadingSwap>
      </Card>
    </section>
  )
}
