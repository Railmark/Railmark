import type { TeamActor } from '../cloud/types'
import type { CollabMessage, CollabSession } from './types'
import { mentionedActors } from './recipients'
import { allowsSuggestions } from './settings'

export function consultSuggestion(session: CollabSession, message: CollabMessage, actors: TeamActor[], me: number) {
  if (message.type !== 'summary' || message.consultationId || message.commentIndex != null || !message.nodeOutput ||
    session.status === 'completed' || (session.gate && session.gate.ownerActorId !== me) ||
    !allowsSuggestions(session.workflowId, me)) return
  const source = session.stages[message.stageIndex!]
  const author = actors.find(actor => actor.id === source?.actorId && actor.kind === 'bot' && actor.enabled)
  if (!author || author.id !== message.actorId) return
  const lines = message.nodeOutput.body.split(/\r?\n/).map(line => line.trim()).filter(line => line.startsWith('@'))
  if (lines.length !== 1 || lines[0].slice(1).includes('@')) return
  const line = lines[0]
  try {
    const [target] = mentionedActors(line, actors.filter(actor => actor.teamId === author.teamId))
    if (target?.kind !== 'bot' || target.id === author.id || !session.stages.some(stage => stage.actorId === target.id)) return
    const rest = line.slice(1 + target.displayName.length)
    if (!/^[\s:：]/.test(rest)) return
    const question = rest.replace(/^[\s:：]+/, '')
    if (question.length < 2 || question.length > 500 || !/[?？]$/.test(question)) return
    return { actorId: target.id, question, referenceId: message.id, suggested: true }
  } catch { return }
}
