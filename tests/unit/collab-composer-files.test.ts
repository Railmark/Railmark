import { afterEach, expect, it, vi } from 'vitest'
import * as attachments from '@/lib/collab/attachment'
import { createComposerDrafts, createComposerFiles, maxComposerFiles } from '@/lib/collab/composer-files'
import { prepareFile, uploadPreparedFile } from '@/lib/collab/room-files'
import { applyLocal, localRoom } from '@/lib/collab/room-model'
import type { CollabSession } from '@/lib/collab/types'

vi.mock('@/lib/cloud/scope', () => ({ ensureCurrent: vi.fn() }))
vi.mock('@/lib/cloud/supabase-client', () => ({ getSupabase: vi.fn() }))

afterEach(() => vi.unstubAllGlobals())

function file(name: string) {
  return new File([name], name)
}

it('按添加次序串行预检，忽略已移除的文件，保留可移除的失败项', async () => {
  const queue = createComposerFiles()
  const send = vi.fn()
  queue.setSender(send)
  const first = file('first.ts')
  const second = file('second.md')
  const gate = Promise.withResolvers<ArrayBuffer>()
  vi.spyOn(first, 'arrayBuffer').mockReturnValue(gate.promise)
  const read = vi.spyOn(second, 'arrayBuffer')
  queue.add([first, second, file('bad.exe')])
  expect(queue.snapshot().items).toHaveLength(3)
  expect(read).not.toHaveBeenCalled()
  queue.remove(queue.snapshot().items[0].id)
  expect(await queue.send()).toBe(false)
  gate.resolve(await file('first.ts').arrayBuffer())
  await vi.waitFor(() => expect(queue.snapshot().items[1].error).toBeTruthy())
  expect(queue.snapshot().items[0].preview).toEqual({ text: 'second.md' })
  expect(await queue.send()).toBe(false)
  queue.remove(queue.snapshot().items[1].id)
  expect(await queue.send()).toBe(true)
  expect(send).toHaveBeenCalledTimes(1)
})

it('拒绝超额选择和无权限添加', () => {
  const queue = createComposerFiles()
  const files = Array.from({ length: maxComposerFiles }, () => file('a.md'))
  queue.add(files)
  expect(queue.snapshot().items).toEqual([])
  queue.setSender(vi.fn())
  queue.add(files)
  queue.add([file('extra.ts')])
  expect(queue.snapshot().items).toHaveLength(maxComposerFiles)
  expect(queue.snapshot().error).toBeTruthy()
  queue.clear()
})

it('防止重复提交，失败后从未确认的文件开始重试并复用预检结果和消息编号', async () => {
  const queue = createComposerFiles()
  const send = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(Error('发送失败'))
  queue.setSender(send)
  queue.add([file('a.md'), file('b.ts'), file('c.txt')])
  await vi.waitFor(() => expect(queue.snapshot().items.every(item => item.preview)).toBe(true))
  const [a, b, c] = queue.snapshot().items
  const first = queue.send()
  expect(await queue.send()).toBe(false)
  expect(await first).toBe(false)
  expect(queue.snapshot().items).toEqual([b, c])
  expect(queue.snapshot().error).toBe('发送失败')
  expect(await queue.send()).toBe(true)
  expect(send.mock.calls.map(([item]) => item)).toEqual([a, b, b, c])
  expect(send.mock.calls[2][0]).toBe(b)
  expect(queue.snapshot().items).toEqual([])
})

it.each(['失去权限', '切群或卸载'])('%s 时停止发送剩余附件', async reason => {
  const queue = createComposerFiles()
  const gate = Promise.withResolvers<void>()
  const send = vi.fn(() => gate.promise)
  queue.setSender(send)
  queue.add([file('a.md'), file('b.ts')])
  await vi.waitFor(() => expect(queue.snapshot().items.every(item => item.preview)).toBe(true))
  const sending = queue.send()
  if (reason === '失去权限') queue.setSender()
  else queue.clear()
  queue.setSender(send)
  gate.resolve()
  expect(await sending).toBe(false)
  expect(send).toHaveBeenCalledTimes(1)
  expect(queue.snapshot().items).toHaveLength(reason === '失去权限' ? 1 : 0)
})

it('切群保留待发附件和预检结果，主输入、文档输入和其他群互相隔离', async () => {
  const drafts = createComposerDrafts()
  const queue = drafts.get('a', false)
  const leave = drafts.track('a', false, queue)
  const first = vi.fn()
  queue.setSender(first)
  const input = file('plan.md')
  const read = vi.spyOn(input, 'arrayBuffer')
  queue.add([input])
  const id = queue.snapshot().items[0].id
  leave()
  expect(await queue.send()).toBe(false)
  expect(drafts.get('a', true).snapshot().items).toEqual([])
  expect(drafts.get('b', false).snapshot().items).toEqual([])
  expect(createComposerDrafts().get('a', false).snapshot().items).toEqual([])
  const restored = drafts.get('a', false)
  const cleanup = drafts.track('a', false, restored)
  await vi.waitFor(() => expect(restored.snapshot().items[0].preview).toEqual({ text: 'plan.md' }))
  expect(restored.snapshot().items[0].id).toBe(id)
  expect(read).toHaveBeenCalledOnce()
  const send = vi.fn()
  restored.setSender(send)
  expect(first).not.toHaveBeenCalled()
  expect(send).not.toHaveBeenCalled()
  expect(await restored.send()).toBe(true)
  expect(send).toHaveBeenCalledOnce()
  expect(drafts.get('a', false)).not.toBe(restored)
  cleanup()
})

