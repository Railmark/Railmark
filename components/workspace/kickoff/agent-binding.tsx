'use client'

import { useState } from 'react'
import { useAutomationConfiguration } from '@/components/automation/automation-settings-state'
import { Button } from '@/components/ui/button'
import { ErrorLine } from '@/components/ui/form-parts'
import { useIsDesktopRuntime } from '@/lib/cloud/runtime'
import { bindAgent, useAgent } from '@/lib/kickoff/agent'
import { useKickoffScope } from '@/lib/kickoff/storage'
import { label as l } from '@/lib/kickoff/draft'
import { readableError } from '@/lib/utils'

export function KickoffNotice({ open }: { open: () => void }) {
  const agent = useAgent()
  const desktop = useIsDesktopRuntime()
  if (!desktop || agent) return null
  return (
    <div className="flex flex-wrap items-center gap-2 border-b px-4 py-2 text-xs" role="status">
      {l('使用「一句话开工」前，请先在 AI 设置中绑定 Agent。', 'Link an Agent in AI settings to start from one sentence.')}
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

function BindingForm({ scope }: { scope: string }) {
  const { capabilities, directProviders, detect, loadDirect } = useAutomationConfiguration()
  const bound = useAgent()
  const desktop = useIsDesktopRuntime()
  const [provider, setProvider] = useState(bound?.provider ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const options = [
    ...(capabilities?.providers ?? [])
      .filter((p) => p.available && ['codex', 'claude'].includes(p.id))
      .map((p) => ({ id: p.id, name: p.id === 'claude' ? 'Claude Code' : 'Codex' })),
    ...directProviders.filter((p) => p.configured).map((p) => ({ id: 'api:' + p.id, name: p.label + ' · ' + p.model })),
  ]
  const ready = options.some((o) => o.id === provider)
  async function verify() {
    if (busy || !ready) return
    setBusy(true)
    setError('')
    try {
      await bindAgent(provider, scope)
    } catch (e) {
      setError(readableError(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="space-y-2 text-sm" aria-label={l('开工 Agent', 'Kickoff Agent')}>
      <h3 className="font-medium">{l('一句话开工 · Agent', 'One-sentence kickoff · Agent')}</h3>
      <p className="text-xs text-muted">
        {l(
          '验证会发送一次固定测试，不读取仓库。仅用于澄清与推荐，执行 Bot 单独授权。',
          'Verification sends one test without reading repositories. Delivery bots require separate permission.',
        )}
      </p>
      {!desktop ? (
        <p>{l('请在桌面客户端绑定 Agent', 'Link your Agent in the desktop app.')}</p>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label={l('选择开工 Agent', 'Choose kickoff Agent')}
            value={provider}
            disabled={busy}
            className="max-w-full rounded-lg border bg-surface p-2"
            onChange={(e) => setProvider(e.target.value)}
          >
            <option value="">{l('选择 Agent', 'Choose Agent')}</option>
            {options.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
          <Button type="button" size="sm" isPending={busy} disabled={busy || !ready} onClick={verify}>
            {l('验证并绑定', 'Verify and link')}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={() => {
              void detect()
              void loadDirect()
            }}
          >
            {l('重新检测', 'Check again')}
          </Button>
          {bound && (
            <span role="status">
              {l('已绑定', 'Linked')} · {bound.provider}
            </span>
          )}
          {!options.length && (
            <p>
              {l('请配置直连服务或登录本机 Codex / Claude Code。', 'Configure a provider or sign in to Codex or Claude Code.')}
            </p>
          )}
        </div>
      )}
      <ErrorLine message={error} />
    </section>
  )
}
