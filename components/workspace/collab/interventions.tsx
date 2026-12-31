import { useState } from 'react'
import { Ellipsis } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { OptionSelect } from '@/components/ui/option-select'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover'
import { Textarea } from '@/components/ui/textarea'
import { assignmentTargets, canAdopt, canIntervene, type Action } from '@/lib/collab/interventions'
import { commitIntervention } from '@/lib/collab/intervention-store'
import type { CollabMessage } from '@/lib/collab/types'
import { useWorkspace } from '@/lib/workspace-store'
import { readableError } from '@/lib/utils'
import { t } from '@/lib/i18n'
import { actorName, currentStage, useSession } from './context'
import type { RoomMessage } from './rooms'

function useSubmit() {
  const { room, session, busy, offline, conflict, readOnly } = useSession()
  const [error, setError] = useState('')
  const disabled = busy || offline || !!conflict || !!readOnly || !room || room.readOnly
  async function submit(action: Action) {
    if (disabled || !room) return
    setError('')
    try {
      await commitIntervention(session, room, action)
      return true
    } catch (error) { setError(readableError(error)) }
  }
  return { disabled, submit, error: error && <p role="alert" className="text-xs text-danger">{error}</p> }
}

export function InterventionActions({ source }: { source?: RoomMessage }) {
  const view = useSession()
  const { session, actors, myActorId, room } = view
  const requirement = useWorkspace(s => s.data?.requirements.find(r => r.id === session.requirementId))
  const [open, setOpen] = useState(false)
  const [target, select] = useState('')
  const [text, setText] = useState('')
  const { submit, disabled, error } = useSubmit()
  if (!room || !requirement || view.readOnly || !canIntervene(session, myActorId, room)) return null
  const choices = source ? actors.filter(a => a.enabled && a.kind === 'human' && a.userId &&
    a.id !== myActorId && room.memberIds.includes(a.id) && session.status !== 'failed')
    : assignmentTargets(session, actors, myActorId, room, requirement)
  const adopt = source && canAdopt(session, source)
  if (!choices.length && !adopt) return null
  const label = source ? t('讨论操作') : t('正式改派')
  const title = currentStage(session)?.title
  const description = source ? t('请求确认将暂停「{0}」，答复后恢复原进度。', title)
    : t('将「{0}」的待办和职责交给新成员。', title)
  const prompt = source ? t('填写需要确认的问题') : t('填写改派理由')
  async function apply(action: Action) {
    if (await submit(action)) {
      setOpen(false)
      select('')
      setText('')
    }
  }

  return <Popover open={open} onOpenChange={setOpen}>
    <PopoverTrigger>
      {source ? <Button aria-label={label} title={label} size="icon-xs" variant="ghost"><Ellipsis /></Button>
        : <Button size="xs" variant="outline" disabled={disabled}>{label}</Button>}
    </PopoverTrigger>
    <PopoverContent align="start" viewportClassName="max-h-[60vh]">
      <div className="grid w-64 max-w-[70vw] gap-2">
        <PopoverTitle>{label}</PopoverTitle>
        {adopt && source && <Button size="sm" variant="outline" disabled={disabled}
          onClick={() => apply({ kind: 'adopt', roomId: source.id })}>{t('采纳为「{0}」的输入', title)}</Button>}
        {choices.length > 0 && <>
          <p className="text-xs text-muted">{description}</p>
          <OptionSelect aria-label={t('选择成员')} value={target} onChange={select} disabled={disabled}
            options={choices.map(a => ({ label: a.displayName + ' #' + a.id, value: String(a.id) }))} />
          <Textarea rows={2} value={text} placeholder={prompt} aria-label={prompt} onChange={e => setText(e.target.value)} />
          <Button size="sm" disabled={disabled || !target || !text.trim()} onClick={() => apply(source
            ? { kind: 'request', roomId: source.id, targetId: Number(target), text }
            : { kind: 'assign', targetId: Number(target), text })}>{source ? t('请求确认') : t('确认改派')}</Button>
        </>}
        {error}
      </div>
    </PopoverContent>
  </Popover>
}

export function ConfirmRequest({ message }: { message: CollabMessage }) {
  const view = useSession()
  const { submit, disabled, error } = useSubmit()
  const [text, setText] = useState('')
  if (view.myActorId !== view.session.gate?.ownerActorId) return null
  const reply = (accepted: boolean) => submit({ kind: 'confirm', requestId: message.id, accepted, text })
  return <>
    <Textarea rows={2} aria-label={t('确认意见')} placeholder={t('确认意见')} value={text}
      onChange={e => setText(e.target.value)} />
    <div className="flex gap-2">
      <Button size="sm" disabled={disabled || !text.trim()} onClick={() => reply(true)}>{t('确认')}</Button>
      <Button size="sm" variant="outline" disabled={disabled || !text.trim()} onClick={() => reply(false)}>{t('不确认')}</Button>
    </div>
    {error}
  </>
}

export function InterventionLabel({ message }: { message: CollabMessage }) {
  const view = useSession()
  const action = message.intervention!
  const label = action.kind === 'assign'
    ? t('正式改派 · {0} → {1}', actorName(view, action.from), actorName(view, action.targetId))
    : action.kind === 'request' ? t('请求 {0} 确认', actorName(view, action.targetId))
      : action.kind === 'adopt' ? t('已采纳为节点输入') : action.kind === 'confirm' ? (action.accepted ? t('已确认') : t('未确认'))
        : action.kind === 'grant' ? t('已授权 {0} 读取选段', actorName(view, action.targetId)) : t('已撤回附件授权')
  const source = action.kind === 'assign' ? undefined : action.kind === 'confirm' ? action.requestId : action.roomId
  return <div className="mb-1 flex flex-wrap items-center gap-1 text-xs text-muted">
    <strong>{label}</strong>
    <span>{view.session.stages[message.stageIndex!]?.title} · {t('需求版本 {0}', action.requirementRevision)} · {t('会话版本 {0}', action.revision + 1)}</span>
    {source && <Button size="xs" variant="ghost" onClick={() => view.select(view.session.id, undefined, source)}>
      {t('查看原消息')}{'authorId' in action && ' · ' + actorName(view, action.authorId) + ' #' + action.seq}
    </Button>}
  </div>
}
