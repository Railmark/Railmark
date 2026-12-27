import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { ConversationHistory } from '@/components/workspace/collab/conversation-history'
import { WorkStatus } from '@/components/workspace/collab/work-status'
import { canceledRecipients, consultationProgress, history } from '@/components/workspace/collab/conversation-flow'
import type { CollabMessage, CollabSession } from '@/lib/collab/types'
import type { RoomMessage } from '@/lib/collab/room-model'

const useSession = vi.hoisted(() => vi.fn())
vi.mock('@/components/workspace/collab/context', () => ({
  useSession,
  actorName: (_view: unknown, id: number) => 'Bot ' + id,
}))

function message(id: string, stageIndex: number, fields: Partial<CollabMessage> = {}): CollabMessage {
  return { id, stageIndex, type: 'summary', actorId: stageIndex + 2, createdAt: '', text: id, ...fields }
}

function session(messages: CollabMessage[]): CollabSession {
  return {
    id: 's', name: '咨询', workflowId: 1, requirementId: 1, requirementKey: 'A-1',
    stages: ['主持', '评审', '拆解', '稳定性'].map((title, index) => ({ title, actorId: index + 2, slot: 'custom' })),
    status: 'blocked', stageIndex: 2, gate: { id: 'gate', ownerActorId: 1, kind: 'question', reason: '' },
    messages, docs: [], comments: [], assets: [], updatedAt: '', revision: 1,
  }
}

const opening = message('ask', 2, { type: 'human', actorId: 1, consultationId: 'ask', recipients: [0, 1, 2, 3] })
const plan = message('plan', 2, { type: 'plan', consultationId: 'ask' })
const failure = message('error', 2, { type: 'failed', consultationId: 'ask', text: '连接超时' })
const replied = [message('a', 0, { consultationId: 'ask' }), message('b', 1, { consultationId: 'ask' })]

it('咨询只按本轮回复计数，重试后仅当前节点执行，取消后保留已回复内容', () => {
  const s = session([message('old', 2), opening, ...replied, plan, failure])
  expect(consultationProgress(s, opening, false)).toMatchObject({
    answered: [0, 1], pending: [2, 3], waiting: [3], failure,
  })
  s.messages.push({ ...plan, id: 'retry' })
  expect(consultationProgress(s, opening, true)).toMatchObject({
    answered: [0, 1], pending: [2, 3], waiting: [3], active: 2, failure: undefined,
  })
  const cancellation = { ...failure, id: 'cancel', canceled: true }
  s.messages.push(cancellation)
  expect(consultationProgress(s, opening, false).pending).toEqual([])
  expect(canceledRecipients(s, cancellation)).toEqual([2, 3])
})

it('执行时仅输入区可取消，暂停时只提供一个剩余咨询入口，取消后不再显示控制项', () => {
  const s = session([opening, ...replied, plan])
  const render = (busy: boolean, myActorId = 1) => {
    useSession.mockReturnValue({ session: s, myActorId, busy, consult: vi.fn(), send: vi.fn() })
    return renderToStaticMarkup(createElement(ConversationHistory, { messages: s.messages, render: entry => entry.text })) +
      renderToStaticMarkup(createElement(WorkStatus))
  }
  const running = render(true)
  expect(running.match(/取消咨询/g)).toHaveLength(1)
  expect(running).toContain('4 位 Bot 中已有 2 位回复')
  expect(running).not.toContain('继续咨询')
  expect(render(true, 6)).not.toContain('取消咨询')
  s.messages.push(failure)
  const paused = render(false)
  expect(paused.match(/继续咨询剩余 2 位/g)).toHaveLength(1)
  expect(paused).toContain('连接超时')
  expect(paused).not.toContain('取消咨询')
  s.messages.push({ ...failure, id: 'cancel', canceled: true })
  expect(render(false)).not.toMatch(/继续咨询|取消咨询|已回复|等待中/)
})

it('续跑时隐藏本轮旧错误，搜索可定位原消息，新的暂停保留最新原因', () => {
  const s = session([opening, ...replied, plan, failure])
  const render = (busy = false, anchor?: string) => {
    useSession.mockReturnValue({ session: s, myActorId: 1, busy, anchor, consult: vi.fn() })
    return renderToStaticMarkup(createElement(ConversationHistory, { messages: s.messages, render: entry => entry.text }))
  }
  expect(render()).toContain('连接超时')
  expect(render(true)).not.toContain('连接超时')
  expect(render(true, failure.id)).toContain('连接超时')
  s.messages.push({ ...plan, id: 'retry' })
  expect(render()).not.toContain('连接超时')
  expect(render(false, failure.id)).toContain('连接超时')
  s.messages.push({ ...failure, id: 'retry-error', text: '服务不可用' })
  expect(render()).toContain('服务不可用')
  expect(render()).not.toContain('连接超时')
  s.messages.push(message('reply', 2, { consultationId: 'ask' }))
  expect(render()).not.toMatch(/连接超时|服务不可用/)
  expect(render(false, 'retry-error')).toContain('服务不可用')
})

it('其他咨询继续执行时保留原咨询的失败消息', () => {
  const next = { ...opening, id: 'next', consultationId: 'next' }
  const s = session([opening, plan, failure, next, { ...plan, id: 'new-plan', consultationId: 'next' }])
  useSession.mockReturnValue({ session: s, myActorId: 1, busy: true })
  const html = renderToStaticMarkup(createElement(ConversationHistory, { messages: s.messages, render: entry => entry.text }))
  expect(html).toContain('连接超时')
})

it('折叠只收起实际已完成的步骤，搜索锚点展开对应内容，群讨论保持时间顺序', () => {
  const s = session([message('first', 0), message('second', 1), message('gate', 2, { type: 'question' }), opening])
  const render = (anchor?: string) => {
    useSession.mockReturnValue({ session: s, myActorId: 1, anchor })
    return renderToStaticMarkup(createElement(ConversationHistory, { messages: s.messages, render: entry => entry.text }))
  }
  expect(render()).toContain('已完成 2 步')
  expect(render()).not.toContain('first')
  expect(render('first')).toContain('first')
  expect(render('first')).toContain('second')
  const chat: RoomMessage = { id: 'talk', actorId: 1, kind: 'message', text: '补充', seq: 1, createdAt: '', received: false, mentions: [] }
  const messages = [s.messages[0], chat, ...s.messages.slice(1)]
  expect(history(s, messages, 1)).toEqual(messages)
})
