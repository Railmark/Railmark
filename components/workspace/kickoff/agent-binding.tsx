'use client'

import { useEffect, useRef, useState } from 'react'
import { Radio } from '@heroui/react/radio'
import { RadioGroup } from '@heroui/react/radio-group'
import { CircleAlert, CircleCheck, CircleDot, LoaderCircle, RefreshCw, ShieldCheck } from 'lucide-react'
import { SectionHeader } from '../shared/section-header'
import { BotEngineIcon } from '../team/bot-engine-avatar'
import { useAutomationConfiguration } from '@/components/automation/automation-settings-state'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { useIsDesktopRuntime } from '@/lib/cloud/runtime'
import type { BotEngine } from '@/lib/cloud/types'
import { bindAgent, kickoffWaitSeconds, useAgent } from '@/lib/kickoff/agent'
import { useKickoffScope } from '@/lib/kickoff/storage'
import { label as l } from '@/lib/kickoff/draft'
import { readableError } from '@/lib/utils'
import styles from './agent-binding.module.scss'

export function KickoffNotice({ open }: { open: () => void }) {
  const agent = useAgent()
  const desktop = useIsDesktopRuntime()
  if (!desktop || agent) return null
  return (
    <div className="flex flex-wrap items-center gap-2 border-b px-4 py-2 text-xs" role="status">
      {l(
        '使用需求助手前，请先在 AI 设置中绑定 Agent。',
        'Link an Agent in AI settings to use the requirements assistant.',
      )}
      <Button type="button" size="xs" variant="outline" onClick={open}>
        {l('绑定 Agent', 'Link Agent')}
      </Button>
    </div>
  )
}

export function AgentBinding() {
  const scope = useKickoffScope()
  return <BindingForm key={scope} scope={scope} />
}

const apiEngines: Record<string, BotEngine> = { openai: 'codex', anthropic: 'claude', gemini: 'gemini', grok: 'grok' }

type Feedback =
  | { kind: 'idle' | 'refreshed' }
  | { kind: 'verifying'; name: string }
  | { kind: 'failed'; message: string }
  | { kind: 'verified'; id: string }

