import { getSupabase } from '../cloud/supabase-client'
import { ensureCurrent, generation, scopeKey } from '../cloud/scope'
import { sanitizeHumanText } from '../cloud/workflow-record-sanitize'
import type { CollabSession } from './types'

export type Instruction = { id: string, actorId: number, text: string, action: 'steer' | 'follow_up' }
type Command = 'list' | 'queue' | 'cancel' | 'claim'

export const instructionPrefix = '执行中补充 · '
export function currentTurn(s: CollabSession) {
  const plan = s.messages.at(-1)
  if (!s.runId || s.status !== 'running' || s.gate || plan?.type !== 'plan' || plan.consultationId ||
      plan.commentIndex != null || plan.stageIndex !== s.stageIndex || s.stages[s.stageIndex]?.wave ||
      plan.actorId !== s.stages[s.stageIndex]?.actorId) return
  return { runId: s.runId, actorId: plan.actorId, stageIndex: s.stageIndex, planId: plan.id }
}

export function pendingInstructions(s: CollabSession) {
  const card = s.messages.find(m => m.id === s.gate?.id)
  return card?.type === 'question' && card.text.startsWith(instructionPrefix) ? card : undefined
}

export async function turnQueue(s: CollabSession, me: number, team: number, command: Command, item?: Instruction) {
  const turn = currentTurn(s)
  if (!turn || !me || (s.workflowSnapshot?.cloud && !team)) throw Error('本轮已结束或当前无法补充')
  const epoch = generation()
  const key = 'railmark.collab.turn.' + JSON.stringify([scopeKey(), s.id, turn])
  const text = item?.text.trim()
  if (command === 'queue' && (!item || !text || text.length > 2000 || item.actorId !== me ||
    !['steer', 'follow_up'].includes(item.action))) throw Error('本轮已结束或当前无法补充')
  if (s.workflowSnapshot?.cloud) {
    const { data, error } = await getSupabase().rpc('collab_turn_queue', {
      p_team: team, p_actor: me, p_session: s.id, p_turn: turn, p_command: command,
      p_item: item ? { ...item, text: sanitizeHumanText(text!) } : {},
    })
    ensureCurrent(epoch)
    if (error) throw Error(error.message)
    return data as Instruction[]
  }
  if (command === 'claim' && !globalThis.localStorage) return []
  const change = () => {
    if (generation() !== epoch) throw Error('工作区已切换')
    const state = JSON.parse(localStorage.getItem(key) ?? '{"items":[]}')
    const rows = state.items as Instruction[]
    if (command === 'list') return rows
    if (state.claimed && command === 'claim') return rows
    if (state.claimed) throw Error('本轮已结束或当前无法补充')
    if (command === 'queue' && item) {
      if (rows.length >= 4 || rows.some(row => row.id === item.id)) throw Error('本轮已结束或当前无法补充')
      rows.push({ ...item, text: text! })
    } else if (command === 'cancel') {
      const i = rows.findIndex(row => row.id === item?.id && row.actorId === me)
      if (i < 0) throw Error('本轮已结束或当前无法补充')
      rows.splice(i, 1)
    }
    localStorage.setItem(key, JSON.stringify({ items: rows, claimed: command === 'claim' }))
    return rows
  }
  return globalThis.navigator?.locks ? navigator.locks.request(key, change) : change()
}

export function clearInstructions(s: CollabSession) {
  const turn = currentTurn(s)
  if (!turn || s.workflowSnapshot?.cloud) return
  const key = 'railmark.collab.turn.' + JSON.stringify([scopeKey(), s.id, turn])
  globalThis.localStorage?.removeItem?.(key)
}

export function instructionsText(s: CollabSession, items: Instruction[], summary: string) {
  const turn = currentTurn(s)!
  return instructionPrefix + turn.runId + ' · ' + s.stages[s.stageIndex].title + '\n' +
    items.map(row => (row.action === 'steer' ? '纠偏' : '追加') + ' · #' + row.actorId + '\n' + row.text).join('\n') +
    '\n本轮原结论 · ' + summary.slice(0, 600)
}

export async function failedInstructions(s: CollabSession, me: number, team: number, reason: string) {
  if (!currentTurn(s)) return reason
  const items = await turnQueue(s, me, team, 'claim')
  return items.length ? instructionsText(s, items, reason) : reason
}
