import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useConsultDesk } from '@/components/workspace/collab/consult-desk'
import type { useSession } from '@/components/workspace/collab/context'
import type { TeamActor } from '@/lib/cloud/types'
import { consultationContext, nodeConsultationStatus, startConsultation } from '@/lib/collab/consultation'
import { consultationText } from '@/lib/collab/consultation-reference'
import { claimConsult, consultKey, readConsultQueue, type ConsultItem } from '@/lib/collab/guest-consult'
import { GuestNotStarted, runGuest } from '@/lib/collab/guest-run'
import type { CollabSession, CollabView } from '@/lib/collab/types'
import { appLocale, setAppLocale } from '@/lib/i18n'

const effects = vi.hoisted(() => [] as (() => () => void)[])
vi.mock('react', async load => ({
  ...await load<typeof import('react')>(),
  useLayoutEffect: (setup: () => () => void) => effects.push(setup),
}))
vi.mock('@/lib/cloud/runtime', () => ({ useIsDesktopRuntime: () => true }))
vi.mock('@/lib/cloud/team-store', () => ({ useTeamStore: () => 'team' }))
vi.mock('@/lib/cloud/scope', () => ({ scopeKey: () => 'team', generation: () => 1 }))
vi.mock('@/lib/collab/guest-run', () => ({ runGuest: vi.fn(), finishGuest: vi.fn(), GuestNotStarted: class extends Error {} }))
vi.mock('@/components/ui/button', () => ({ Button: () => null }))
vi.mock('@/components/ui/scroll-area', () => ({ ScrollArea: () => null }))

const actors: TeamActor[] = [
  { id: 1, teamId: 1, enabled: true, kind: 'human', displayName: '产品' },
  { id: 2, teamId: 1, enabled: true, kind: 'bot', displayName: '主持' },
  { id: 3, teamId: 1, enabled: true, kind: 'bot', displayName: '评审' },
  { id: 4, teamId: 1, enabled: true, kind: 'bot', displayName: '顾问', botEngine: 'custom' },
]
const key = consultKey('team', 1, 'room')
const queue = () => readConsultQueue(key)
const item: ConsultItem = {
  id: crypto.randomUUID(), state: 'queued', guest: false, actorId: 2, name: '主持', question: '请核对 @评审 的意见',
}
const target = { openingId: item.id, actorId: item.actorId }
const text = '@主持 ' + item.question
const session: CollabSession = {
  id: 'room', name: '退款', requirementId: 1, requirementKey: 'RM-1', workflowId: 1, creatorActorId: 1,
  status: 'blocked', revision: 1, stageIndex: 0, updatedAt: '', docs: [], comments: [], assets: [], messages: [],
  stages: [{ slot: 'clarifier', actorId: 2, title: '主持' }, { slot: 'review', actorId: 3, title: '评审' }],
}

function mount(current = session) {
  const consult = vi.fn<NonNullable<CollabView['consult']>>().mockResolvedValue(undefined)
  const view = {
    session: current, myActorId: 1, actors, busy: false, consult,
    room: { isMember: true, readOnly: false, memberIds: [1, 2, 3], invitedIds: [], messages: [] },
  } as unknown as ReturnType<typeof useSession>
  let desk!: ReturnType<typeof useConsultDesk>
  function Probe() {
    desk = useConsultDesk(view, false)
    return null
  }
  renderToStaticMarkup(createElement(Probe))
  const cleanup = effects.splice(0).map(setup => setup())
  return { consult, view, submit: desk.submit, unmount: () => cleanup.forEach(fn => fn()) }
}

beforeEach(() => {
  const data = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
  })
  vi.stubGlobal('window', { dispatchEvent: vi.fn() })
  vi.stubGlobal('navigator', {})
})
afterEach(() => vi.unstubAllGlobals())

it('旧节点没有 id 时，引用资料中的其他提及不增加收件人，普通群咨询仍允许多人', () => {
  const { opening } = startConsultation(session, 1, actors, { text, target })
  expect(opening).toMatchObject({ id: item.id, consultationId: item.id, actorId: 1, recipients: [0], text })
  expect(opening).not.toHaveProperty('target')
  expect(startConsultation(session, 1, actors, { text }).opening.recipients).toEqual([0, 1])
  const named = { ...session, stages: session.stages.map(s => ({ ...s, id: s.slot })) }
  expect(startConsultation(named, 1, actors, { text, target, stageId: 'clarifier' }).opening.recipients).toEqual([0])
  expect(() => startConsultation(named, 1, actors, { text, target, stageId: 'review' })).toThrow()
})

