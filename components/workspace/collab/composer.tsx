import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { ArrowUp, AtSign, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { ScrollArea } from '@/components/ui/scroll-area'
import { WorkStatus } from './work-status'
import { DockActions } from './dock-actions'
import { t } from '@/lib/i18n'
import { useSession } from './context'
import { queryAt } from './mentions'
import { readComposerDrafts, writeComposerDraft } from './drafts'
import { Quote } from './room-messages'
import { PendingMessages } from './room-files'
import { useComposerFiles } from './use-composer-files'
import { ComposerFileTray, UploadFile, composerFileEvents } from './composer-files'
import { useFileScope } from './composer-file-scope'
import { AttachmentSend } from './composer-send'
import { useTurn } from './use-turn'
import { useRouting, clearConsultTargets, hasQuestionSheet } from './composer-routing'
import { composerChoices } from './composer-choices'
import { BatchConsult, ComposerSubmit, ComposerTarget } from './composer-target'
import { useInlineConsult } from './consult-inline'
import { ComposerPicker } from './composer-picker'
import { TurnStatus } from './turn-actions'
import { readableError } from '@/lib/utils'
import { canGrant, pendingRequest } from '@/lib/collab/interventions'
import { samePart } from '@/lib/collab/guest-consult'
import { replyPartText } from '@/lib/collab/reply-part'
import styles from './composer.module.scss'

export function Composer({ dock = false }: { dock?: boolean }) {
  const view = useSession()
  return <SessionComposer key={JSON.stringify([view.myActorId, view.session.id, dock])} dock={dock} />
}

function SessionComposer({ dock }: { dock: boolean }) {
  const view = useSession()
  const { session, busy, readOnly } = view
  const files = useComposerFiles(dock)
  const attached = files.items.length > 0
  const [sending, setSending] = useState(false)
  const draftKey = 'railmark.collab.draft.' + view.myActorId + '.' + session.id + (dock ? '.dock' : '')
  const [drafts, setDrafts] = useState(() => readComposerDrafts(draftKey))
  const [cursor, setCursor] = useState<number>()
  const [selection, setSelection] = useState(0)
  const input = useRef<HTMLTextAreaElement>(null)
  const id = useId()
  const [picker, setPicker] = useState<'actors' | 'refs'>()
  const [warning, setWarning] = useState('')
  const canDiscuss = !dock && !!view.room?.isMember && !view.room.readOnly
  const [discuss, setDiscuss] = useState(drafts.preferred === 'discussion')
  const turn = useTurn(view, dock)
  const flowDisabled = busy || readOnly || session.status === 'completed' || session.gate?.approval || !!pendingRequest(session)
    || (session.status === 'blocked' && session.gate?.ownerActorId !== view.myActorId)
  const sheetDiscussion = canDiscuss && !flowDisabled && !turn.key && !view.replyTo && !drafts.flow.trim() &&
    hasQuestionSheet(session)
  const roomOnly = !dock && (discuss || !!view.replyTo || sheetDiscussion || (canDiscuss && !!flowDisabled && !turn.key))
  const instruct = !!turn.key && !roomOnly
  const channel = roomOnly ? 'discussion' : 'flow'
  const consult = useInlineConsult(view, dock, input, ({ origin, referenceId, part }) => {
    if (!origin || readComposerDrafts(draftKey)[origin.channel] !== origin.text) return
    writeComposerDraft(draftKey, origin.channel, '')
    setDrafts(current => current[origin.channel] === origin.text ? { ...current, [origin.channel]: '' } : current)
    if (view.replyTo && view.replyTo === referenceId && samePart(view.replyPart, part)) view.reply()
  })
  const scope = useFileScope(view, files, dock || consult.active || !!turn.key || !!flowDisabled || sending)
  const model = !consult.active && scope.selection
  const text = consult.active ? consult.text : model ? model.question : instruct ? turn.text : drafts[channel]
  const routing = useRouting(view, text, roomOnly, canDiscuss, instruct ? turn : undefined, sheetDiscussion)
  const { all, parts, actor, guest, queue, sheet, consultOnly, canConsult, discussion,
    withDiscussion, invalidMessage, body, hint, target, blocked, batch } = routing
  const disabled = instruct ? !turn.active?.ready || turn.pending || turn.stale : discussion ? !canDiscuss : flowDisabled
  const inputDisabled = instruct ? turn.pending || turn.stale : (!!flowDisabled || roomOnly) && !canDiscuss
  const query = picker || cursor == null ? undefined : queryAt(text, cursor)
  const open = !model && !consult.active && !inputDisabled && !!(picker || query)
  const options = composerChoices(view, routing, picker, query?.term, consult.available)
  const { choices } = options
  const selected = choices[selection]
  const pending = useRef({ flow: false, discussion: false })
  const versions = useRef({ flow: 0, discussion: 0 })
  const latest = useRef(view)
  useLayoutEffect(() => { latest.current = view }, [view])
  const request = view.mentionRequest
  useEffect(() => {
    if (dock || request?.sessionId !== session.id) return
    if (model) return view.clearMention?.()
    const member = view.actors.find(item => item.id === request.actorId && item.enabled)
    const human = member?.kind === 'human'
    if (!member || (human ? !canDiscuss : flowDisabled)) {
      view.clearMention?.()
      return
    }
    if ((roomOnly !== human && !sheetDiscussion) || instruct) {
      setDiscuss(human)
      if (!human) {
        view.reply()
        turn.resume()
      }
      close()
      return
    }
    insert(member.displayName)
    view.clearMention?.()
  }, [request, dock, roomOnly, canDiscuss, flowDisabled, instruct, session.id, view.actors, sheetDiscussion, model])

  function setText(next: string) {
    if (instruct) return turn.update(next)
    writeComposerDraft(draftKey, channel, next)
    setDrafts(current => ({ ...current, [channel]: next }))
  }

  function update(next: string, pos?: number) {
    if (consult.active) return consult.update(next)
    if (model) return scope.update({ question: next })
    if (!instruct) versions.current[channel]++
    if (next && roomOnly && !view.replyTo) setDiscuss(true)
    setWarning('')
    setText(next)
    close()
    setCursor(pos)
  }

  function insert(value: string) {
    if (!value) { close(); view.openConsult({}); return }
    const el = input.current
    if (!el) return
    const start = query?.start ?? el.selectionStart
    const end = query ? cursor! : el.selectionEnd
    const prefix = start && !/[\s，。；：]/.test(text[start - 1]) ? ' ' : ''
    const result = prefix + '@' + value + ' '
    const pos = start + result.length
    update(text.slice(0, start) + result + text.slice(end))
    requestAnimationFrame(() => {
      el.focus()
      el.setSelectionRange(pos, pos)
    })
  }

  function close() {
    setCursor(undefined)
    setPicker(undefined)
    setSelection(0)
  }

  function toggle(next: 'actors' | 'refs') {
    focusInput()
    close()
    setPicker(picker === next ? undefined : next)
  }

  async function send(ask = consultOnly && !discussion) {
    if (consult.active) return consult.send()
    if (model) return scope.send()
    if (sending || files.busy) return
    focusInput()
    if (open) {
      if (selected) insert(selected.token)
      else {
        close()
        if (query) setWarning(t('未匹配到成员，再次发送将作为普通文本'))
      }
      return
    }
    if (invalidMessage) return
    if (attached) {
      if (!files.ready) return
      if (!withDiscussion) {
        await files.send()
        return
      }
    } else if (disabled || blocked || (ask && !canConsult)) return
    if (instruct && !attached) return turn.submit()
    const route = discussion ? 'discussion' : 'flow'
    if (pending.current[route]) return
    if (!attached && (guest || queue)) {
      const question = parts.map(part => typeof part === 'string' ? part : part.actor ? '' : '@' + part.token).join('').trim()
      const { replyTo: referenceId, replyPart: part } = view
      const quote = part && referenceId ? replyPartText(session, referenceId, part) : undefined
      view.openConsult({ actorId: actor.id, question, referenceId, part, quote, origin: { channel, text } })
      return
    }
    pending.current[route] = true
    const version = versions.current[channel]
    const sameReply = () => latest.current.replyTo === view.replyTo && latest.current.replyPart === view.replyPart
    try {
      if (attached) {
        setSending(true)
        if (!await files.send()) return
        const current = latest.current
        if (current.session.id !== session.id || !current.room?.isMember || current.room.readOnly || !sameReply()) return
      }
      if (discussion) {
        const roomData = latest.current.roomData
        if (!roomData) return
        await roomData.send(session.id, body, view.replyTo)
        if (version === versions.current[channel] && sameReply()) view.reply()
      } else if (ask) await view.consult!(session.id, routing.message)
      else await view.send(body)
      if (version === versions.current[channel] && (!discussion || sameReply()) &&
        (input.current || readComposerDrafts(draftKey)[channel] === text)) setText('')
    } catch (error) {
      if (discussion) setWarning(readableError(error))
    } finally {
      if (attached) setSending(false)
      pending.current[route] = false
    }
  }

  const fee = !batch && !guest && !queue && !discussion && consultOnly && canConsult ? t('可能产生模型费用') : ''
  const notice = consult.notice || (!model && (attached && !invalidMessage ? warning : hint || warning || fee))
  const label = consult.active || model ? t('咨询内容') : instruct ? t('向 {0} 发送指令', target) : t('发送消息')
  const canSwitch = canDiscuss && !sheetDiscussion && (!flowDisabled || !!turn.active)
  function focusInput() { input.current?.focus({ preventScroll: true }) }
  function switchMode(toDiscussion: boolean) {
    setDiscuss(toDiscussion)
    if (!toDiscussion) turn.resume()
    view.reply()
    close()
    setWarning('')
    focusInput()
  }
  if (dock && !turn.active && (flowDisabled || sheet || view.room?.readOnly || (view.room && !view.room.isMember)))
    return <DockActions files={files} text={text} sending={sending} />
  return <div className={styles.composer} data-dock={dock}
    {...composerFileEvents(consult.active || model ? { ...files, allowed: false } : files)}
    onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) close() }}>
    <WorkStatus />
    {consult.history}
    {(!consult.active && (instruct || (!dock && view.replyTo)) || notice) && <ScrollArea className={styles.context} viewportProps={{ tabIndex: 0 }}>
      {!consult.active && !model && instruct && <TurnStatus turn={turn} />}
      {!consult.active && !dock && view.replyTo && <Quote id={view.replyTo} part={view.replyPart} dismiss={() => view.reply()} />}
      {notice && <div className="px-2 text-xs text-muted wrap-anywhere" role="status">{notice}</div>}
    </ScrollArea>}
    {!dock && <PendingMessages />}
    <div className={styles.well} data-consulting={consult.active}>
      {consult.active ? consult.header : <>
        {!model && batch && <BatchConsult routing={routing} clear={() => { update(clearConsultTargets(routing)); focusInput() }} />}
        <ComposerFileTray files={files} scope={dock ? undefined : scope} canAuthorize={attached && !!view.room && !busy && !readOnly && !view.offline &&
          canGrant(session, view.actors, view.myActorId, view.room)} />
      </>}
      <Textarea ref={input} data-chat-input data-discussion-entry={roomOnly && !consult.active && !model ? '' : undefined} rows={1} value={text}
        readOnly={consult.active ? consult.disabled : model ? scope.locked : inputDisabled} aria-label={label}
        aria-controls={open ? id : undefined} aria-activedescendant={open && selected ? id + '-' + selection : undefined}
        placeholder={model ? t('可补充咨询问题') : consult.active ? t('输入咨询内容') : sheetDiscussion ? t('发到群聊，输入 @ 选择成员或 Bot') :
          roomOnly ? t('输入群消息，@ 提及群成员') : instruct ? t('输入纠偏指令或追加消息') :
          sheet ? t('请在题单作答，或 @ Bot 咨询') : session.gate?.verification || flowDisabled ?
            t('输入消息，@ 提及角色或引用条目') : t('回复本轮，交给当前主责处理')} className={styles.input}
        onChange={event => update(event.target.value, event.target.selectionStart)}
        onClick={event => { close(); setCursor(event.currentTarget.selectionStart) }}
        onKeyUp={event => {
          if (event.nativeEvent.isComposing || picker || (open && ['ArrowUp', 'ArrowDown'].includes(event.key))) return
          const { selectionStart, selectionEnd } = event.currentTarget
          if (selectionStart === selectionEnd && !['ArrowLeft', 'ArrowRight', 'Home', 'End', 'ArrowUp', 'ArrowDown'].includes(event.key)) return
          if (selectionStart === cursor && selectionStart === selectionEnd) return
          setCursor(selectionStart === selectionEnd ? selectionStart : undefined)
          setSelection(0)
        }}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing || event.keyCode === 229) return
          if (consult.active && event.key === 'Escape') {
            event.stopPropagation()
            consult.exit()
          } else if (open && event.key === 'Escape') {
            close()
            event.stopPropagation()
          } else if (open && choices.length && ['ArrowUp', 'ArrowDown'].includes(event.key)) {
            event.preventDefault()
            setSelection(index => (index + (event.key === 'ArrowDown' ? 1 : -1) + choices.length) % choices.length)
          } else if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault()
            if (!event.repeat) void send()
          }
        }} />
      <div className={styles.toolbar}>
        {consult.active ? consult.controls : model ? <Button size="sm" className="ms-auto" disabled={!scope.ready}
          isPending={scope.sending} onClick={() => scope.send()}><ArrowUp />{t('发送咨询')}</Button> : <>
          <Button size="icon-sm" variant="ghost" onClick={() => toggle('refs')} title={t('引用条目')}
            disabled={inputDisabled} aria-expanded={picker === 'refs'}><Plus /></Button>
          {files.allowed && <UploadFile files={files} />}
          <Button size="icon-sm" variant="ghost" onClick={() => toggle('actors')} title={t('提及角色或条目')}
            disabled={inputDisabled} aria-expanded={picker === 'actors' || !!query}><AtSign /></Button>
          <ComposerTarget routing={routing} turn={turn} instruct={instruct} roomOnly={roomOnly} attached={attached && !open}
            canSwitch={canSwitch} switchMode={switchMode} focus={focusInput} />
          {attached && !open ? <AttachmentSend files={files} text={text} discussion={withDiscussion}
            disabled={sending || invalidMessage} onSend={() => send()} /> :
            <ComposerSubmit routing={routing} open={open} canSelect={!!(selected || query)}
              disabled={sending || (!open && !!disabled)} send={send} />}
        </>}
      </div>
    </div>
    {open && <ComposerPicker id={id} {...options} selected={selected} all={all} insert={insert} />}
  </div>
}
