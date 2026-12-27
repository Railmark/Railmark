import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { OptionSelect } from '@/components/ui/option-select'
import { t } from '@/lib/i18n'
import { readableError } from '@/lib/utils'
import { guestBots } from '@/lib/collab/guest-consult'
import { useSession } from './context'

export function GroupInvites() {
  const { session, actors, room, roomData, myActorId } = useSession()
  const [selected, select] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  if (!roomData || !room || room.readOnly) return null
  const canInvite = room.canInvite && session.workflowSnapshot?.allowInvites !== false
  const teamId = actors.find(actor => actor.id === myActorId)?.teamId
  const humans = roomData.cloud ? actors.filter(actor => actor.teamId === teamId && actor.kind === 'human' &&
    actor.enabled && actor.userId && !room.memberIds.includes(actor.id)) : []
  const bots = room.canManage && room.isMember ? guestBots(session, actors, myActorId, room).filter(a => !room.memberIds.includes(a.id)) : []
  const choices = [...(canInvite ? humans : []), ...bots]
  const invited = actors.filter(actor => room.invitedIds.includes(actor.id) && (room.canManage || actor.id === myActorId))
  const candidate = choices.find(actor => String(actor.id) === selected)
  async function change(id: number, action: 'invite' | 'remove') {
    if (busy || !roomData || (action === 'invite' && !canInvite && !bots.some(bot => bot.id === id))) return
    setBusy(true)
    setError('')
    try {
      await roomData[action](session.id, id)
      select('')
    } catch (e) { setError(readableError(e)) }
    finally { setBusy(false) }
  }
  return <div className="mx-4 space-y-2 pb-2">
    {!!choices.length && (canInvite || bots.length > 0) && <>
      <div className="flex items-center gap-2">
        <OptionSelect className="flex-1" aria-label={t('选择临时成员')} value={candidate ? selected : ''}
          onChange={select} disabled={busy}
          options={choices.map(actor => ({ value: String(actor.id), label: actor.displayName + ' #' + actor.id + (actor.kind === 'bot' ? ' · ' + t('临时 Bot') : '') }))} />
        <Button size="xs" disabled={busy || !candidate} onClick={() => candidate && change(candidate.id, 'invite')}>
          {t('临时邀请')}
        </Button>
      </div>
      {humans.length > 0 && <p className="text-xs text-muted">{t('临时成员可查看消息并参与讨论，流程职责由编排流指定。')}</p>}
      {bots.length > 0 && <p className="text-xs text-muted">{t('临时 Bot 仅提供只读咨询，群内成员可向其提问。')}</p>}
    </>}
    {session.workflowSnapshot?.allowInvites === false && <p className="text-xs text-muted">{t('创建此群时已关闭临时邀请')}</p>}
    {invited.map(actor => <div key={actor.id} className="flex items-center justify-between gap-2">
      <span className="truncate">{actor.displayName}{actor.kind === 'bot' && ' · ' + t('临时 Bot')}</span>
      <Button size="xs" variant="ghost" disabled={busy} onClick={() => change(actor.id, 'remove')}>
        {actor.id === myActorId ? t('退出临时群聊') : t('移除临时成员')}
      </Button>
    </div>)}
    {error && <p role="alert" className="text-xs text-danger">{error}</p>}
  </div>
}