it('手动发送同文队列项仍创建独立咨询，只有原记录可以恢复原轮次', async () => {
  const { session: first } = startConsultation(session, 1, actors, { text, target })
  const retry = claimConsult(key, item, false, true).rows[0]
  expect(retry.openingId).toBe(item.id)
  const next = { ...item, id: crypto.randomUUID() }
  const { submit, consult } = mount(first)
  await submit(next, 'queue', vi.fn())
  expect(consult).not.toHaveBeenCalled()
  await submit(queue()[0], 'send')
  expect(consult).toHaveBeenCalledWith('room', text, undefined, undefined, undefined, { ...target, openingId: next.id })
  await submit(retry, 'send')
  expect(consult).toHaveBeenLastCalledWith('room', '', undefined, item.id, undefined, target)
  expect(queue()).toEqual([])
  const recovery = { text: '', target, resumeId: item.id }
  expect(startConsultation(first, 1, actors, recovery).session).toBe(first)
  expect(() => startConsultation(first, 1, actors, { ...recovery, target: { ...target, actorId: 3 } })).toThrow()
  expect(() => startConsultation(first, 1, actors, { ...recovery, referenceId: 'other' })).toThrow()
})

it.each(['answered', 'canceled'] as const)('从会话继续处理后 %s 的记录不能被队列重复发送', async outcome => {
  const { session: current } = startConsultation(session, 1, actors, { text, target })
  current.messages.push({ id: 'result', consultationId: item.id, actorId: 2, stageIndex: 0, createdAt: '', text: '完成',
    type: outcome === 'answered' ? 'summary' : 'failed', canceled: outcome === 'canceled' })
  const retry = claimConsult(key, item, false, true).rows[0]
  expect(nodeConsultationStatus(current, 1, retry)).toBe(outcome)
  const { submit, consult } = mount(current)
  await submit(retry, 'send')
  expect(consult).not.toHaveBeenCalled()
  expect(() => startConsultation(current, 1, actors, { text, target })).toThrow()
  expect(() => startConsultation(current, 1, actors, { text: '', target, resumeId: item.id })).toThrow()
})

it.each(['running', 'failed'] as const)('旧 %s 记录无可验证编号时不能凭相同文案恢复或另起咨询', async state => {
  const { session: current } = startConsultation(session, 1, actors, { text })
  const old = { ...item, state }
  localStorage.setItem(key, JSON.stringify([old]))
  const { submit, consult } = mount(current)
  await submit(old, 'send')
  expect(consult).not.toHaveBeenCalled()
  expect(() => claimConsult(key, old, false)).toThrow()
  expect(queue()).toEqual([old])
})

it.each(['unmount', 'busy', 'changed'])('等锁期间 %s 不会用旧收件人或会话继续发送', async change => {
  const { submit, consult, unmount, view } = mount()
  claimConsult(key, item, true, true)
  const wait = Promise.withResolvers<void>()
  vi.stubGlobal('navigator', { locks: { request: (_key: string, claim: () => unknown) => wait.promise.then(claim) } })
  const pending = submit(item, 'send')
  if (change === 'unmount') unmount()
  if (change === 'busy') view.busy = true
  if (change === 'changed') localStorage.setItem(key, JSON.stringify([{ ...item, actorId: 3 }]))
  wait.resolve()
  await pending
  expect(consult).not.toHaveBeenCalled()
  expect(queue()[0].state).toBe('queued')
})

it('临时 Bot 预检未通过时保留问题，手动发送后遇到未知结果只能查原轮次', async () => {
  const guest = { ...item, guest: true, actorId: 4, name: '顾问' }
  const { submit } = mount()
  vi.mocked(runGuest).mockRejectedValueOnce(new GuestNotStarted('尚未配置')).mockRejectedValueOnce(Error('断线'))
    .mockRejectedValueOnce(Error('[READ_ONLY_BUSY]'))
  await submit(guest, 'send', vi.fn())
  expect(queue()[0]).toMatchObject({ ...guest, state: 'queued', error: '尚未配置' })
  expect(runGuest).toHaveBeenCalledOnce()
  await submit(queue()[0], 'send')
  expect(queue()[0].state).toBe('running')
  await submit(queue()[0], 'send')
  expect(queue()[0].state).toBe('running')
  expect(vi.mocked(runGuest).mock.calls.map(call => call[3])).toEqual([false, false, true])
})

