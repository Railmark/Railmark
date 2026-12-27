import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { WorkActivity } from '@/components/workspace/collab/activity'
import { mergeActivity, piControlReady, replayCursor } from '@/lib/collab/activity-events'
import type { ActivityEvent, CollabMessage } from '@/lib/collab/types'

const useSession = vi.hoisted(() => vi.fn())
vi.mock('@/components/workspace/collab/context', () => ({ useSession, time: () => '14:27' }))

function event(seq: number, runId = 'first') {
  return { seq, runId, type: 'tool.start', timestamp: '', payload: {} }
}

it('只开放当前轮次的 Pi 指令，过期的重放事件不能重新开启入口', () => {
  const ready = { ...event(1), type: 'pi.control.ready' }
  const closed = { ...event(3), type: 'pi.control.closed' }
  expect(piControlReady([ready], 'second')).toBe(false)
  expect(piControlReady([ready, event(2)], 'first')).toBe(true)
  expect(piControlReady(mergeActivity([closed], [ready]), 'first')).toBe(false)
  expect(piControlReady([ready, { ...event(2), type: 'run.failed' }], 'first')).toBe(false)
})

it('replays earlier edit and verify events after a live event from the next stage', () => {
  const live = [event(1), event(4, 'second')]
  expect(replayCursor(live)).toBe(1)
  const replay = [event(2), event(3), event(4, 'second')]
  const merged = mergeActivity(live, replay)
  expect(merged.map(e => e.seq)).toEqual([1, 2, 3, 4])
  expect(replayCursor(merged)).toBe(4)
  expect(mergeActivity(merged, replay)).toBe(merged)
})

it('recovers a cold cache whose first live event has a high sequence and retains the latest 3000 events', () => {
  const live = [event(3005, 'second')]
  expect(replayCursor(live)).toBe(0)
  const merged = mergeActivity(live, Array.from({ length: 3005 }, (_, index) => event(index + 1)))
  expect(merged).toHaveLength(3000)
  expect(merged[0].seq).toBe(6)
  expect(merged.at(-1)?.seq).toBe(3005)
})

const cancel: CollabMessage = {
  id: 'stop', type: 'failed', actorId: 3, consultationId: 'ask', canceled: true, text: '已取消', createdAt: '',
}

function render(events: ActivityEvent[], messages: CollabMessage[] = [cancel]) {
  useSession.mockReturnValue({ events, session: { runId: 'first', messages, docs: [] } })
  return renderToStaticMarkup(createElement(WorkActivity))
}

it('咨询开始与取消各有明确状态，无明细时只有轮次标题可以展开', () => {
  const payload = { stage: '需求评审', turnId: 'turn' }
  const html = render([
    { ...event(1), actorId: '3', type: 'run.started', payload },
    { ...event(2), actorId: '3', type: 'run.canceled', payload: { ...payload, reason: '  ' } },
  ])
  expect(html.match(/需求评审/g)).toHaveLength(2)
  expect(html).toContain('已启动')
  expect(html).toContain('已取消咨询')
  expect(html.match(/<details/g)).toHaveLength(1)
  expect(html.match(/<summary/g)).toHaveLength(1)
  expect(html).not.toContain('<pre>')
})

it('历史记录和不同执行者不继承当前咨询的取消状态，完成和失败均尊重本轮事件', () => {
  const html = render([
    { ...event(1, 'older'), type: 'run.canceled', actorId: '3', payload: { reason: '已取消' } },
    { ...event(2), type: 'run.canceled', actorId: '4' },
    { ...event(3, 'other'), type: 'run.completed' },
    { ...event(4, 'failed'), type: 'run.failed', payload: { reason: '执行超时' } },
  ])
  expect(html).not.toContain('已取消咨询')
  expect(html.match(/已取消/g)).toHaveLength(2)
  expect(html).toContain('执行完成')
  expect(html).toContain('执行失败')
  expect(html).toContain('<pre>执行超时</pre>')
  expect(html.match(/<details/g)).toHaveLength(5)
})

it('只有退出码的工具无需展开，分段返回的文本与差异保留真实明细', () => {
  const html = render([
    { ...event(1), payload: { toolName: 'read_file', toolCallId: 'read' } },
    { ...event(2), type: 'tool.end', payload: { toolCallId: 'read', exitCode: 0 } },
    { ...event(3), type: 'tool.end', payload: { toolName: 'edit', diffPreview: '+ 文本' } },
    { ...event(4), type: 'stream.delta', payload: { delta: '已' } },
    { ...event(5), type: 'stream.delta', payload: { delta: '核对' } },
  ])
  expect(html).toContain('退出码 0')
  expect(html).toContain('<pre>+ 文本</pre>')
  expect(html).toContain('<pre>已核对</pre>')
  expect(html.match(/<details/g)).toHaveLength(3)
})

it('没有本机事件时，旧版咨询取消与普通流程失败保留各自语义', () => {
  const html = render([], [
    { ...cancel, canceled: undefined, text: '已取消协作执行' },
    { ...cancel, id: 'error', canceled: false, consultationId: undefined, text: '校验失败' },
  ])
  expect(html).toContain('已取消咨询')
  expect(html).toContain('校验失败')
  expect(html).not.toContain('<details')
})
