import { t } from '../i18n'
import { readableError } from '../utils'
import { prepareFile, type PreparedFile } from './room-files'
import type { Room } from './room-model'

export const maxComposerFiles = 8

type Item = Omit<PreparedFile, 'preview'> & { preview?: PreparedFile['preview'], error?: string }
type Sender = (file: PreparedFile, signal: AbortSignal) => Promise<void>

export function readyFiles(items: Item[]): items is PreparedFile[] {
  return items.length > 0 && items.every(item => item.preview && !item.error)
}

export function createComposerFiles() {
  let state = { items: [] as Item[], busy: false, error: '' }
  let sender: Sender | undefined
  let sending: AbortController | undefined
  let checking = false
  const listeners = new Set<() => void>()

  function update(change: Partial<typeof state>) {
    state = { ...state, ...change }
    listeners.forEach(notify => notify())
  }

  async function checkFiles() {
    if (checking) return
    checking = true
    try {
      let item = state.items.find(item => !item.preview && !item.error)
      while (item) {
        let result: Item
        try {
          result = await prepareFile(item.file, item.id)
        } catch (error) {
          result = { ...item, error: readableError(error) || t('无法处理附件') }
        }
        if (state.items.includes(item))
          update({ items: state.items.map(current => current === item ? result : current) })
        item = state.items.find(item => !item.preview && !item.error)
      }
    } finally {
      checking = false
    }
  }

  function add(files: File[]) {
    if (!sender || state.busy || !files.length) return
    if (state.items.length + files.length > maxComposerFiles) {
      update({ error: t('每次最多添加 8 个附件') })
      return
    }
    const items = files.map(file => ({ id: crypto.randomUUID(), file }))
    update({ items: [...state.items, ...items], error: '' })
    void checkFiles()
  }

  function remove(id: string) {
    if (!state.busy) update({ items: state.items.filter(item => item.id !== id), error: '' })
  }

  async function send() {
    const { items } = state
    if (!sender || state.busy || !readyFiles(items)) return false
    sending = new AbortController()
    const { signal } = sending
    update({ busy: true, error: '' })
    try {
      for (const item of items) {
        if (signal.aborted || !sender) return false
        await sender(item, signal)
        update({ items: state.items.filter(current => current !== item) })
      }
      return !signal.aborted
    } catch (error) {
      if (!signal.aborted) update({ error: readableError(error) || t('附件发送失败') })
      return false
    } finally {
      sending = undefined
      update({ busy: false })
    }
  }

  return {
    subscribe(notify: () => void) {
      listeners.add(notify)
      return () => { listeners.delete(notify) }
    },
    snapshot: () => state,
    setSender(next?: Sender) {
      sender = next
      if (!next) sending?.abort()
    },
    clear() {
      sender = undefined
      sending?.abort()
      update({ items: [], error: '' })
    },
    add, remove, send,
  }
}

type Queue = ReturnType<typeof createComposerFiles>

// Owned by one collaboration page and account. Only non-empty queues retain files.
export function createComposerDrafts() {
  const drafts = new Map<string, { sessionId: string, queue: Queue }>()
  const key = (sessionId: string, dock: boolean) => JSON.stringify([sessionId, dock])

  return {
    get(sessionId: string, dock: boolean) {
      return drafts.get(key(sessionId, dock))?.queue ?? createComposerFiles()
    },
    track(sessionId: string, dock: boolean, queue: Queue) {
      const id = key(sessionId, dock)
      const stop = queue.subscribe(() => {
        if (queue.snapshot().items.length) drafts.set(id, { sessionId, queue })
        else drafts.delete(id)
      })
      return () => {
        stop()
        queue.setSender()
        // A file already submitted may still be acknowledged after abort.
        if (queue.snapshot().busy || !queue.snapshot().items.length) {
          drafts.delete(id)
          queue.clear()
        }
      }
    },
    prune(rooms?: Record<string, Pick<Room, 'isMember' | 'readOnly'>>) {
      for (const [id, { sessionId, queue }] of drafts) {
        const room = rooms?.[sessionId]
        if (room?.isMember && !room.readOnly) continue
        drafts.delete(id)
        queue.clear()
      }
    },
  }
}
