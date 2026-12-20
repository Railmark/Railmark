import { t } from '../../../lib/i18n'
import { useEffect, useRef, useState } from 'react'
import { DISCUSSION_CHANGED, goToSource, refreshInbox, useInbox } from '../../../lib/discussion/inbox'
import { WorkspaceAdapter as api } from '../../../lib/workspace-adapter'
import { readableError } from '../../../lib/utils'
import { commentKey, type Comment, type Message } from '../../../lib/discussion/types'

export function locate(id = 'discussion') {
  const el = document.getElementById(id)
  if (!el) return false
  el.focus({ preventScroll: true })
  el.scrollIntoView({ block: 'center' })
  return true
}

export function useDiscussion(id: number) {
  const [reply, setReply] = useState(() => sessionStorage.getItem(commentKey(id) + ':reply') || '')
  function respond(target: string, focus = true) {
    setReply(target)
    sessionStorage.setItem(commentKey(id) + ':reply', target)
    if (focus) requestAnimationFrame(() => locate('comment-input'))
  }
  const { items, target } = useInbox()
  const related = items.filter((n) => n.requirementId === id)
  const unread = related.filter((n) => !n.readAt)
  const [mine, setMine] = useState(false)
  const [rows, setRows] = useState<Comment[]>([])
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
      if (e.key === commentKey(id)) read()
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
  }, [id, attempt])
  useEffect(() => {
    if (target?.requirementId !== id || !target.commentId) return
    setMine(false)
    if (!rows.some((row) => row.id === target.commentId)) return
    const frame = requestAnimationFrame(() => {
      if (useInbox.getState().target !== target || !locate(target.commentId)) return
      goToSource(undefined)
      void refreshInbox([target.commentId!])
    })
    return () => cancelAnimationFrame(frame)
  }, [target, id, rows, mine])
  function jump(commentId?: string) {
    setMine(false)
    if (commentId) goToSource({ requirementId: id, commentId })
    else locate()
  }
  async function send(message: Message) {
    const next = await api.postComment(id, message)
    sequence.current++
    setRows(next)
    setError('')
    requestAnimationFrame(() => locate(message.id))
  }
  return { related, unread, mine, setMine, jump, reply, respond, id, rows, error, retry: () => retry((n) => n + 1), send }
}
export type Thread = ReturnType<typeof useDiscussion>
