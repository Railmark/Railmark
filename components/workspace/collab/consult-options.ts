import { consultSuggestion } from '@/lib/collab/consult-suggestion'
import { t } from '@/lib/i18n'
import { validConsultReference, type consultTargets, type ConsultDraft, type ConsultItem } from '@/lib/collab/guest-consult'
import { partText } from '@/lib/collab/message-part'
import { discussionText } from '@/lib/collab/reply-part'
import { consultationText } from '@/lib/collab/consultation-reference'
import type { useSession } from './context'

type View = ReturnType<typeof useSession>

export function consultOptions(view: View, draft: ConsultDraft, targets: ReturnType<typeof consultTargets>) {
  const { session, room, actors, myActorId } = view
  const { nodes, guests, bots } = targets
  const reference = draft.referenceId ? session.messages.find(m => m.id === draft.referenceId) ??
    room?.messages.find(m => m.id === draft.referenceId) : undefined
  const quote = !draft.part ? reference && 'kind' in reference ? discussionText(session, reference) : reference?.text
    : reference && 'type' in reference && validConsultReference(draft) ? partText(session, reference, draft.part) : undefined
  const invalidReference = !validConsultReference(draft) || (!!draft.referenceId && !reference) ||
    (!!draft.part && !quote?.trim()) || (draft.quote !== undefined && draft.quote !== quote)
  const suggestion = draft.suggested && reference && 'type' in reference &&
    consultSuggestion(session, reference, actors, myActorId)
  const eligible = invalidReference ? [] :
    draft.suggested ? nodes.filter(bot => suggestion && bot.id === suggestion.actorId && bot.id === draft.actorId) :
    reference && (!('type' in reference) || reference.type !== 'summary') ? guests : bots
  // Never redirect a question when the selected bot or workflow step disappears.
  const bot = draft.actorId == null && eligible.length === 1 ? eligible[0] : eligible.find(b => b.id === draft.actorId)
  const guest = !!bot && guests.includes(bot)
  const stages = session.stages.filter(stage => stage.actorId === bot?.id && stage.id)
  const stage = !draft.stageId && stages.length === 1 ? stages[0] : stages.find(s => s.id === draft.stageId)
  const question = draft.question?.trim() ?? ''
  const tooLong = (draft.question?.length ?? 0) > 8000 || (!!bot && !guest && !!draft.part && !!quote &&
    consultationText(bot.displayName, question, draft.part, quote).length > 8000)
  const ready = !!bot && (!!stage || (!stages.length && !draft.stageId)) &&
    !!question && !tooLong

  function item(): ConsultItem | undefined {
    if (!ready || !bot) return
    return {
      id: crypto.randomUUID(), actorId: bot.id, name: bot.displayName, guest, question,
      stageId: stage?.id, invited: guest && room?.invitedIds.includes(bot.id),
      referenceId: draft.referenceId, part: draft.part, quote, state: 'queued',
    }
  }
  return { eligible, bot, guest, stages, stage, ready, reference, quote, invalidReference, tooLong, item }
}

export function validateConsultItem(view: View, item: ConsultItem, targets: ReturnType<typeof consultTargets>) {
  const next = consultOptions(view, item, targets)
  if (next.invalidReference || next.quote !== item.quote) throw Error(t('咨询已更新，请核对最新消息'))
  if (!next.bot || next.guest !== item.guest || next.bot.displayName !== item.name ||
      (item.invited && !view.room?.invitedIds.includes(item.actorId)) ||
      (item.stageId && next.stage?.id !== item.stageId) || (!item.stageId && next.stages.length > 1))
    throw Error(t('咨询对象已变更，请重新选择'))
  if (!next.ready) throw Error(t('请输入 1 至 8000 字的消息'))
  return next.bot
}