it('局部咨询排队和重试保留同一引用，发给节点时只拼接一次且不增加收件人', async () => {
  const quote = '请 @评审 核对时机'
  const current = { ...session, messages: [{
    id: 'source', actorId: 2, type: 'summary' as const, text: '整条总结', createdAt: '',
    unverifiedItems: [quote, quote],
  }] }
  const scoped = { ...item, referenceId: 'source', part: { kind: 'unchecked', index: 0 } as const, quote }
  const { submit, consult } = mount(current)
  await submit(scoped, 'queue', vi.fn())
  expect(queue()).toEqual([scoped])
  await submit({ ...scoped, part: { kind: 'unchecked', index: 1 } }, 'send')
  expect(consult).not.toHaveBeenCalled()
  consult.mockRejectedValueOnce(Error('中断'))
  await submit(queue()[0], 'send')
  expect(queue()[0]).toMatchObject({ ...scoped, state: 'failed' })
  const request = consult.mock.calls[0][1]
  expect(request).toContain(quote)
  expect(request.split(quote)).toHaveLength(2)
  expect(request).not.toContain('整条总结')
  const scopedTarget = { ...target, part: scoped.part }
  const { opening } = startConsultation(current, 1, actors, { text: request, target: scopedTarget, referenceId: 'source' })
  expect(opening.recipients).toEqual([0])
  expect(consultationContext(current, opening)).toEqual({
    request: text, reference: { id: 'source', actorId: 2, text: quote }, peers: [],
  })
  expect(consult).toHaveBeenCalledWith('room', request, 'source', undefined, undefined, scopedTarget)
  expect(() => startConsultation(current, 1, actors, { text: request, referenceId: 'source',
    target: { ...target, part: { kind: 'unchecked', index: 1 } } })).toThrow()
  await submit(queue()[0], 'send')
  expect(consult.mock.calls[1]).toEqual(consult.mock.calls[0])
  expect(queue()).toEqual([])
})

it('重启后只恢复原引用的咨询，源内容或原问题变化时拒绝恢复', async () => {
  const quote = '待复核'
  const current = { ...session, messages: [{
    id: 'source', actorId: 2, type: 'summary' as const, text: '总结', createdAt: '', unverifiedItems: [quote],
  }] }
  const scoped = { ...item, referenceId: 'source', part: { kind: 'unchecked', index: 0 } as const, quote }
  const { submit, consult } = mount(current)
  consult.mockRejectedValueOnce(Error('中断'))
  await submit(scoped, 'send', vi.fn())
  const request = consult.mock.calls[0][1]
  const scopedTarget = { ...target, part: scoped.part }
  const { session: existing, opening } = startConsultation(current, 1, actors, { text: request, target: scopedTarget, referenceId: 'source' })
  const retry = mount(existing)
  opening.text = '另一个问题'
  await retry.submit(queue()[0], 'send')
  expect(retry.consult).not.toHaveBeenCalled()
  opening.text = request
  existing.messages[0].unverifiedItems![0] = '发生变化'
  await retry.submit(queue()[0], 'send')
  expect(retry.consult).not.toHaveBeenCalled()
  existing.messages[0].unverifiedItems![0] = quote
  await retry.submit(queue()[0], 'send')
  expect(retry.consult).toHaveBeenCalledWith('room', '', 'source', item.id, undefined, scopedTarget)
})

it('跨端恢复文档引用只提交卡片内容，正文中的普通引用仍属于提问', () => {
  const current: CollabSession = { ...session, messages: [{
    id: 'source', actorId: 2, type: 'summary', text: '整条摘要', createdAt: '',
    unverifiedItems: ['其他项'], docId: 'doc',
  }], docs: [{
    id: 'doc', actorId: 2, kind: 'plan', title: '退款规则', version: 1, summary: '核对时机',
    markdown: '文档全文', createdAt: '',
  }] }
  const part = { kind: 'document', docId: 'doc' } as const
  const quote = '退款规则 v1\n核对时机'
  const question = '> 我自己的引用\n请复核'
  const request = consultationText(item.name, question, part, quote)
  const first = startConsultation(current, 1, actors, { text: request, referenceId: 'source', target: { ...target, part } })
  const restored: CollabSession = JSON.parse(JSON.stringify(first.session))
  const locale = appLocale
  try {
    setAppLocale(locale === 'zh-CN' ? 'en-US' : 'zh-CN')
    const { opening } = startConsultation(restored, 1, actors, { text: '', resumeId: first.opening.id })
    expect(consultationContext(restored, opening)).toEqual({
      request: '@主持 ' + question, reference: { id: 'source', actorId: 2, text: quote }, peers: [],
    })
    expect(() => startConsultation(restored, 1, actors, { text: '', resumeId: opening.id, target, referenceId: 'source' })).toThrow()
    restored.docs = []
    expect(() => startConsultation(restored, 1, actors, { text: '', resumeId: opening.id })).toThrow()
  } finally {
    setAppLocale(locale)
  }
})