it('丢失权限和退出协作时清除未显示群的附件，其他可写群保留', () => {
  const drafts = createComposerDrafts()
  const writable = { isMember: true, readOnly: false }
  const stage = (id: string, dock: boolean) => {
    const queue = drafts.get(id, dock)
    const leave = drafts.track(id, dock, queue)
    queue.setSender(vi.fn())
    queue.add([file('plan.md')])
    leave()
    return queue
  }
  const removed = stage('a', false)
  const readOnly = stage('b', true)
  const active = stage('c', false)
  drafts.prune({ a: { ...writable, isMember: false }, b: { ...writable, readOnly: true }, c: writable })
  expect(removed.snapshot().items).toEqual([])
  expect(readOnly.snapshot().items).toEqual([])
  expect(drafts.get('c', false)).toBe(active)
  drafts.prune()
  expect(active.snapshot().items).toEqual([])
  expect(drafts.get('c', false)).not.toBe(active)
})

it('发送中切群中断旧队列，晚到的回执不会影响新附件', async () => {
  const drafts = createComposerDrafts()
  const queue = drafts.get('a', false)
  const leave = drafts.track('a', false, queue)
  const gate = Promise.withResolvers<void>()
  const send = vi.fn((_file, _signal: AbortSignal) => gate.promise)
  queue.setSender(send)
  queue.add([file('a.md'), file('b.md')])
  await vi.waitFor(() => expect(queue.snapshot().items.every(item => item.preview)).toBe(true))
  const sending = queue.send()
  leave()
  expect(send.mock.calls[0][1].aborted).toBe(true)
  const fresh = drafts.get('a', false)
  const cleanup = drafts.track('a', false, fresh)
  fresh.setSender(vi.fn())
  fresh.add([file('new.md')])
  gate.resolve()
  expect(await sending).toBe(false)
  expect(send).toHaveBeenCalledOnce()
  expect(fresh.snapshot().items.map(item => item.file.name)).toEqual(['new.md'])
  cleanup()
})

it('预检后无需重复解析，取消时不提交消息', async () => {
  const input = file('input.ts')
  const preview = vi.spyOn(attachments, 'previewAttachment')
  const prepared = await prepareFile(input)
  const commit = vi.fn()
  const controller = new AbortController()
  const send = () => uploadPreparedFile('scope', 'room', prepared, true, 0, commit, controller.signal)
  await send()
  await send()
  expect(preview).toHaveBeenCalledTimes(1)
  expect(commit.mock.calls[0][1]).toEqual(commit.mock.calls[1][1])
  const cancelled = send()
  controller.abort()
  await expect(cancelled).rejects.toThrow()
  expect(commit).toHaveBeenCalledTimes(2)
})

it('本地提交失败后复用同一份字节，拒绝同编号的不同内容', async () => {
  const stored = new Map<string, string>()
  const add = vi.fn((value: string, key: string) => stored.set(key, value))
  vi.stubGlobal('indexedDB', {
    open() {
      const request = {
        result: {
          close: vi.fn(),
          transaction() {
            let aborted = false
            const tx = {
              oncomplete: vi.fn(), onabort: vi.fn(),
              abort() { aborted = true },
              objectStore: () => ({
                add,
                get(key: string) {
                  const read = { result: stored.get(key), onsuccess: vi.fn() }
                  queueMicrotask(() => {
                    read.onsuccess()
                    if (aborted) tx.onabort()
                    else tx.oncomplete()
                  })
                  return read
                },
              }),
            }
            return tx
          },
        },
        onsuccess: vi.fn(),
      }
      queueMicrotask(() => request.onsuccess())
      return request
    },
  })
  const prepared = await prepareFile(file('a.md'))
  const commit = vi.fn().mockRejectedValueOnce(Error('保存失败'))
  const send = (item = prepared) => uploadPreparedFile('scope', 'room', item, false, 0, commit)
  await expect(send()).rejects.toThrow('保存失败')
  await send()
  await expect(send(await prepareFile(file('b.md'), prepared.id))).rejects.toThrow('消息编号已使用')
  expect(add).toHaveBeenCalledTimes(1)
  expect(commit).toHaveBeenCalledTimes(2)
  expect([...stored.values()]).toEqual([btoa('a.md')])
})

it('本地消息重试只接受同一发送人和附件元数据', () => {
  const session = { stages: [], messages: [], comments: [] } as unknown as CollabSession
  const room = { ...localRoom(session, [], 1), isMember: true }
  const attachment = { name: 'a.md', format: 'md', size: 1 }
  const command = { action: 'file' as const, data: { id: 'file', content: 'YQ==', attachment } }
  const record = applyLocal(session, room, 1, command)
  const saved = { ...room, ...record }
  expect(applyLocal(session, saved, 1, command)).toEqual(record)
  expect(() => applyLocal(session, saved, 2, command)).toThrow()
  expect(() => applyLocal(session, saved, 1, {
    ...command, data: { ...command.data, attachment: { ...attachment, name: 'b.md' } },
  })).toThrow()
})
