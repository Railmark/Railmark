import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { hasPoolDraft, readPoolDrafts, savePoolDrafts, type PoolDraft } from '@/components/workspace/pool/pool-compose-draft'
import { makeReq } from '../browser/dashboard-fixture'

const first: PoolDraft = {
  draft: makeReq({ id: 0, versionId: 1, title: '退款通知', plannedDate: '2026-12-29' }),
  customLine: false, links: [], retryKey: 'first',
  decision: { range: '1/2026-12-01/2026-12-28/2026-12-29', method: 'keep' },
}
const second: PoolDraft = {
  draft: makeReq({ id: 0, versionId: 0, title: '导出详情', plannedDate: '2026-12-31' }),
  customLine: true, links: [],
}
beforeEach(() => {
  const storage = new Map<string, string>()
  vi.stubGlobal('sessionStorage', {
    getItem: storage.get.bind(storage),
    setItem: storage.set.bind(storage),
    removeItem: storage.delete.bind(storage),
  })
})
afterEach(() => { vi.unstubAllGlobals() })

test('升级时恢复原草稿，保留原稿另建后仍按工作区隔离', () => {
  sessionStorage.setItem('a', JSON.stringify(first))
  expect(readPoolDrafts('a')).toEqual([first])
  expect(savePoolDrafts('a', [second, first])).toBe(true)
  expect(readPoolDrafts('a')).toEqual([second, first])
  expect(hasPoolDraft('b')).toBe(false)
  expect(savePoolDrafts('a', [first])).toBe(true)
  expect(readPoolDrafts('a')).toEqual([first])
  expect(savePoolDrafts('a', [])).toBe(true)
  expect(hasPoolDraft('a')).toBe(false)
})

test('恢复只接受新建草稿，单条过期不影响其他草稿', () => {
  sessionStorage.setItem('a', JSON.stringify([null, {}, { ...first, draft: { ...first.draft, id: 17 } }, second]))
  expect(readPoolDrafts('a')).toEqual([second])
})

test('另建草稿超额时读回最新内容，与其他工作区隔离，恢复写入时释放备份', () => {
  savePoolDrafts('a', [first])
  const write = vi.spyOn(sessionStorage, 'setItem').mockImplementation(() => { throw new Error('storage quota') })
  expect(savePoolDrafts('a', [second, first])).toBe(false)
  expect(JSON.parse(sessionStorage.getItem('a')!)).toEqual([first])
  expect(readPoolDrafts('a')).toEqual([second, first])
  expect(readPoolDrafts('b')).toEqual([])
  // Starting another issue shifts the returned array, never the in-memory backup.
  readPoolDrafts('a').shift()
  expect(readPoolDrafts('a')).toEqual([second, first])
  write.mockRestore()
  expect(savePoolDrafts('a', [second])).toBe(true)
  sessionStorage.removeItem('a')
  expect(readPoolDrafts('a')).toEqual([])
})

test('清空草稿时存储暂不可用也不能复活原稿', () => {
  savePoolDrafts('a', [first])
  const remove = vi.spyOn(sessionStorage, 'removeItem').mockImplementation(() => { throw new Error('blocked') })
  expect(savePoolDrafts('a', [])).toBe(false)
  expect(readPoolDrafts('a')).toEqual([])
  remove.mockRestore()
  expect(savePoolDrafts('a', [])).toBe(true)
  expect(hasPoolDraft('a')).toBe(false)
})
