import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'
import { DiscussionMessage, Quote } from '@/components/workspace/collab/room-messages'
import { MessageTools } from '@/components/workspace/collab/message-tools'
import { Message } from '@/components/workspace/collab/conversation'
import type { RoomMessage } from '@/lib/collab/room-model'
import type { CollabMessage } from '@/lib/collab/types'

const copy = vi.hoisted(() => vi.fn())
const clicks = new Map<string, () => void | Promise<void>>()
const useSession = vi.hoisted(() => vi.fn<() => object>())
beforeEach(() => {
  clicks.clear()
  useSession.mockReturnValue({ myActorId: 1, room: { isMember: true, readOnly: true, messages: [] }, session: { messages: [] } })
})
vi.mock('@/lib/cloud/runtime', () => ({ copyToClipboard: copy, useIsDesktopRuntime: () => true }))
vi.mock('@/components/ui/button', () => ({
  Button: (props: { 'aria-label'?: string, onClick: () => Promise<void>, children: React.ReactNode }) => {
    const label = props['aria-label']
    if (label) clicks.set(label, props.onClick)
    return createElement('button', { 'aria-label': label }, props.children)
  },
}))
vi.mock('@/components/workspace/collab/context', () => ({
  useSession,
  actorName: () => '同事',
  time: () => '',
}))

it('真人讨论复制原文，排除引用上下文和邀请事件', async () => {
  const message: RoomMessage = { id: 'msg', actorId: 2, kind: 'message', text: '第一行\n第二行 @同事',
    seq: 1, createdAt: '', received: true, mentions: [], replyTo: 'quoted' }
  renderToStaticMarkup(createElement(DiscussionMessage, { message, highlighted: false }))
  await clicks.get('复制消息')?.()
  expect(copy).toHaveBeenCalledExactlyOnceWith(message.text)
  clicks.clear()
  renderToStaticMarkup(createElement(DiscussionMessage, { message: { ...message, kind: 'invite' }, highlighted: false }))
  expect(clicks.has('复制消息')).toBe(false)
})

it('原消息不可用时仍能退出引用', () => {
  const dismiss = vi.fn()
  const html = renderToStaticMarkup(createElement(Quote, { id: 'missing', dismiss }))
  expect(html).toContain('原消息不可用')
  clicks.get('取消引用')?.()
  expect(dismiss).toHaveBeenCalledOnce()
})

it('摘要引用入口仅在有可咨询对象时出现，群讨论只允许临时 Bot', () => {
  const summary: CollabMessage = { id: 'summary', type: 'summary', actorId: 2, text: '建议', createdAt: '', stageIndex: 0 }
  const discussion: RoomMessage = { id: 'msg', actorId: 1, kind: 'message', text: '讨论',
    seq: 1, createdAt: '', received: true, mentions: [] }
  const bot = { id: 2, enabled: true, kind: 'bot', teamId: 1 }
  const view = {
    myActorId: 1, consult: vi.fn(), openConsult: vi.fn(), actors: [{ id: 1, enabled: true, kind: 'human', teamId: 1 }, bot],
    room: { isMember: true, readOnly: false, invitedIds: [], memberIds: [1, 2], messages: [discussion] },
    session: { messages: [summary], creatorActorId: 1, status: 'blocked', stages: [{ actorId: 2 }], gate: { ownerActorId: 3 } },
  }
  const renderSummary = () => renderToStaticMarkup(createElement(MessageTools, { message: summary, suggestions: true }))
  const renderRoom = () => renderToStaticMarkup(createElement(DiscussionMessage, { message: discussion, highlighted: false }))
  useSession.mockReturnValue(view)
  expect(renderSummary()).not.toContain('引用咨询')
  const owner = { ...view, session: { ...view.session, gate: { ownerActorId: 1 } } }
  useSession.mockReturnValue(owner)
  expect(renderSummary()).toContain('引用咨询')
  expect(renderRoom()).not.toContain('引用咨询')
  const withGuest = { ...view, actors: [...view.actors, { ...bot, id: 4, botEngine: 'custom' }] }
  useSession.mockReturnValue(withGuest)
  expect(renderSummary()).toContain('引用咨询')
  expect(renderRoom()).toContain('引用咨询')
  clicks.get('引用咨询')?.()
  expect(view.openConsult).toHaveBeenCalledExactlyOnceWith({ referenceId: discussion.id })
  expect(view.consult).not.toHaveBeenCalled()
})

it('摘要仅保留一个咨询入口，预选编排承接节点，点击只填草稿', () => {
  const summary: CollabMessage = { id: 'output', type: 'summary', actorId: 2, text: '请核对', createdAt: '', stageIndex: 0 }
  const bot = { id: 2, enabled: true, kind: 'bot', teamId: 1 }
  const view = {
    myActorId: 1, consult: vi.fn(), openConsult: vi.fn(),
    actors: [{ id: 1, enabled: true, kind: 'human', teamId: 1 }, bot, { ...bot, id: 3 }],
    room: { isMember: true, readOnly: false, invitedIds: [], memberIds: [1, 2, 3] },
    session: { messages: [summary], creatorActorId: 1, status: 'blocked', workflowSnapshot: {},
      stages: [{ id: 'author', actorId: 2 }, { id: 'review', actorId: 3, inputs: ['author'] }] },
  }
  useSession.mockReturnValue(view)
  const html = renderToStaticMarkup(createElement(MessageTools, { message: summary, suggestions: false }))
  expect(html.match(/引用咨询/g)).toHaveLength(1)
  expect(html).not.toContain('交给')
  clicks.get('引用咨询')?.()
  expect(view.openConsult).toHaveBeenCalledExactlyOnceWith({ referenceId: 'output', actorId: 3, stageId: 'review' })
  expect(view.consult).not.toHaveBeenCalled()
})

it('取消后同轮消息不再出现操作，保留原文、状态及搜索锚点，异常失败仍有提示', () => {
  const opening: CollabMessage = { id: 'ask', type: 'human', actorId: 1, text: '核对次数', createdAt: '',
    consultationId: 'ask', referenceId: 'output' }
  const canceled: CollabMessage = { id: 'end', type: 'failed', actorId: 3, text: '已取消协作执行',
    createdAt: '', consultationId: 'ask' }
  const view = { myActorId: 1, actors: [], room: { isMember: true, readOnly: false },
    session: { messages: [opening, canceled], docs: [] } }
  useSession.mockReturnValue(view)
  const render = (message: CollabMessage) => renderToStaticMarkup(createElement(Message, {
    message, active: false, highlighted: false, items: [], suggestions: false,
  }))
  const asking = render(opening)
  expect(asking).toContain('核对次数')
  expect(asking).not.toContain('<button')
  const state = render(canceled)
  expect(state).toContain('已取消咨询')
  expect(state).toContain('data-message="end"')
  expect(state).not.toMatch(/<button|text-danger/)
  const failed = { ...canceled, consultationId: 'other', text: '服务不可用' }
  const error = render(failed)
  expect(error).toContain('服务不可用')
  expect(error).toContain('text-danger')
  expect(error).toContain('引用回复')
})
