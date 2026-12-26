import { ScrollViewport } from '@/components/ui/scroll-area'
import { t as translate } from '@/lib/i18n'
import { composingKey, primaryKey, usePlatform } from '@/lib/platform'
import { AtSign, Send, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTeamStore } from '@/lib/cloud/team-store'
import { commentKey, type Message } from '@/lib/discussion/types'
import { readableError } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import type { Thread } from './use-discussion'
import styles from './discussion.module.scss'

type Draft = Message & { tags: { id: number; token: string }[] }
function load(key: string): Draft {
  const saved = sessionStorage.getItem(key)
  return saved ? JSON.parse(saved) : { id: crypto.randomUUID(), body: '', tags: [] }
}

export function Composer({ thread }: { thread: Thread }) {
  const { submit, chord } = usePlatform()
  const { actors, squads, teams, activeTeamId: t } = useTeamStore()
  const cloud = teams.some((team) => team.id === t && team.source === 'cloud')
  const key = commentKey(thread.id) + ':draft:' + thread.reply
  const [draft, setDraft] = useState(() => load(key))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [caret, setCaret] = useState(-1)
  const [index, select] = useState(0)
  const [composing, compose] = useState(false)
  const saving = useRef(false)
  const writeTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const latestDraft = useRef<Draft | null>(null)
  const target = thread.rows.find((r) => r.id === thread.reply)
  const sendLabel = error ? translate('重试发送') : target ? translate('发送回复') : translate('发送评论')
  const input = () => document.getElementById('comment-input') as HTMLTextAreaElement
  const match = caret < 0 || composing ? null : /@([^@\s]*)$/.exec(draft.body.slice(0, caret))
  const options = match
    ? actors
        .filter((a) => a.enabled && a.teamId === t && a.kind === 'human' && (!cloud || a.userId))
        .map((a) => {
          const groups = squads.filter((s) => s.teamId === t && s.actorIds.includes(a.id)).map((s) => s.name)
          const label = [a.displayName + ' #' + a.id, ...groups, ...(a.jobs ?? [])].join(' · ')
          return { id: a.id, token: '@' + a.displayName + ' #' + a.id, label }
        })
        .filter((a) => a.label.toLowerCase().includes(match[1].toLowerCase()))
    : []
  const active = options[index] ?? options[0]
  useEffect(() => {
    if (active) document.getElementById('mention-' + active.id)?.scrollIntoView({ block: 'nearest' })
  }, [active?.id])
  function writeNow(message: Draft) {
    if (writeTimer.current) {
      clearTimeout(writeTimer.current)
      writeTimer.current = null
    }
    if (message.body) sessionStorage.setItem(key, JSON.stringify(message))
    else sessionStorage.removeItem(key)
  }
  function scheduleWrite(message: Draft) {
    latestDraft.current = message
    if (writeTimer.current) clearTimeout(writeTimer.current)
    writeTimer.current = setTimeout(() => {
      writeTimer.current = null
      writeNow(message)
    }, 300)
  }
  useEffect(() => () => {
    if (writeTimer.current && latestDraft.current) writeNow(latestDraft.current)
  }, [key])
  function change(body: string, pos = -1, tags = draft.tags) {
    const message = {
      id: crypto.randomUUID(),
      body,
      tags: tags.filter((tag) => {
        const start = body.indexOf(tag.token)
        return start >= 0 && !/\d/.test(body[start + tag.token.length] ?? '')
      }),
    }
    setCaret(pos)
    select(0)
    setDraft(message)
    setError('')
    if (body) scheduleWrite(message)
    else writeNow(message)
  }
  function insert(tag?: typeof active) {
    const el = input()
    const start = tag && match ? match.index : el.selectionStart
    const token = tag ? tag.token + ' ' : '@'
    const next = draft.body.slice(0, start) + token + draft.body.slice(tag ? caret : el.selectionEnd)
    const pos = start + token.length
    change(next, tag ? -1 : pos, tag ? [...draft.tags, { id: tag.id, token: tag.token }] : draft.tags)
    requestAnimationFrame(() => {
      el.focus()
      el.setSelectionRange(pos, pos)
    })
  }
  async function send() {
    if (!draft.body.trim() || saving.current || (thread.reply && !target)) return
    saving.current = true
    setBusy(true)
    writeNow(draft)
    try {
      await thread.send({ ...draft, replyTo: target?.id, mentions: draft.tags.map((a) => a.id) })
      if (load(key).id === draft.id) change('')
      if (target) thread.respond('', false)
    } catch (e) {
      setError(readableError(e))
    } finally {
      saving.current = false
      setBusy(false)
    }
  }
  useEffect(() => {
    const viewport = window.visualViewport
    function reveal() {
      if (document.activeElement === input()) input()?.scrollIntoView({ block: 'center' })
    }
    viewport?.addEventListener('resize', reveal)
    return () => viewport?.removeEventListener('resize', reveal)
  }, [])
  return (
    <form
      className={styles.composer}
      onSubmit={(e) => {
        e.preventDefault()
        void send()
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setCaret(-1)
      }}
    >
      {thread.reply && (
        <div className="flex items-center gap-2 text-xs text-muted">
          <span className="truncate">
            {translate('回复')} {target?.authorName}　{target?.body ?? translate('正在核对原评论')}
          </span>
          <Button
            size="icon-xs"
            type="button"
            aria-label={translate('取消回复')}
            variant="ghost"
            disabled={busy}
            onClick={() => thread.respond('')}
          >
            <X />
          </Button>
        </div>
      )}
      {match && (
        <ScrollViewport id="mentions" role="listbox" aria-label={translate('提及成员')} className={styles.options}>
          {!active && <p className="p-3 text-xs text-muted">{translate('未找到可提及的成员')}</p>}
          {options.map((a) => (
            <button
              type="button"
              key={a.id}
              role="option"
              aria-selected={active === a}
              id={'mention-' + a.id}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => insert(a)}
            >
              {a.label}
            </button>
          ))}
        </ScrollViewport>
      )}
      <Textarea
        id="comment-input"
        aria-label={translate('评论内容')}
        placeholder={translate('写评论，输入 @ 提及成员')}
        rows={2}
        maxLength={8000}
        aria-controls={match ? 'mentions' : undefined}
        aria-activedescendant={active ? 'mention-' + active.id : undefined}
        value={draft.body}
        disabled={busy}
        onChange={(e) => change(e.target.value, e.target.selectionStart)}
        onCompositionStart={() => compose(true)}
        onCompositionEnd={() => compose(false)}
        onClick={(e) => setCaret(e.currentTarget.selectionStart)}
        onKeyDown={(e) => {
          if (composingKey(e.nativeEvent) || composing || e.repeat) return
          if (match && e.key === 'Escape') {
            e.preventDefault()
            e.stopPropagation()
            setCaret(-1)
          } else if (active && ['ArrowUp', 'ArrowDown'].includes(e.key)) {
            e.preventDefault()
            select((index + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length)
          } else if (primaryKey(e.nativeEvent) && e.key === 'Enter') {
            e.preventDefault()
            void send()
          } else if (active && e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault()
            insert(active)
          }
        }}
      />
      {error && (
        <p role="alert" className="text-xs text-danger">
          {error}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
        <Button size="icon-xs" aria-label={translate('提及成员')} variant="ghost" type="button" disabled={busy} onClick={() => insert()}>
          <AtSign />
        </Button>
        {!cloud && <span>{translate('本地记录')}{draft.tags.length ? translate(' · 不发送提醒') : ''}</span>}
        {draft.body && !busy && <span>{translate('本页草稿')}</span>}
        <Button
          type="submit"
          aria-label={sendLabel}
          tooltip={sendLabel + ' (' + chord('Enter') + ')'}
          aria-keyshortcuts={submit}
          className="ms-auto"
          size="xs"
          isPending={busy}
          disabled={busy || !draft.body.trim() || (!!thread.reply && !target)}
        >
          <Send />
          {error || target ? sendLabel : translate('发送')}
        </Button>
      </div>
    </form>
  )
}
