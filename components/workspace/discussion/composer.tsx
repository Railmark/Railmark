import { ScrollViewport } from '@/components/ui/scroll-area'
import { t as translate } from '@/lib/i18n'
import { composingKey, primaryKey, usePlatform } from '@/lib/platform'
import { AtSign, Send, X, Quote } from 'lucide-react'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useTeamStore } from '@/lib/cloud/team-store'
import { DraftChoices } from './choices'
import { destination, type Draft } from './drafts'
import { readableError } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { BotOption, botQuote } from '../discussion-bot'
import { BotCharacterAvatar } from '../team/bot-character-avatar'
import type { Thread } from './use-discussion'
import styles from './discussion.module.scss'

export function Composer({ thread, pool }: { thread: Thread; pool?: boolean }) {
  const { subscribe, snapshot } = thread.drafts
  const { current, others } = useSyncExternalStore(subscribe, snapshot, snapshot)
  return <DraftEditor key={destination(current)} thread={thread} pool={pool} draft={current} others={others} />
}

function DraftEditor({ thread, pool, draft, others }: { thread: Thread; pool?: boolean; draft: Draft; others: Draft[] }) {
  const { submit, chord } = usePlatform()
  const { actors, squads, teams, activeTeamId: t } = useTeamStore()
  const cloud = teams.some((team) => team.id === t && team.source === 'cloud')
  const busy = !!thread.sending && thread.sending === draft.id
  const keepQuote = !!draft.body && others.some(d => !d.anchor && !d.replyTo)
  const [error, setError] = useState('')
  const [caret, setCaret] = useState(-1)
  const [index, select] = useState(0)
  const [composing, compose] = useState(false)
  const saving = useRef(false)
  const target = thread.rows.find((r) => r.id === draft.replyTo)
  const sendLabel = error ? translate('重试发送') : target ? translate('发送回复') : translate('发送评论')
  const input = useRef<HTMLTextAreaElement>(null)
  const match = caret < 0 || composing ? null : /@([^@\s]*)$/.exec(draft.body.slice(0, caret))
  const options = match
    ? actors
        .filter((a) => a.enabled && a.teamId === t && (a.kind === 'bot' || !cloud || a.userId))
        .map((a) => {
          const groups = squads.filter((s) => s.teamId === t && s.actorIds.includes(a.id)).map((s) => s.name)
          const label = [a.displayName + ' #' + a.id, ...groups, ...(a.jobs ?? [])].join(' · ')
          return { id: a.id, actor: a, token: '@' + a.displayName + ' #' + a.id, label }
        })
        .filter((a) => a.label.toLowerCase().includes(match[1].toLowerCase()))
    : []
  const active = options[index] ?? options[0]
  useEffect(() => {
    if (active) document.getElementById('mention-' + active.id)?.scrollIntoView({ block: 'nearest' })
  }, [active?.id])
  function change(body: string, pos = -1, tags = draft.tags) {
    setCaret(pos)
    select(0)
    setError('')
    thread.drafts.edit(body, tags.filter((tag) => {
      const start = body.indexOf(tag.token)
      return start >= 0 && !/\d/.test(body[start + tag.token.length] ?? '')
    }))
  }
  function insert(tag?: typeof active) {
    const el = input.current
    if (!el) return
    const start = tag && match ? match.index : el.selectionStart
    const token = tag ? tag.token + ' ' : '@'
    const next = draft.body.slice(0, start) + token + draft.body.slice(tag ? caret : el.selectionEnd)
    const pos = start + token.length
    const bot = tag?.actor.kind === 'bot'
    change(next, tag ? -1 : pos, tag ? [...draft.tags.filter(t => t.id !== tag.id),
      { id: tag.id, token: tag.token, bot, quote: bot ? botQuote(tag.id) : undefined }] : draft.tags)
    requestAnimationFrame(() => {
      el.focus()
      el.setSelectionRange(pos, pos)
    })
  }
  async function send() {
    if (!draft.body.trim() || saving.current || thread.sending || (draft.replyTo && !target)) return
    saving.current = true
    try {
      await thread.send({ id: draft.id, body: draft.body, replyTo: draft.replyTo, anchor: draft.anchor,
        mentions: draft.tags.filter(a => !a.bot).map(a => a.id), botMentions: draft.tags.filter(a => a.bot).map(a => a.id) },
        Object.fromEntries(draft.tags.map(t => [t.id, t.quote || ''])))
      setError('')
      setCaret(-1)
    } catch (e) {
      setError(readableError(e))
    } finally {
      saving.current = false
    }
  }
  useEffect(() => {
    const viewport = window.visualViewport
    function reveal() {
      if (document.activeElement === input.current) input.current?.scrollIntoView({ block: 'center' })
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
      {!draft.replyTo && !!draft.anchor?.length && <div className={styles.pendingQuote}>
        <Quote className="size-3 shrink-0" aria-hidden />
        <span className="line-clamp-3 whitespace-pre-line">{draft.anchor.map(p => p.text).join('\n')}</span>
        <Button size="icon-xs" type="button" className="ms-auto shrink-0" variant="ghost" disabled={busy}
          tooltip={keepQuote ? translate('收起并保留草稿') : translate('移除引用')}
          onClick={() => thread.resume({}, !!draft.body && !keepQuote)}><X /></Button>
      </div>}
      {draft.replyTo && (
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
              {a.actor.kind === 'bot' ? <span className="flex items-center gap-2">
                <BotCharacterAvatar avatar={a.actor.botConfig?.avatar} size={22}
                  seed={{ id: a.id, name: a.actor.displayName, role: a.actor.botRole }} />
                <span className="min-w-0"><span className="block truncate">{a.label}</span><BotOption id={a.id} /></span>
              </span> : a.label}
            </button>
          ))}
        </ScrollViewport>
      )}
      <Textarea
        ref={input}
        id={pool ? 'pool-comment-input' : 'comment-input'}
        aria-label={translate('评论内容')}
        placeholder={translate('写评论，输入 @ 提及成员或 Bot')}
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
        {draft.tags.filter(a => a.bot).map(a => <span key={a.id}>{a.token} <BotOption id={a.id} /></span>)}
        {!cloud && <span>{translate('本地记录')}{draft.tags.length ? translate(' · 不发送提醒') : ''}</span>}
        {!busy && <DraftChoices thread={thread} current={draft} others={others} />}
        {thread.drafts.unsaved() && <span role="alert" className="text-danger">{translate('草稿保存失败，请检查本机空间')}</span>}
        <Button
          type="submit"
          aria-label={sendLabel}
          tooltip={sendLabel + ' (' + chord('Enter') + ')'}
          aria-keyshortcuts={submit}
          className="ms-auto"
          size="xs"
          isPending={busy}
          disabled={!!thread.sending || !draft.body.trim() || (!!draft.replyTo && !target)}
        >
          <Send />
          {error || target ? sendLabel : translate('发送')}
        </Button>
      </div>
    </form>
  )
}
