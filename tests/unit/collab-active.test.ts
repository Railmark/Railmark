import { beforeEach, expect, it, vi } from 'vitest'
import { openOrCreate } from '@/lib/collab/launch'
import { webLedger } from '@/lib/collab/ledger-web'
import type { CollabSession } from '@/lib/collab/types'

vi.mock('@/lib/planning/web', () => ({ locked: async (fn: () => unknown) => fn() }))
const session: CollabSession = {
  id: 'a', name: '协作', requirementId: 1, workflowId: 2, requirementKey: 'RM-1', revision: 0, updatedAt: '',
  stageIndex: 0, status: 'running', stages: [{ actorId: 2, slot: 'coder', title: '研发' }],
  messages: [], docs: [], comments: [], assets: [],
}

beforeEach(() => {
  const cache = new Map<string, string>()
  vi.stubGlobal('localStorage', { getItem: (key: string) => cache.get(key), setItem: (key: string, value: string) => cache.set(key, value) })
})

it('两个窗口同时启动同一编排只有一个新会话，其余只打开已有实例', async () => {
  const start = (id: string) => {
    const web = webLedger<CollabSession>('team')
    return openOrCreate({ list: () => web({ action: 'list' }), offline: () => false }, 1, 2, async () => {
      const snapshot = { ...session, id }
      await web({ action: 'save', id, revision: 0, snapshot })
      return { ...snapshot, revision: 1 }
    })
  }
  const results = await Promise.all([start('a'), start('b')])
  expect(results.filter(r => !r.sessions)).toHaveLength(1)
  expect(results[0].session).toEqual(results[1].session)
  const web = webLedger<CollabSession>('team')
  const id = results[0].session.id
  const completed = { ...session, id, revision: 1, status: 'completed' as const }
  await web({ action: 'save', id, revision: 1, snapshot: completed })
  await start('new')
  await expect(web({ action: 'save', id, revision: 2, snapshot: { ...session, id, revision: 2 } }))
    .rejects.toThrow('[COLLAB_ACTIVE]')
  expect(await web({ action: 'list' })).toMatchObject([{ id, status: 'completed' }, { id: 'new', status: 'running' }])
})

it('已有失败实例与阻塞实例可恢复，其他编排和完成历史不阻挡创建', async () => {
  for (const status of ['blocked', 'failed', 'completed'] as const) {
    const create = vi.fn(async () => ({ ...session, id: 'new' }))
    const rows = [{ ...session, status }, { ...session, workflowId: 3 }, { ...session, requirementId: 2 }]
    const result = await openOrCreate({ list: async () => rows, offline: () => false }, 1, 2, create)
    expect(result.session.id).toBe(status === 'completed' ? 'new' : 'a')
    expect(create).toHaveBeenCalledTimes(status === 'completed' ? 1 : 0)
  }
})
