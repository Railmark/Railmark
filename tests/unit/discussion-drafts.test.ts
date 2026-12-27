import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createDrafts } from '@/components/workspace/discussion/drafts'
import { capture } from '@/lib/discussion/anchors'

const one = { anchor: [capture({ blockId: 'one', section: 'scope', text: '退款进度' }, 0, 4)] }
const two = { anchor: [capture({ blockId: 'two', section: 'scope', text: '退款进度' }, 0, 4)] }
const bot = { token: '@分析 #101', id: 101, bot: true, quote: 'personal-policy' }
const person = { token: '@小林 #104', id: 104 }
const key = 'team-a:19'

beforeEach(() => {
  const data = new Map<string, string>()
  vi.stubGlobal('sessionStorage', {
    get length() { return data.size },
    key: (i: number) => [...data.keys()][i] ?? null,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
    removeItem: (key: string) => data.delete(key),
  })
})
afterEach(() => vi.unstubAllGlobals())

it('keeps a general comment and two identical passages in independent drafts, including the chosen recipients', () => {
  const book = createDrafts(key)
  book.edit('总体', [])
  book.select(one)
  expect(book.snapshot().current.body).toBe('')
  book.edit(bot.token, [bot])
  const first = book.snapshot().current
  book.select(two)
  expect(book.snapshot().current).toMatchObject({ ...two, body: '', tags: [] })
  book.edit(person.token, [person])
  const second = book.snapshot().current
  expect(createDrafts('team-b:19').snapshot().current.body).toBe('')
  expect(createDrafts('team-a:20').snapshot().current.body).toBe('')

  const reloaded = createDrafts(key)
  expect(reloaded.snapshot().current).toEqual(second)
  reloaded.select(one)
  expect(reloaded.snapshot().current).toEqual(first)
  reloaded.complete(first.id)
  expect(reloaded.snapshot().current.body).toBe('总体')
  reloaded.select(two)
  expect(reloaded.snapshot().current).toEqual(second)
  reloaded.select(one)
  expect(reloaded.snapshot().current.body).toBe('')
})

it('uses all quoted blocks, their section and offsets even for legacy passages without block IDs', () => {
  const book = createDrafts(key)
  const p = { ...one.anchor[0], blockId: '' }
  for (const [index, anchor] of [[p], [p, ...two.anchor], [{ ...p, start: 5 }], [{ ...p, section: 'acceptance' }]].entries()) {
    book.select({ anchor })
    expect(book.snapshot().current.body).toBe('')
    book.edit(String(index), [])
  }
  book.select({ anchor: [p, ...two.anchor] })
  expect(book.snapshot().current.body).toBe('1')
})

it('keeps each reply distinct from its root comment and resumes the active quote when sent', () => {
  const book = createDrafts(key)
  book.select(one)
  book.edit('评论', [])
  book.select({ replyTo: 'a' })
  book.edit(person.token, [person])
  book.select({ replyTo: 'b' })
  book.edit('第二条回复', [])
  const reloaded = createDrafts(key)
  reloaded.select({ replyTo: 'a' })
  const { current } = reloaded.snapshot()
  expect(current).toMatchObject({ body: person.token, tags: [person], replyTo: 'a' })
  expect(current.anchor).toBeUndefined()
  reloaded.complete(current.id)
  expect(reloaded.snapshot().current).toMatchObject({ ...one, body: '评论' })
  reloaded.select({ replyTo: 'b' })
  expect(reloaded.snapshot().current.body).toBe('第二条回复')
})

it('moves a draft only on request, keeps tags, resets the request id and protects an occupied destination', () => {
  const book = createDrafts(key)
  book.select(one)
  book.edit(bot.token, [bot])
  const id = book.snapshot().current.id
  book.select(two, true)
  expect(book.snapshot().current).toMatchObject({ ...two, body: bot.token, tags: [bot] })
  expect(book.snapshot().current.id).not.toBe(id)
  book.select(one)
  expect(book.snapshot().current.body).toBe('')
  book.edit(person.token, [person])
  book.select(two, true)
  expect(book.snapshot().current).toMatchObject({ ...one, tags: [person] })
  book.select(two)
  expect(book.snapshot().current.tags).toEqual([bot])
})

it('a delayed response removes only its own draft after a switch or a remount', () => {
  const request = createDrafts(key)
  request.select(one)
  request.edit('正在发送', [])
  const id = request.snapshot().current.id
  const reader = createDrafts(key)
  reader.select(two)
  reader.edit('刚刚写下', [])
  const latest = reader.snapshot().current
  expect(request.complete(id)).toBe(false)
  expect(reader.snapshot()).toEqual({ current: latest, others: [] })
  request.edit('修改过的草稿', [])
  expect(reader.complete(latest.id)).toBe(false)
  expect(request.snapshot().current.body).toBe('修改过的草稿')
})

it('retains old-format main comments and reply drafts, without reviving previously sent drafts', () => {
  const main = { id: crypto.randomUUID(), body: '旧草稿', tags: [] }
  sessionStorage.setItem(key + ':draft:', JSON.stringify(main))
  sessionStorage.setItem(key + ':quote', JSON.stringify(one.anchor))
  sessionStorage.setItem(key + ':reply', 'a')
  sessionStorage.setItem(key + ':draft:a', JSON.stringify({ id: crypto.randomUUID(), body: '回复', tags: [] }))
  const book = createDrafts(key)
  expect(book.snapshot().current).toMatchObject({ body: '回复', replyTo: 'a' })
  book.complete(book.snapshot().current.id)
  expect(book.snapshot().current).toMatchObject({ ...main, ...one })
  book.complete(main.id)
  expect(createDrafts(key).snapshot().current.body).toBe('')
})

it('survives malformed saved data and reports storage failures while keeping unsaved input', () => {
  sessionStorage.setItem(key + ':drafts', '{')
  const book = createDrafts(key)
  expect(book.snapshot().current.body).toBe('')
  const broken = vi.spyOn(sessionStorage, 'setItem').mockImplementation(() => { throw new Error('full') })
  book.edit('留在内存', [])
  expect(book.unsaved()).toBe(true)
  expect(createDrafts(key).snapshot().current.body).toBe('留在内存')
  broken.mockRestore()
  book.edit('恢复', [])
  expect(book.unsaved()).toBe(false)
})
