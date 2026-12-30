import type { TeamActor } from '../cloud/types'
import type { Requirement } from '../mygo'
import { Automation } from '../mygo-automation'
import { scopeKey } from '../cloud/scope'
import type { Outcome } from './documents'
import { sha256Hex } from '../orchestration/hash'
import { executionSettings, retrySettings } from './execution-settings'
import { nodeInputs, reusableStage } from './flow-inputs'
import type { CollabSession } from './types'

type Turn = { index: number, actor: TeamActor, runId: string, lookup: boolean, key: string }

function branchKey(s: CollabSession, index: number, req: Requirement, me: number) {
  const id = s.stages[index].id
  const feedback = s.messages.findLast(m => m.returnTo === index)?.id
  const inputs = nodeInputs(s, index).map(input => input.messageId)
  return 'railmark.collab.readonly.' + sha256Hex(JSON.stringify([scopeKey(), me, s.id, s.workflowSnapshot?.version, id, feedback, inputs, req.revision]))
}

// A persisted reservation holds only an opaque run ID. A replay is a lookup
// in the original desktop process and never silently issues a new model call.
export function waveTurns(s: CollabSession, req: Requirement, actors: TeamActor[], remaining: number, me: number) {
  const settings = executionSettings(s.workflowId)
  const wave = s.stages[s.stageIndex].wave
  if (!s.workflowSnapshot || !wave || req.projects.length) return
  const turns: Turn[] = []
  for (let index = s.stageIndex; index < s.stages.length && turns.length < remaining && turns.length < settings.limit; index++) {
    const stage = s.stages[index]
    if (stage.wave !== wave || reusableStage(s, index, actors, req.revision)) break
    const actor = actors.find(a => a.id === stage.actorId && a.enabled)
    const key = branchKey(s, index, req, me)
    const pending = localStorage.getItem(key)
    if (stage.wave !== wave || stage.approverId || stage.nodePolicy?.questions || stage.nodePolicy?.review || stage.nodePolicy?.capabilities?.length ||
      !['sre', 'sql_review', 'custom'].includes(stage.slot) || actor?.kind !== 'bot' ||
      !['grok', 'custom'].includes(actor.botEngine ?? '') || turns.some(turn => turn.actor.id === actor.id)) {
      if (pending && index === s.stageIndex) throw Error('只读分支执行配置已变化，请先核对原轮次')
      break
    }
    if (!pending && !settings.parallel) break
    const runId = pending || crypto.randomUUID()
    turns.push({ index, actor, key, runId, lookup: !!pending })
  }
  if (turns.length < 2 && !turns[0]?.lookup && !(settings.parallel && settings.limit === 1 && turns.length)) return
  return { turns, settings }
}

export async function runWave(s: CollabSession, space: string, wave: NonNullable<ReturnType<typeof waveTurns>>,
  signal: AbortSignal, check: (dispatch?: boolean) => Promise<void>, execute: (turn: Turn) => Promise<Outcome>) {
  const { turns } = wave
  const { busyRetries } = retrySettings(s.workflowId)
  const abort = () => {
    for (const turn of turns) void Automation.agentControl(space, s.id, turn.runId, 'abort', '').catch(() => {})
  }
  signal.addEventListener('abort', abort, { once: true })
  try {
    return await Promise.allSettled(turns.map(async turn => {
      await check(true)
      signal.throwIfAborted()
      if (!turn.lookup) localStorage.setItem(turn.key, turn.runId)
      for (let attempt = 0; ; attempt++) {
        try {
          return await execute(turn)
        } catch (error) {
          if (turn.lookup && /\[READ_ONLY_(MISSING|CHANGED)\]/.test(String(error))) {
            localStorage.removeItem(turn.key)
            throw error
          }
          if (turn.lookup || !String(error).includes('[READ_ONLY_BUSY]')) throw error
          localStorage.removeItem(turn.key)
          if (attempt >= busyRetries) throw error
          await new Promise(resolve => setTimeout(resolve, 400 * (attempt + 1)))
          await check(true)
          signal.throwIfAborted()
          localStorage.setItem(turn.key, turn.runId)
        }
      }
    }))
  } finally {
    signal.removeEventListener('abort', abort)
  }
}
