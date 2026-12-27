import type { Message, QuotePart } from '@/lib/discussion/types'

type Target = Pick<Message, 'replyTo' | 'anchor'>
export type Draft = Target & {
  id: string
  body: string
  tags: { id: number; token: string; bot?: boolean; quote?: string }[]
}

type Book = {
  current: Draft
  others: Draft[]
  returnTo?: QuotePart[]
}

const empty = ({ replyTo, anchor }: Target = {}): Draft => ({
  id: '', body: '', tags: [], replyTo, anchor: replyTo ? undefined : anchor,
})

export function destination({ replyTo, anchor }: Target) {
  return JSON.stringify([replyTo, anchor?.map(p => [p.blockId, p.section, p.start, p.text, p.before, p.after])])
}

function openDraft(book: Book, target: Target, move = false): Book {
  const { current, others } = book
  const key = destination(target)
  if (destination(current) === key) return book
  const found = others.find(draft => destination(draft) === key)
  if (move) {
    // Moving a draft changes the payload. Never reuse a previous send's id or replace another draft.
    if (found || target.replyTo || current.replyTo || !current.body) return book
    return { current: { ...current, id: crypto.randomUUID(), anchor: target.anchor }, others }
  }
  const remaining = others.filter(draft => draft !== found)
  return {
    current: found ?? empty(target),
    others: current.body ? [current, ...remaining] : remaining,
    returnTo: target.replyTo ? current.replyTo ? book.returnTo : current.anchor : undefined,
  }
}

function validAnchor(parts?: QuotePart[]) {
  return !parts || (Array.isArray(parts) && parts.length > 0 && parts.every(p =>
    typeof p?.text === 'string' && typeof p.blockId === 'string' && typeof p.before === 'string' && typeof p.after === 'string'))
}

function validDraft(draft: Draft) {
  return typeof draft?.body === 'string' && typeof draft.id === 'string'
    && Array.isArray(draft.tags) && draft.tags.every(tag => Number.isInteger(tag?.id) && typeof tag.token === 'string')
    && (draft.replyTo ? typeof draft.replyTo === 'string' && !draft.anchor : validAnchor(draft.anchor))
}

// The previous format kept one main comment, its quote and each reply in separate entries.
function legacy(prefix: string): Book {
  const anchor = JSON.parse(sessionStorage.getItem(prefix + ':quote') || 'null') ?? undefined
  const replyTo = sessionStorage.getItem(prefix + ':reply') || undefined
  const start = prefix + ':draft:'
  const old = (id = '') => JSON.parse(sessionStorage.getItem(start + id) || 'null')
  const main = { ...(old() ?? empty()), anchor }
  const others: Draft[] = []
  for (let i = 0; i < sessionStorage.length; i++) {
    const key = sessionStorage.key(i)
    if (!key?.startsWith(start) || key === start) continue
    const id = key.slice(start.length)
    const reply = old(id)
    if (validDraft(reply) && reply.body) others.push({ ...reply, replyTo: id })
  }
  const book = { current: validDraft(main) ? main : empty(), others }
  return replyTo ? openDraft(book, { replyTo }) : book
}

const changes = new EventTarget()
const unsaved = new Map<string, string>()

export function createDrafts(prefix: string) {
  const key = prefix + ':drafts'
  let previous: string | null | undefined
  let book: Book = { current: empty(), others: [] }

  function snapshot(): Book {
    try {
      const raw = unsaved.get(key) ?? sessionStorage.getItem(key)
      if (raw !== previous) {
        previous = raw
        const next: Book = raw ? JSON.parse(raw) : legacy(prefix)
        if (validDraft(next.current) && next.others.every(validDraft) && validAnchor(next.returnTo)) book = next
      }
    } catch { /* Keep the in-memory draft if the browser blocks storage or the saved value is corrupt. */ }
    return book
  }

  function save(next: Book) {
    if (next === book) return
    book = next
    previous = JSON.stringify(next)
    try {
      sessionStorage.setItem(key, previous)
      unsaved.delete(key)
    } catch { unsaved.set(key, previous) }
    changes.dispatchEvent(new Event(key))
  }

  function complete(id: string) {
    // A response may arrive after switching quotes, replying or reopening this requirement.
    const latest = snapshot()
    if (latest.current.id !== id) {
      const sent = latest.others.find(draft => draft.id === id)
      if (sent) {
        const wasReturnTarget = latest.returnTo && destination(sent) === destination({ anchor: latest.returnTo })
        save({ ...latest, others: latest.others.filter(draft => draft !== sent),
          returnTo: wasReturnTarget ? undefined : latest.returnTo })
      }
      return false
    }
    const anchor = latest.current.replyTo ? latest.returnTo : undefined
    save(openDraft({ current: empty(latest.current), others: latest.others }, { anchor }))
    return true
  }

  return {
    snapshot,
    subscribe(listener: () => void) {
      changes.addEventListener(key, listener)
      return () => changes.removeEventListener(key, listener)
    },
    unsaved: () => unsaved.has(key),
    select: (target: Target, move?: boolean) => save(openDraft(snapshot(), target, move)),
    edit(body: string, tags: Draft['tags']) {
      const latest = snapshot()
      save({ ...latest, current: { ...latest.current, id: crypto.randomUUID(), body, tags } })
    },
    complete,
  }
}
