import { useMemo } from 'react'
import { useIsDesktopRuntime } from '@/lib/cloud/runtime'
import { consultTargets } from '@/lib/collab/guest-consult'
import { matchesToken } from '@/lib/collab/mention-token'
import { mentionedActors } from '@/lib/collab/recipients'
import { flowParticipant } from '@/lib/collab/participants'
import { pendingRequest } from '@/lib/collab/interventions'
import type { CollabSession } from '@/lib/collab/types'
import { maxRoomMessageLength } from '@/lib/collab/room-model'
import { discussionReply } from '@/lib/collab/reply-part'
import { sanitizeHumanText } from '@/lib/cloud/workflow-record-sanitize'
import { t, textForLocale } from '@/lib/i18n'
import { actorName, currentStage, type useSession } from './context'
import { mentions, references, type Mention } from './mentions'
import type { Turn } from './use-turn'

// Saved drafts can outlive a locale change or a rename of the batch mention.
const groupTokens = ['全部流程 Bot', textForLocale('en-US', '全部流程 Bot'), '所有人', textForLocale('en-US', '所有人')]

export function hasQuestionSheet(session: CollabSession) {
  return session.messages.some(m => m.id === session.gate?.id && m.questions)
}

export function useRouting(view: ReturnType<typeof useSession>, text: string, roomOnly: boolean,
  canDiscuss: boolean, turn?: Turn, sheetDiscussion = false) {
  const { session, busy, room, actors } = view
  const sheet = hasQuestionSheet(session)
  const groupOnly = roomOnly && !(sheet && sheetDiscussion)
  const canAsk = !!view.consult && !view.readOnly && !room?.readOnly && (!room || room.isMember) &&
    session.status !== 'completed' && !session.gate?.approval && !pendingRequest(session) &&
    flowParticipant(session, view.myActorId, room?.invitedIds) && (!session.gate || session.gate.ownerActorId === view.myActorId)
  // The room roster can include invited bots. Only workflow actors belong to the batch.
  const items = useMemo(() => mentions(view).filter(item => item.actor?.kind !== 'bot' ||
    session.stages.some(stage => stage.actorId === item.actor?.id)), [session, actors, view.branches, room?.memberIds])
  const bots = items.filter(item => item.actor?.kind === 'bot')
  const all: Mention = { token: t('全部流程 Bot'), label: t('全部流程 Bot'), detail: t('咨询 {0} 位 Bot', bots.length) }
  const desktop = useIsDesktopRuntime()
  const eligible = consultTargets(view, desktop)
  const guests = canDiscuss ? eligible.guests : []
  const guestItems: Mention[] = guests.map(actor => ({
    token: actor.displayName, label: actor.displayName, detail: t('临时 Bot'), actor,
  }))
  const canQueue = groupOnly && busy && !view.replyTo && eligible.nodes.length > 0
  const conflicts = new Set(groupTokens.filter(token => items.some(item => item.token === token) ||
    actors.some(actor => actor.enabled && actor.displayName === token)))
  const available = turn ? items.filter(item => !item.actor || item.actor.id === turn.active?.bot.id)
    : groupOnly ? [...items.filter(item => item.actor?.kind !== 'bot' || canQueue), ...guestItems]
      : [...items.filter(item => item.actor?.kind !== 'bot' || canAsk ||
        (!sheet && !session.gate?.verification && session.stages.some((stage, i) =>
          i <= session.stageIndex && stage.actorId === item.actor?.id))), ...guestItems]
  const visible = available.filter(item => !conflicts.has(item.token) &&
    (item.actor?.kind !== 'human' || !room || (canDiscuss && room.memberIds.includes(item.actor.id))))
  const primaryId = currentStage(session)?.actorId
  const primary = visible.find(item => item.actor && item.actor.id === primaryId)
  const candidates = [
    ...(primary ? [primary] : []),
    ...(!turn && !groupOnly && canAsk && bots.length && !conflicts.has(all.token) ? [all] : []),
    ...visible.filter(item => item !== primary && item.actor?.kind === 'bot'),
    ...visible.filter(item => item !== primary && item.actor?.kind === 'human'),
    ...visible.filter(item => !item.actor),
  ]
  const groupMentions = groupTokens.map(token => ({ ...all, token }))
  const parsed = references(text, [...groupMentions, ...items, ...guestItems])
  const parts = parsed.map(item => typeof item !== 'string' && groupTokens.includes(item.token) ? all : item)
  const everyone = parts.includes(all)
  const unavailable = everyone && (!bots.length || !canAsk)
  let ambiguous = parsed.some(item => typeof item !== 'string' && conflicts.has(item.token)) ||
    (everyone && bots.some(bot => actors.some(actor => actor.enabled && actor.id !== bot.actor?.id &&
      actor.displayName === bot.token)))
  const recipients = ambiguous ? [] : parts.flatMap(item => item === all ? bots.map(bot => bot.actor!)
    : typeof item !== 'string' && item.actor ? [item.actor] : [])
  const actor = recipients[0]
  const guest = !turn && actor && guests.includes(actor)
  const queue = actor && canQueue && actor.kind === 'bot' && !guest
  const owner = actor ?? actors.find(a => a.id === currentStage(session)?.actorId)
  const targets = ambiguous ? [] : turn ? (turn.active && !turn.stale ? [turn.active.bot] : [])
    : actor ? Array.from(new Set(recipients)) : owner ? [owner] : []
  const botCount = new Set(recipients.filter(a => a.kind === 'bot').map(a => a.id)).size
  // Replies can only hand off to a stage already reached. Verification accepts notes only.
  const canReply = session.stages.some((stage, i) => i <= session.stageIndex && stage.actorId === actor?.id)
  const requiresConsult = botCount > 0 && (targets.length > 1 || !!session.gate?.verification || !canReply)
  // Guest and queue requests have their own draft and explicit confirmation.
  const consultOnly = !turn && (everyone || (!guest && !queue && (sheet || requiresConsult)))
  const hasBotTargets = !turn && canAsk && botCount > 0 && recipients.every(a => a.kind === 'bot')
  const batch = !turn && !groupOnly && !guest && (everyone || botCount > 1)
  const message = parts.map(item => typeof item === 'string' ? item : item === all
    ? bots.map(bot => '@' + bot.token).join(' ') : '@' + item.token).join('').trim()
  // The runner resolves the expanded message against the entire roster.
  if (hasBotTargets && !guest && !queue) {
    try {
      const resolved = mentionedActors(message, actors)
      ambiguous = resolved.length !== botCount || resolved.some(actor => !targets.includes(actor))
    } catch { ambiguous = true }
  }
  // A project or document reference is content, but the addressees alone are not.
  const hasQuestion = parts.some(item => typeof item === 'string' ? !!item.trim() : item !== all && !item.actor)
  const canConsult = !ambiguous && !unavailable && hasBotTargets && hasQuestion
  const tokens = text.split('@').slice(1)
  const human = tokens.some(part => actors.some(a => a.kind === 'human' && a.enabled && matchesToken(part, a.displayName)))
  const discussion = !turn && (human || groupOnly || (roomOnly && !botCount && !everyone))
  const mixed = botCount > 0 && (human || (groupOnly && !guest && !queue) ||
    (botCount > 1 && (queue || recipients.some(recipient => guests.includes(recipient)))))
  const unknownBot = tokens.some(part => actors.some(a => a.kind === 'bot' &&
    matchesToken(part, a.displayName) && !recipients.includes(a)))
  const content = text.trim()
  const withDiscussion = discussion && canDiscuss && !!content && !botCount && !everyone && !unknownBot
  const body = withDiscussion ? discussionReply(session, view.replyTo, view.replyPart, content) : content
  const checkedBody = withDiscussion && view.roomData?.cloud ? sanitizeHumanText(body).trim() : body
  const invalidMessage = withDiscussion && (!checkedBody || checkedBody.length > maxRoomMessageLength ||
    (!!view.replyPart && body.length > maxRoomMessageLength))
  const wrongRecipient = !!turn && (everyone || human || unknownBot || recipients.some(a => a.id !== turn.active?.bot.id))
  const tooLong = !!turn && !turn.active?.pi && body.length > 2000
  const hint = ambiguous ? t('提及名称重复，请先区分显示名称')
    : invalidMessage && !body ? t('原消息不可用')
    : invalidMessage ? t('请输入 1 至 8000 字的消息')
    : wrongRecipient ? (canDiscuss ? t('请移除其他成员的提及或切换到群讨论') : t('请移除其他成员的提及'))
    : tooLong ? t('本轮指令最多 2000 字')
    : unavailable ? t('当前无法发起咨询')
    : unknownBot ? t('当前没有可咨询的 Bot')
    : mixed && roomOnly ? t('群讨论中无法咨询 Bot，请移除 Bot 提及')
    : mixed ? t('请勿同时提及 Bot 和其他成员')
    : !discussion && consultOnly && !canConsult && body
      ? (hasBotTargets ? t('请输入咨询内容') : t('输入 @ 点名当前编排流中的 Bot')) : ''
  const target = turn ? turn.name : guest ? t('临时 Bot') : queue ? t('咨询队列')
    : discussion && !canDiscuss || !discussion && (view.readOnly || room?.readOnly || (room && !room.isMember)) ? t('只读')
    : discussion ? t('发到群聊') : consultOnly && hasBotTargets ? t('仅咨询 · 不推进流程')
      : sheet ? t('仅咨询') : session.gate?.verification ? t('发送消息')
        : t('回复{0} · 继续流程', actor?.displayName ?? actorName(view, primaryId))
  const action = turn ? t('发送给 {0}', target) : guest ? t('临时 Bot 咨询') : queue ? t('咨询队列')
    : discussion ? t('发送群消息') : consultOnly ? t('仅咨询') : t('发送消息')
  const blocked = ambiguous || unavailable || wrongRecipient || tooLong || mixed || unknownBot ||
    invalidMessage || !body || (!discussion && consultOnly && !canConsult)

  return { bots, all, candidates, parts, actor, guest, queue, targets, sheet, consultOnly, canConsult,
    batch, everyone, botCount, message, canAsk, primaryId, canQueue,
    discussion, withDiscussion, invalidMessage, body, hint, target, action, blocked }
}

export type Routing = ReturnType<typeof useRouting>

export function clearConsultTargets({ parts, all }: Pick<Routing, 'parts' | 'all'>) {
  return parts.map(item => typeof item === 'string' ? item : item === all || item.actor?.kind === 'bot'
    ? '' : '@' + item.token).join('').trim()
}
