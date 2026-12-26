import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { AtSign, SendHorizontal } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Chip } from '@heroui/react/chip'
import { t } from '@/lib/i18n'
import { BotCharacterAvatar } from '../team/bot-character-avatar'
import { actorName, currentStage, useSession } from './context'
import { matchesMention, mentions, queryAt, references, type Mention } from './mentions'
import { useDraft } from './drafts'
import styles from './conversation.module.scss'

function PiComposer({ runId, dock }: { runId: string, dock: boolean }) {
  const view = useSession()
  const [text, setText] = useDraft('railmark.collab.pi.' + view.myActorId + '.' + runId + (dock ? '.dock' : ''))
  const [pending, setPending] = useState(false)
  const [feedback, setFeedback] = useState('')
  const disabled = pending || view.readOnly

  async function submit(action: 'steer' | 'follow_up') {
    if (disabled || !text.trim() || !view.control) return
    setPending(true)
    try {
      await view.control(view.session.id, runId, action, text.trim())
      setText('')
      setFeedback(t('已提交给 Pi'))
    } catch {
      setFeedback('')
    } finally {
      setPending(false)
    }
  }

  return <div className={styles.composer} data-dock={dock}>
    <div className={styles.well}>
      <Textarea rows={dock ? 1 : 2} value={text} readOnly={disabled} className={styles.input}
        aria-label={t('向 Pi 发送指令')} placeholder={t('输入纠偏指令或追加消息')}
        onChange={event => { setText(event.target.value); setFeedback('') }} />
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="me-auto text-xs text-muted" role="status">{feedback || t('Pi 执行中')}</span>
        <Button size="xs" variant="secondary" disabled={disabled || !text.trim()} onClick={() => submit('follow_up')}>
          {t('追加消息')}
        </Button>
        <Button size="xs" disabled={disabled || !text.trim()} onClick={() => submit('steer')}>{t('纠偏')}</Button>
      </div>
    </div>
  </div>
}

export function Composer({ dock = false }: { dock?: boolean }) {
  const view = useSession()
  const { session, busy, readOnly } = view
  const [text, setText] = useDraft('railmark.collab.draft.' + view.myActorId + '.' + session.id + (dock ? '.dock' : ''))
  const [cursor, setCursor] = useState<number>()
  const [selection, setSelection] = useState(0)
  const input = useRef<HTMLTextAreaElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const id = useId()
  const query = cursor == null ? undefined : queryAt(text, cursor)
  const items = useMemo(() => mentions(view), [session, view.actors, view.branches])
  const choices = query ? items.filter(item => matchesMention(item, query.term)) : []
  const selected = choices[selection]
  const speaker = references(text, items).find(item => typeof item !== 'string' && item.actor)
  const actor = typeof speaker === 'object' ? speaker.actor : undefined
  const disabled = busy || readOnly || session.status === 'completed'
    || (session.status === 'blocked' && session.gate?.ownerActorId !== view.myActorId)
  const pending = useRef(false)

  useEffect(() => {
    menu.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [selection, query?.term])

  // A Pi turn can return to a decision gate before the original send promise settles.
  // Keep the message draft mounted so its completion clears the visible input.
  if (view.piRunId && view.control) return <PiComposer key={view.piRunId} runId={view.piRunId} dock={dock} />

  function update(next: string, pos?: number) {
    setText(next)
    setCursor(pos)
    setSelection(0)
  }

  function insert(value: string) {
    const el = input.current
    if (!el) return
    const start = query?.start ?? el.selectionStart
    const end = cursor ?? el.selectionEnd
    const prefix = start && !/[\s，。；：]/.test(text[start - 1]) ? ' ' : ''
    const result = prefix + '@' + value
    const pos = start + result.length
    update(text.slice(0, start) + result + text.slice(end), value ? undefined : pos)
    requestAnimationFrame(() => {
      el.focus()
      el.setSelectionRange(pos, pos)
    })
  }

  async function send() {
    if (!text.trim() || disabled || pending.current) return
    pending.current = true
    try {
      await view.send(text.trim())
      update('')
    } catch {
      input.current?.focus()
    } finally {
      pending.current = false
    }
  }

  return <div className={styles.composer} data-dock={dock}>
    <div className={styles.well}>
      <Textarea ref={input} rows={dock ? 1 : 2} value={text} readOnly={disabled} aria-label={t('发送消息')}
        aria-controls={query ? id : undefined} aria-activedescendant={selected ? id + '-' + selection : undefined}
        placeholder={view.piWaiting ? t('当前阶段暂不接收 Pi 指令，请等待 Pi 开始回复') : t('补充意见或输入 @ 提及角色、引用条目')} className={styles.input}
        onBlur={() => setCursor(undefined)}
        onChange={event => update(event.target.value, event.target.selectionStart)}
        onClick={event => setCursor(event.currentTarget.selectionStart)}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing) return
          if (query && event.key === 'Escape') {
            setCursor(undefined)
            event.stopPropagation()
          } else if (query && choices.length && ['ArrowUp', 'ArrowDown'].includes(event.key)) {
            event.preventDefault()
            setSelection((selection + (event.key === 'ArrowDown' ? 1 : -1) + choices.length) % choices.length)
          } else if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault()
            if (selected) insert(selected.token + ' ')
            else if (!query || !choices.length) void send()
          }
        }} />
      <div className="flex items-center gap-1.5">
        <Button size="icon-xs" variant="secondary" onClick={() => insert('')} title={t('提及角色或条目')}
          disabled={disabled} aria-expanded={!!query}><AtSign /></Button>
        <Chip size="sm" variant="soft" className="min-w-0">
          <Chip.Label className="truncate text-xs">
            {actor ? t('{0} 主答', actor.displayName) : t('当前主责：{0}', actorName(view, currentStage(session)?.actorId))}
          </Chip.Label>
        </Chip>
        <Button size="xs" className="ml-auto shrink-0" onClick={send} disabled={disabled || !text.trim()}>
          <SendHorizontal />{t('发送消息')}
        </Button>
      </div>
    </div>
    {query && <div className={styles.choices} ref={menu} id={id} role="listbox" aria-label={t('提及角色或条目')}>
      <ScrollArea className="max-h-[min(340px,40vh)]" viewportProps={{ className: 'max-h-[min(340px,40vh)]' }}>
        {['actors', 'refs'].map(group => {
          const rows = choices.filter(item => Boolean(item.actor) === (group === 'actors'))
          return rows.length ? <div key={group} role="group">
            <div className={styles.label}>{group === 'actors' ? t('成员与 Bot 角色') : t('关联项目分支与需求条目')}</div>
            {rows.map(item => <button type="button" key={choices.indexOf(item)} role="option" tabIndex={-1}
              id={id + '-' + choices.indexOf(item)} aria-selected={selected === item} className={styles.choice}
              onMouseDown={event => event.preventDefault()} onClick={() => insert(item.token + ' ')}>
              {item.actor?.kind === 'bot' && <BotCharacterAvatar avatar={item.actor.botConfig?.avatar} seed={{ id: item.actor.id, name: item.actor.displayName, role: item.actor.botRole }} size={24} />}
              <span className="truncate">{item.label}</span>
              <span className="ml-auto truncate text-xs text-muted">{item.detail}</span>
            </button>)}
          </div> : null
        })}
        {!choices.length && <div className={styles.label}>{t('未找到匹配项')}</div>}
      </ScrollArea>
    </div>}
  </div>
}
