import { t } from '@/lib/i18n'
import { useEffect, useMemo, useRef, useState } from 'react'
import { DISCUSSION_CHANGED, goToSource, refreshInbox, useInbox } from '@/lib/discussion/inbox'
import { acknowledgeInboxSource } from '@/lib/inbox/navigation'
import { WorkspaceAdapter as api } from '@/lib/workspace-adapter'
import { readableError } from '@/lib/utils'
import { commentKey, type Comment, type Message } from '@/lib/discussion/types'

import { resolveThread } from '@/lib/discussion/repository'
import { createDrafts, type Draft } from './drafts'
import { locateParts, type passages } from './document-quotes'
import { askCommentBots } from '../discussion-bot'

export function locate(id = 'discussion') {
  const el = Array.from(document.querySelectorAll<HTMLElement>('#' + CSS.escape(id)))
    .find(node => node.getClientRects().length)
  if (!el) return false
  el.focus({ preventScroll: true })
  el.scrollIntoView({ block: 'center' })
  return document.activeElement === el
}

export function useDiscussion(id: number, pool = false) {
  const scope = commentKey(id)
  const drafts = useMemo(() => createDrafts(scope), [scope])
  const [sending, setSending] = useState('')
  const [passageIds, setPassageIds] = useState<string[]>([])
  const [blocks, setBlocks] = useState<ReturnType<typeof passages> | undefined>()
  const [active, activate] = useState('')
  const [status, filter] = useState<'all'|'open'|'resolved'>('all')
  function resume(target: Pick<Draft, 'anchor' | 'replyTo'>, move = false) {
    drafts.select(target, move)
    requestAnimationFrame(() => locate(pool ? 'pool-comment-input' : 'comment-input'))
  }
  function respond(replyTo: string) {
    resume(replyTo ? { replyTo } : { anchor: drafts.snapshot().returnTo })
  }
  const { items, target } = useInbox()
  const related = items.filter((n) => n.requirementId === id)
  const unread = related.filter((n) => !n.readAt)
  const [mine, setMine] = useState(false)
  const [rows, setRows] = useState<Comment[]>([])
  const locations = useMemo(() => new Map(blocks && rows.filter(r => r.anchor?.length)
    .map(r => [r.id, locateParts(blocks, r.anchor!)])), [blocks, rows])
  function reveal(key: string) {
    const range = locations.get(key)?.find(part => part.range)?.range
    if (!range) return
    activate(key)
    const parent = range.startContainer.parentElement
    requestAnimationFrame(() => {
      parent?.scrollIntoView({block:'center'})
      const viewport = parent?.closest('[data-slot="scroll-area-viewport"]')
      const rect = range.getBoundingClientRect()
      const box = viewport?.getBoundingClientRect()
      if (viewport && box && (rect.top < box.top || rect.bottom > box.bottom))
        viewport.scrollTop += rect.top - box.top - box.height / 2
    })
  }
  const [error, setError] = useState('')
  const [attempt, retry] = useState(0)
  const sequence = useRef(0)
  useEffect(() => {
    function read() {
      const n = ++sequence.current
      api
        .comments(id)
        .then((next) => {
          if (sequence.current !== n) return
          setRows(next)
          setError('')
        })
        .catch((e) => {
          if (sequence.current !== n) return
          setRows([])
          setError(readableError(e))
        })
    }
    const clear = () => {
      sequence.current++
      setRows([])
      setError(t('无法访问讨论，请重新核对团队。'))
    }
    read()
    window.addEventListener('railmark:discussion-denied', clear)
    window.addEventListener(DISCUSSION_CHANGED, read)
    const storage = (e: StorageEvent) => {
      if (e.key === scope) read()
    }
    window.addEventListener('storage', storage)
    window.addEventListener('online', read)
    return () => {
      sequence.current++
      window.removeEventListener('storage', storage)
      window.removeEventListener(DISCUSSION_CHANGED, read)
      window.removeEventListener('railmark:discussion-denied', clear)
      window.removeEventListener('online', read)
    }
  }, [id, scope, attempt])
  useEffect(() => {
    if (target?.requirementId !== id || !target.commentId) return
    setMine(false)
    filter('all')
    const found = rows.find(row => row.id === target.commentId)
    if (!found) return
    activate(found.rootId || found.id)
    const frame = requestAnimationFrame(() => {
      if (useInbox.getState().target !== target || !locate(target.commentId)) return
      if (acknowledgeInboxSource(target)) return
      goToSource(undefined)
      void refreshInbox([target.commentId!])
    })
    return () => cancelAnimationFrame(frame)
  }, [target, id, rows, mine, status])
  function jump(commentId?: string) {
    setMine(false)
    if (commentId) goToSource({ requirementId: id, commentId })
    else locate(pool ? 'pool-discussion' : 'discussion')
  }
  function jumpFromPassage(ids: string[]) {
    setPassageIds(ids)
    jump(ids.includes(active) ? active : ids[0])
  }
  async function resolve(root: string, resolved: boolean) {
    const next = await resolveThread(id, root, resolved)
    sequence.current++
    setRows(next)
    setError('')
    activate('')
  }
  async function send(message: Message, quotes: Record<number,string> = {}) {
    setSending(message.id)
    const next = await api.postComment(id, message).finally(() => setSending(''))
    sequence.current++
    setRows(next)
    setError('')
    const row = next.find(r => r.id === message.id)
    if (drafts.complete(message.id)) {
      setMine(false)
      filter('all')
      activate(row?.rootId || message.id)
      requestAnimationFrame(() => locate(message.id))
    }
    if (row?.botMentions?.length) {
      void askCommentBots(row, next, quotes).catch(e => setError(t('评论已发送，Bot 暂未回复') + ' · ' + readableError(e)))
    }
  }
  return { drafts, sending, resume, passageIds, jumpFromPassage, setBlocks, locations, active, activate, status, filter, reveal, resolve,
    related, unread, mine, setMine, jump, respond, id, rows, error, retry: () => retry((n) => n + 1), send }
}
export type Thread = ReturnType<typeof useDiscussion>
