import { useSyncExternalStore } from 'react'
import { Automation } from '../mygo-automation'
import { generation, ensureCurrent } from '../cloud/scope'
import { isDesktopRuntime } from '../cloud/runtime'
import { agentKey, kickoffScope, useKickoffScope } from './storage'
import { controllerInput, label, parseReply, type Draft, type Turn } from './draft'

type Binding = { provider: string; ref: string }
const change = 'railmark:kickoff-agent'
function subscribe(cb: () => void) {
  window.addEventListener('storage', cb)
  window.addEventListener(change, cb)
  return () => {
    window.removeEventListener('storage', cb)
    window.removeEventListener(change, cb)
  }
}
function decode(value: string | null): Binding | undefined {
  try {
    const saved = JSON.parse(value || 'null')
    if (
      typeof saved?.provider === 'string' &&
      /^(codex|claude|api:(openai|anthropic|gemini|grok|custom))$/.test(saved.provider) &&
      /^[0-9a-f]{64}$/.test(saved.ref)
    )
      return saved
  } catch {
    /* An unreadable setting needs explicit verification. */
  }
}
export function bindingFor(scope: string) {
  return decode(localStorage.getItem(agentKey(scope)))
}

export function useAgent() {
  const key = agentKey(useKickoffScope())
  const raw = useSyncExternalStore(
    subscribe,
    () => {
      try {
        return localStorage.getItem(key)
      } catch {
        return null
      }
    },
    () => null,
  )
  return decode(raw)
}
export async function bindAgent(provider: string, scope: string) {
  const epoch = generation()
  if (!isDesktopRuntime() || !provider || scope !== kickoffScope())
    throw Error(label('请在桌面端选择 Agent', 'Select an Agent on desktop.'))
  const key = agentKey(scope)
  const before = localStorage.getItem(key)
  const ref = await Automation.kickoffTurn(provider, '', '')
  ensureCurrent(epoch)
  if (!/^[a-f0-9]{64}$/.test(ref) || before !== localStorage.getItem(key) || scope !== kickoffScope())
    throw Error(label('验证状态已变化，请重试', 'Verification changed. Try again.'))
  localStorage.setItem(key, JSON.stringify({ provider, ref }))
  window.dispatchEvent(new Event(change))
}
export async function ask(scope: string, d: Draft, op: Turn, text = '', options: unknown = []) {
  const epoch = generation()
  const key = agentKey(scope)
  const raw = localStorage.getItem(key)
  const bound = decode(raw)
  if (!isDesktopRuntime() || !bound || scope !== kickoffScope()) throw Error(label('请先绑定 Agent', 'Link an Agent first.'))
  const payload = controllerInput(d, op, text, options)
  if (new TextEncoder().encode(payload).length > 48000)
    throw Error(label('需求过长，请缩短输入', 'Please shorten the request.'))
  let answer: string
  try {
    answer = await Automation.kickoffTurn(bound.provider, bound.ref, payload)
  } catch (e) {
    ensureCurrent(epoch)
    if (localStorage.getItem(key) === raw) {
      localStorage.removeItem(key)
      window.dispatchEvent(new Event(change))
    }
    throw e
  }
  ensureCurrent(epoch)
  if (scope !== kickoffScope() || raw !== localStorage.getItem(key))
    throw Error(label('绑定已更新，请重试', 'Agent changed. Try again.'))
  return parseReply(answer)
}