function BindingForm({ scope }: { scope: string }) {
  const { capabilities, directProviders, detect, loadDirect, detecting, loadingDirect, detectionError, directError } =
    useAutomationConfiguration()
  const bound = useAgent()
  const desktop = useIsDesktopRuntime()
  const [choice, setChoice] = useState<string>()
  const [feedback, setFeedback] = useState<Feedback>({ kind: 'idle' })
  const attempt = useRef<AbortController | null>(null)
  useEffect(() => () => attempt.current?.abort(), [])
  const options = [
    ...(['codex', 'claude'] as const)
      .filter((id) => capabilities?.providers.some((p) => p.id === id && p.available))
      .map((id) => ({
        id,
        engine: id,
        name: id === 'claude' ? 'Claude Code' : 'Codex',
        detail: l('本机命令行', 'Local CLI'),
      })),
    ...directProviders
      .filter((p) => p.configured)
      .map((p) => ({
        id: 'api:' + p.id,
        engine: apiEngines[p.id] ?? 'custom',
        name: p.label || p.id,
        detail: 'API · ' + (p.model || l('已配置', 'Configured')),
      })),
  ]
  const busy = feedback.kind === 'verifying'
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    if (!busy) return
    const timer = window.setTimeout(() => setSlow(true), 20000)
    return () => window.clearTimeout(timer)
  }, [busy])
  const error = feedback.kind === 'failed'
  const checking = detecting || loadingDirect
  const selected = options.find((o) => o.id === (choice ?? bound?.provider))
  const active = options.find((o) => o.id === bound?.provider)
  const success = feedback.kind === 'verified' && feedback.id === active?.id
  const checkFailed = !success && (detectionError || directError)
  const recheck = checking ? l('检测中…', 'Checking…') : l('重新检测', 'Check again')

  function choose(id: string) {
    setChoice(id)
    setFeedback({ kind: 'idle' })
  }

  async function verify() {
    if (attempt.current || !selected || checking) return
    const controller = new AbortController()
    attempt.current = controller
    setSlow(false)
    setFeedback({ kind: 'verifying', name: selected.name })
    try {
      await bindAgent(selected.id, scope, controller.signal)
      setChoice(undefined)
      setFeedback({ kind: 'verified', id: selected.id })
    } catch (e) {
      if (!controller.signal.aborted) setFeedback({ kind: 'failed', message: readableError(e) })
    } finally {
      attempt.current = null
    }
  }

  function refresh() {
    setFeedback({ kind: 'refreshed' })
    void detect()
    void loadDirect()
  }

  function status() {
    if (busy) return slow
      ? l(`${feedback.name} 响应较慢，仍在等待。停止等待不会更改绑定。`,
          `${feedback.name} is taking longer than usual. Stopping will keep the existing binding.`)
      : l(`正在等待 ${feedback.name} 响应，最多 ${kickoffWaitSeconds} 秒。`,
          `Waiting for ${feedback.name}, up to ${kickoffWaitSeconds} seconds.`)
    if (checking) return l('正在检测本机工具和直连服务…', 'Checking local tools and API providers…')
    if (error || checkFailed) {
      return (
        <>
          <span>{error ? feedback.message : l('部分工具或服务检测失败，请重新检测。', 'Some checks failed. Check again.')}</span>
          {active && <span>{l(`保留原绑定 · ${active.name}`, `Previous selection retained · ${active.name}`)}</span>}
        </>
      )
    }
    if (!options.length) {
      return l(
        '请配置直连服务或登录本机 Codex / Claude Code。',
        'Configure a provider or sign in to Codex or Claude Code.',
      )
    }
    if (success && active) return l(`验证通过，已绑定 · ${active.name}`, `Verified, linked · ${active.name}`)
    const prefix = feedback.kind === 'refreshed' ? l('检测完成，', 'Check complete. ') : ''
    if (active) return prefix + l(`当前绑定 · ${active.name}`, `Currently linked · ${active.name}`)
    if (bound) return l('原 Agent 已不可用，请重新选择。', 'Previous Agent is unavailable. Select another.')
    return prefix + l('尚未绑定', 'Not linked')
  }

  const failed = !busy && !checking && (error || checkFailed)
  const Icon = busy || checking ? LoaderCircle : failed ? CircleAlert : success ? CircleCheck : CircleDot
  return (
    <section className={styles.binding} aria-label={l('需求助手', 'Requirements assistant')}>
      <Card className={styles.card}>
        <SectionHeader
          className={styles.header}
          title={l('需求助手', 'Requirements assistant')}
          actions={
            desktop && (
              <Button
                type="button"
                size="xs"
                variant="ghost"
                className={styles.recheck}
                aria-label={recheck}
                disabled={busy || checking}
                onClick={refresh}
              >
                <RefreshCw aria-hidden="true" />
                <span>{recheck}</span>
              </Button>
            )
          }
        />
        <p className={styles.intro}>
          {l('用于需求澄清、人员推荐和交付流程建议。', 'Clarify requirements and suggest people and delivery workflows.')}
        </p>
        {!desktop ? (
          <p>{l('请在桌面客户端绑定 Agent', 'Link your Agent in the desktop app.')}</p>
        ) : (
          <>
            {options.length > 0 && (
              <RadioGroup
                aria-label={l('选择需求 Agent', 'Select an Agent')}
                className={styles.providers}
                orientation="horizontal"
                value={selected?.id ?? ''}
                isDisabled={busy || checking}
                onChange={choose}
              >
                {options.map(({ id, name, engine, detail }) => (
                  <Radio key={id} value={id} className={styles.provider}>
                    <Radio.Content className={styles.tile}>
                      <span className={styles.logo}><BotEngineIcon engine={engine} className="size-5" /></span>
                      <span className={styles.details}>
                        <strong>{name}</strong>
                        <small>{detail}</small>
                      </span>
                      <Radio.Control className={styles.mark}><Radio.Indicator /></Radio.Control>
                    </Radio.Content>
                  </Radio>
                ))}
              </RadioGroup>
            )}
            <div className={styles.footer}>
              <div role="status" className={styles.status} data-tone={failed ? 'error' : success ? 'success' : undefined}>
                <Icon aria-hidden="true" className={busy || checking ? 'motion-safe:animate-spin' : undefined} />
                <span>{status()}</span>
              </div>
              {busy && slow && <Button type="button" variant="ghost" size="sm" onClick={() => {
                attempt.current?.abort()
                setFeedback({ kind: 'idle' })
              }}>{l('停止等待', 'Stop waiting')}</Button>}
              <Button type="button" disabled={busy || checking || !selected} aria-busy={busy} onClick={verify}>
                {busy
                  ? l('正在验证…', 'Verifying…')
                  : error
                    ? l('重试验证', 'Retry')
                    : active && active.id === selected?.id
                      ? l('重新验证', 'Verify again')
                      : l('验证并绑定', 'Verify and link')}
              </Button>
            </div>
            <p className={styles.safety}>
              <ShieldCheck aria-hidden="true" />
              <span>{l(
                '验证仅发送一条测试消息，不读取仓库。执行 Bot 需单独授权。',
                'Verification sends one test without reading repositories. Delivery bots require separate permission.',
              )}</span>
            </p>
          </>
        )}
      </Card>
    </section>
  )
}
