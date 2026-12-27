import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { batchLimit, readBatchLimit, saveBatchLimit } from '@/lib/collab/batch-limit'

let scope = 'team-a'
vi.mock('@/lib/cloud/scope', () => ({ scopeKey: () => scope }))

beforeEach(() => {
  scope = 'team-a'
  const storage = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
  })
})
afterEach(() => vi.unstubAllGlobals())

it('默认关闭，按工作区和编排流独立保存，支持关闭及四种批量', () => {
  expect(batchLimit(1)).toBe(0)
  for (const limit of [1, 2, 3, 5, 0]) {
    expect(saveBatchLimit(1, limit)).toBe(true)
    expect(batchLimit(1)).toBe(limit)
  }
  saveBatchLimit(1, 3)
  expect(batchLimit(2)).toBe(0)
  scope = 'team-b'
  expect(batchLimit(1)).toBe(0)
  saveBatchLimit(1, 5)
  scope = 'team-a'
  expect(batchLimit(1)).toBe(3)
})

it('拒绝未保存的编排流和无效批量，存储损坏时默认关闭', () => {
  expect(saveBatchLimit(0, 2)).toBe(false)
  expect(batchLimit(0)).toBe(0)
  expect(saveBatchLimit(1, 4)).toBe(false)
  vi.stubGlobal('localStorage', { getItem: () => '4' })
  expect(readBatchLimit(1)).toBeUndefined()
  expect(batchLimit(1)).toBe(0)
})

it('读写失败时向设置界面返回失败信号，执行端读取默认值', () => {
  const denied = () => { throw Error('denied') }
  vi.stubGlobal('localStorage', { getItem: denied, setItem: denied })
  expect(readBatchLimit(1)).toBeUndefined()
  expect(batchLimit(1)).toBe(0)
  expect(saveBatchLimit(1, 1)).toBe(false)
})
