'use client'

import { Chip } from '@heroui/react/chip'
import { ArrowLeft, Check, RefreshCw, Terminal } from 'lucide-react'
import { useState } from 'react'
import { SectionHeader } from '../workspace/shared/section-header'
import { aiSettingsHeadingId } from '../workspace/shell/use-ai-settings-route'
import { Button } from '../ui/button'
import { Card } from '../ui/card'
import { ErrorLine } from '../ui/form-parts'
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from '../ui/item'
import { PROVIDERS, providerIds, useAutomationConfiguration } from './automation-settings-state'

export function AISettingsPage({ onBack }: { onBack: () => void }) {
  const settings = useAutomationConfiguration()
  const { capabilities, provider, saving, detecting, loading, detectionError, preferenceError, saveError, load, detect, setProvider } = settings
  const [feedback, setFeedback] = useState('')

  return (
    <section aria-labelledby={aiSettingsHeadingId} className="rm-enter max-w-3xl space-y-5">
      <header className="space-y-1">
        <Button type="button" variant="ghost" size="xs" onClick={onBack} className="-ms-2 text-muted hover:text-foreground">
          <ArrowLeft aria-hidden="true" />返回工作区
        </Button>
        <h1 id={aiSettingsHeadingId} tabIndex={-1} className="text-[length:var(--text-heading-page)] font-semibold tracking-tight outline-none">
          AI 设置
        </h1>
        <p className="text-sm text-muted">需求文档导入和代码自动化共用同一个默认工具。</p>
      </header>
      <section aria-labelledby="ai-providers-heading" className="space-y-2.5">
        <SectionHeader
          id="ai-providers-heading"
          title="执行工具"
          actions={
            <Button type="button" variant="ghost" size="sm" className="text-muted hover:text-foreground"
              isPending={detecting || loading} disabled={detecting || loading}
              onClick={() => {
                if (detecting || loading) return
                setFeedback('')
                void load()
                void detect()
              }}>
              {detecting || loading ? '正在检测…' : <><RefreshCw aria-hidden="true" />重新检测</>}
            </Button>
          }
        />
        {preferenceError && <ErrorLine message={`无法读取 AI 设置：${preferenceError}`} />}
        {detectionError && <ErrorLine message={`无法检测 CLI：${detectionError}`} />}
        {saveError && <ErrorLine message={`无法保存默认工具：${saveError}`} />}
        <Card variant="default" className="gap-0 overflow-hidden border border-border/70 p-0 shadow-none">
          <ItemGroup className="gap-0 divide-y divide-border/70">
            {providerIds.map(id => {
              const tool = capabilities?.providers.find(item => item.id === id)
              const selected = id === provider
              const pending = saving === id
              const description = id === 'claude' ? '使用本机 Claude Code 的模型和网关配置' : '使用本机 Codex CLI 的登录凭据'
              const statusLabel = detecting ? '检测中' : tool ? (tool.available ? '已安装' : '未找到 CLI') : '待检测'
              return (
                <Item key={id} role="listitem" size="sm" tabIndex={-1} id={`ai-tool-${id}`}
                  className="gap-3 rounded-none border-x-0 border-t-0 px-3.5 py-3 transition-colors motion-reduce:transition-none data-[active=true]:bg-default/30"
                  data-active={selected}>
                  <ItemMedia className="self-start pt-0.5 text-muted"><Terminal aria-hidden="true" className="size-4" /></ItemMedia>
                  <ItemContent className="min-w-36 gap-1">
                    <ItemTitle>{PROVIDERS[id]}</ItemTitle>
                    <ItemDescription className="line-clamp-none text-muted [text-wrap:pretty]">{description}</ItemDescription>
                    {(tool?.model || tool?.customGateway) && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        {tool.model && (
                          <Chip size="sm" variant="secondary">
                            <Chip.Label className="font-mono">模型 {tool.model}</Chip.Label>
                          </Chip>
                        )}
                        {tool.customGateway && (
                          <Chip size="sm" variant="secondary">
                            <Chip.Label>自定义网关</Chip.Label>
                          </Chip>
                        )}
                      </div>
                    )}
                  </ItemContent>
                  <ItemActions className="ms-auto shrink-0 items-center gap-2">
                    <Chip size="sm" variant={tool?.available ? 'soft' : 'secondary'} color={tool?.available ? 'success' : undefined}>
                      <Chip.Label>{statusLabel}</Chip.Label>
                    </Chip>
                    {selected ? (
                      <Chip size="sm" variant="soft" color="accent" className="min-w-19 justify-center gap-1">
                        <Check aria-hidden="true" className="size-3 shrink-0" />
                        <Chip.Label>默认</Chip.Label>
                      </Chip>
                    ) : (
                      <Button type="button" size="xs" className="min-w-19"
                        aria-label={pending ? '正在保存' : `将 ${PROVIDERS[id]} 设为默认`}
                        isPending={pending}
                        disabled={!provider || !tool?.available || detecting || !!saving}
                        onClick={async () => {
                          if (!provider || !tool?.available || detecting || saving) return
                          setFeedback('')
                          if (await setProvider(id)) {
                            setFeedback(`默认工具已切换为 ${PROVIDERS[id]}`)
                            document.getElementById(`ai-tool-${id}`)?.focus({ preventScroll: true })
                          }
                        }}>{pending ? '正在保存…' : '设为默认'}</Button>
                    )}
                  </ItemActions>
                </Item>
              )
            })}
          </ItemGroup>
        </Card>
        <p role="status" className="sr-only">{feedback}</p>
      </section>
    </section>
  )
}
