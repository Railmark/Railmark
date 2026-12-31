import { expect, it } from 'vitest'
import { scopeKey } from '@/lib/cloud/scope'
import { useTeamStore } from '@/lib/cloud/team-store'
import { localInbox, localInboxKey } from '@/lib/inbox/local'
import type { ReviewEvent } from '@/lib/inbox/types'

const owner = { teamId: 1, id: 22, kind: 'human', enabled: true, userId: 'local-owner', displayName: '本机' } as const
const team = { id: 1, name: '工作区', source: 'local', issuePrefix: 'RM', role: 'owner' } as const
const gate: ReviewEvent = {
  id: 'gate:s:m:m', kind: 'gate', sessionId: 's', messageId: 'm', requirementId: 1,
  createdAt: '2026-01-01T00:00:00Z', status: 'approval',
}
const task: ReviewEvent = {
  id: 'handoff:1:1:product:1', kind: 'handoff', revision: 1, requirementId: 1,
  createdAt: '2026-01-01T00:00:00Z', status: 'product',
}

function setup() {
  useTeamStore.setState({ teams: [team], actors: [owner], activeTeamId: 1, initialized: true, user: null })
  return scopeKey()
}

it('本机只保存来源指针，重开后保留读状态和已完成审核，旧投影不能覆盖结论', async () => {
  const scope = setup()
  const withText = { ...gate, title: '不缓存的原文' }
  await localInbox(scope, owner.id, [withText, task], [task.id, 'comment:skip', 'group:s:message'])
  const saved = localStorage.getItem(localInboxKey(scope, owner.id))!
  expect(saved).not.toContain(withText.title)
  expect(saved).not.toContain('comment:skip')
  // Refreshes in two tabs can carry different workspace timestamps for the
  // same assignment. They must not ping-pong storage notifications forever.
  await localInbox(scope, owner.id, [{ ...task, createdAt: '2026-01-03T12:00:00Z' }])
  expect(localStorage.getItem(localInboxKey(scope, owner.id))).toBe(saved)
  await localInbox(scope, owner.id, [{ ...gate, outcome: 'approved', readAt: '2026-01-01T01:00:00Z' }])
  await localInbox(scope, owner.id, [gate, task])
  const restored = await localInbox(setup(), owner.id, [])
  expect(restored.events).toHaveLength(2)
  expect(restored.events.find(event => event.id === gate.id)).toMatchObject({ outcome: 'approved', readAt: '2026-01-01T01:00:00Z' })
  expect(restored.readIds.sort()).toEqual([gate.id, task.id, 'group:s:message'].sort())
})

it('另一浏览上下文占用工作区写锁时排队，合并双方事件和回执', async ({ onTestFinished }) => {
  const scope = setup()
  const frame = document.createElement('iframe')
  document.body.append(frame)
  onTestFinished(() => frame.remove())
  const peer = frame.contentWindow!
  const key = localInboxKey(scope, owner.id)
  let queued: ReturnType<typeof localInbox> | undefined
  await peer.navigator.locks.request('railmark:' + scope, async () => {
    queued = localInbox(scope, owner.id, [gate], [gate.id])
    const locks = await navigator.locks.query()
    expect(locks.pending?.some(lock => lock.name === 'railmark:' + scope)).toBe(true)
    peer.localStorage.setItem(key, JSON.stringify({ events: [task], readIds: ['activity:s:done'] }))
  })
  const view = await queued
  expect(view?.events.map(row => row.id)).toEqual([task.id, gate.id])
  expect(view?.readIds).toEqual(['activity:s:done', gate.id])
})

it('切换资料使旧排队写入失效，停用的本机成员和占位成员都不能读取', async () => {
  const scope = setup()
  const late = localInbox(scope, owner.id, [gate], [gate.id])
  useTeamStore.setState({ teams: [{ ...team, id: 2 }], actors: [{ ...owner, teamId: 2 }], activeTeamId: 2 })
  await expect(late).rejects.toThrow()
  expect(localStorage.getItem(localInboxKey(scope, owner.id))).toBeNull()
  expect(await localInbox(scopeKey(), owner.id, [])).toEqual({ events: [], readIds: [] })
  await expect(localInbox(scope, owner.id, [])).rejects.toThrow()
  setup()
  useTeamStore.setState({ actors: [{ ...owner, enabled: false }, { ...owner, id: 25, userId: undefined }] })
  for (const id of [owner.id, 25]) await expect(localInbox(scope, id, [])).rejects.toThrow()
  expect(await localInbox(scope, 0, [gate])).toEqual({ events: [], readIds: [] })
  useTeamStore.setState({ teams: [{ ...team, source: 'cloud' }], actors: [owner] })
  await expect(localInbox(scopeKey(), owner.id, [])).rejects.toThrow()
})
