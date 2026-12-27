import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { effectivePreferences, filtersForSession, isArchived, queueKey, queueResults, queueRows, readPreferences, savePreference } from '@/lib/collab/queue-preferences'
import { localRoom, roomView } from '@/lib/collab/room-model'
import type { CollabSession, CollabView } from '@/lib/collab/types'

const running: CollabSession = {
  id: 'a', name: '账单核对', requirementKey: 'RM-1', requirementId: 1, workflowId: 1, status: 'running',
  stages: [{ actorId: 2, slot: 'coder', title: '研发' }, { actorId: 3, slot: 'tester', title: '复验' }],
  stageIndex: 0, docs: [], comments: [], messages: [], assets: [], revision: 0, updatedAt: '',
}
const blocked: CollabSession = {
  ...running, id: 'b', name: '收款', requirementKey: 'RM-2', status: 'blocked',
  gate: { id: 'gate', ownerActorId: 1, kind: 'question', reason: '确认' },
}
const done: CollabSession = { ...running, id: 'c', status: 'completed' }
const view: Pick<CollabView, 'sessions' | 'actors' | 'myActorId'> = {
  sessions: [running, blocked, done], myActorId: 1,
  actors: [
    { id: 1, displayName: '小林', teamId: 1, enabled: true, kind: 'human' },
    { id: 3, displayName: 'Tester', teamId: 1, enabled: true, kind: 'bot' },
  ],
}
const key = queueKey('team', 1)

beforeEach(() => {
  const data = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (id: string) => data.get(id) ?? null,
    setItem: (id: string, value: string) => data.set(id, value),
  })
})
afterEach(() => vi.unstubAllGlobals())

it('个人置顶优先，取消后保持原顺序，不影响其他身份或团队', () => {
  const pinned = savePreference(key, {}, 'b', { pinnedAt: 1 })
  expect(queueRows(view, readPreferences(key), 'active', '')).toEqual([blocked, running])
  expect(readPreferences(queueKey('other', 1))).toEqual({})
  expect(readPreferences(queueKey('team', 2))).toEqual({})
  const reset = savePreference(key, pinned, 'b', { pinnedAt: undefined })
  expect(queueRows(view, reset, 'active', '')).toEqual([running, blocked])
  expect(view.sessions).toEqual([running, blocked, done])
})

it('云端取消置顶后旧设备缓存不能恢复置顶或旧归档状态', () => {
  const local = { b: { pinnedAt: 100 }, c: { archived: false } }
  const rooms = { b: { preference: {} }, c: { preference: {} } }
  const cloud = effectivePreferences(local, { cloud: true, rooms })
  expect(queueRows(view, cloud, 'active', '')).toEqual([running, blocked])
  expect(isArchived(done, cloud)).toBe(true)
  expect(effectivePreferences(local, { cloud: false, rooms })).toEqual(local)
  expect(effectivePreferences(local, { cloud: true, rooms: {} })).toEqual(local)
})

it('默认归档已完成会话，手动归档仍保留待我确认入口，恢复不改执行状态', () => {
  expect(queueRows(view, {}, 'archived', '')).toEqual([done])
  const archived = savePreference(key, {}, 'b', { archived: true })
  expect(queueRows(view, archived, 'active', '')).toEqual([running])
  expect(queueRows(view, archived, 'archived', '')).toEqual([blocked, done])
  expect(queueRows(view, archived, 'decision', '')).toEqual([blocked])
  expect(queueRows({ ...view, myActorId: 2 }, archived, 'decision', '')).toEqual([])
  const restored = savePreference(key, archived, 'b', { archived: false })
  expect(queueRows(view, restored, 'active', '')).toEqual([running, blocked])
  expect(blocked.status).toBe('blocked')
})

it('按成员、阶段、会话和需求编号组合搜索，排除未参与的成员', () => {
  expect(queueRows(view, {}, 'active', '  TESTER  复验 rm-1 账单 ')).toEqual([running])
  expect(queueRows(view, {}, 'active', '小林')).toEqual([blocked])
  expect(queueRows(view, {}, 'active', '不存在')).toEqual([])
})

it('筛选只允许当前会话在结果内时操作，其他结果和空列表都不替换选中会话', () => {
  const current = { ...view, session: running }
  const query = (filter: string, query = '') => queueResults(current, {}, { filter, query, mine: false })
  expect(query('active', 'RM-1').selected).toBe(true)
  expect(query('active', 'RM-2')).toMatchObject({ rows: [blocked], selected: false, empty: false })
  expect(query('decision')).toMatchObject({ rows: [blocked], selected: false, empty: false })
  expect(query('active', '不存在')).toMatchObject({ rows: [], selected: false, empty: true })
  expect(query('archived')).toMatchObject({ rows: [done], selected: false })
  expect(queueResults({ ...view, session: blocked }, {}, { filter: 'decision', query: '', mine: false }).selected).toBe(true)
  expect(queueResults(current, {}, filtersForSession(current, {})).selected).toBe(true)
})

it('切换到我参与后收起团队中其他群，清除筛选按原群的归档与成员状态恢复', () => {
  const current = { ...view, session: running }
  const rooms = { a: { ...roomView(localRoom(running, view.actors, 1), 1), isMember: false } }
  expect(queueResults(current, {}, { filter: 'active', query: '', mine: true }, rooms).selected).toBe(false)
  const preferences = { a: { archived: true } }
  const filters = filtersForSession(current, preferences, rooms)
  expect(filters).toEqual({ filter: 'archived', query: '', mine: false })
  expect(queueResults(current, preferences, filters, rooms).selected).toBe(true)
})

it('提及筛选按实际显示的消息匹配，已读和归档群也可选中，隐藏同群的未命中消息', () => {
  const current = { ...view, session: done }
  const room = roomView(localRoom(done, view.actors, 1, {
    preference: {}, readThrough: 1,
    messages: [{ id: 'm', seq: 1, kind: 'message', actorId: 3, text: '确认手续费', createdAt: '',
      mentions: [1], received: true }],
  }), 1)
  const search = (query: string) => queueResults(current, {}, { filter: 'mentions', query, mine: true }, { c: room })
  expect(search('手续费')).toMatchObject({ mentions: [{ session: done, read: true }], selected: true })
  expect(search('Tester').selected).toBe(true)
  expect(search('收款')).toMatchObject({ mentions: [], selected: false, empty: true })
  expect(queueResults({ ...view, session: running }, {}, { filter: 'mentions', query: '', mine: true }, { c: room })
    .selected).toBe(false)
})

it('存储损坏或拒绝读写时仍可操作并在抽屉重新打开时保留偏好', () => {
  localStorage.setItem(key, '{"b":null,"c":{"archived":"false"}}')
  expect(readPreferences(key)).toEqual({})
  const denied = () => { throw Error('denied') }
  vi.stubGlobal('localStorage', { getItem: denied, setItem: denied })
  expect(readPreferences(key)).toEqual({})
  const next = savePreference(key, {}, 'a', { archived: true })
  expect(readPreferences(key)).toEqual(next)
  expect(readPreferences(queueKey('team', 2))).toEqual({})
})
