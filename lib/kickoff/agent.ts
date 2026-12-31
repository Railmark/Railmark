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
// Give the native 120 s deadline time to return its diagnostic across MyGo.
export const kickoffWaitSeconds = 125
const watchdog = kickoffWaitSeconds * 1000

async function probe(provider: string, signal?: AbortSignal) {
  let timer: number | undefined
  let cancel: (() => void) | undefined
  try {
    signal?.throwIfAborted()
    const timeout = new Promise<never>((_, reject) => {
      cancel = () => reject(signal?.reason)
      signal?.addEventListener('abort', cancel, { once: true })
      timer = window.setTimeout(
        () =>
          reject(
            Error(label('桌面端未返回验证结果，请重新检测后重试。', 'The desktop app did not respond. Check again and retry.')),
          ),
        watchdog,
      )
    })
    return await Promise.race([Automation.kickoffTurn(provider, '', ''), timeout])
  } finally {
    window.clearTimeout(timer)
    if (cancel) signal?.removeEventListener('abort', cancel)
  }
}
export async function bindAgent(provider: string, scope: string, signal?: AbortSignal) {
  const epoch = generation()
  if (!isDesktopRuntime() || !provider || scope !== kickoffScope())
    throw Error(label('请在桌面端选择 Agent', 'Select an Agent on desktop.'))
  const key = agentKey(scope)
  const before = localStorage.getItem(key)
  const ref = await probe(provider, signal)
  signal?.throwIfAborted()
  ensureCurrent(epoch)
  if (!/^[a-f0-9]{64}$/.test(ref) || before !== localStorage.getItem(key) || scope !== kickoffScope())
    throw Error(label('验证状态已变化，请重试', 'Verification changed. Try again.'))
  const value = JSON.stringify({ provider, ref })
  if (!decode(value)) throw Error(label('请选择可用的 Agent', 'Select an available Agent.'))
  localStorage.setItem(key, value)
  window.dispatchEvent(new Event(change))
}
export async function ask(scope: string, d: Draft, op: Turn, text = '', options: unknown = []) {
  const epoch = generation()
  const key = agentKey(scope)
  const raw = localStorage.getItem(key)
  const bound = decode(raw)
  if (!isDesktopRuntime() || !bound || scope !== kickoffScope()) throw Error(label('请先绑定 Agent', 'Link an Agent first.'))
  const payload = controllerInput(d, op, text, options)
  if (new TextEncoder().encode(payload).length > 48000) throw Error(label('需求过长，请缩短输入', 'Please shorten the request.'))
  let answer: string
  let timer: number | undefined
  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = window.setTimeout(
        () =>
          reject(
            Error(label('需求助手未返回结果，已保留草稿，请重试。', 'The assistant timed out. Your draft was kept. Try again.')),
          ),
        watchdog,
      )
    })
    answer = await Promise.race([Automation.kickoffTurn(bound.provider, bound.ref, payload), timeout])
  } catch (e) {
    ensureCurrent(epoch)
    // A single timeout or temporary upstream failure does not revoke a verified binding.
    const reason = e instanceof Error ? e.message : String(e)
    if (
      /expired|verify the link again|agent settings changed|请重新绑定|登录已过期|绑定已失效/i.test(reason) &&
      localStorage.getItem(key) === raw
    ) {
      localStorage.removeItem(key)
      window.dispatchEvent(new Event(change))
    }
    throw e
  } finally {
    window.clearTimeout(timer)
  }
  ensureCurrent(epoch)
  if (scope !== kickoffScope() || raw !== localStorage.getItem(key))
    throw Error(label('绑定已更新，请重试', 'Agent changed. Try again.'))
  return parseReply(answer)
}
