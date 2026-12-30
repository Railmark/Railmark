import { sessionActors } from './session-actors'
import { currentTurn, turnQueue, instructionsText, clearInstructions } from './turn-queue'
import { answerAdvice, pendingAdvice, requestAdvice } from './bot-advice'
import { generation } from '../cloud/scope'
import { useTeamStore } from '../cloud/team-store'
import type { Requirement } from '../mygo'
import type { AgentEvent } from '../mygo-automation'
import { updateEvents } from './activity-sync'
import { batchLimit } from './batch-limit'
import { remaining } from './consultation'
import { conclude, message, pause, refreshBaseline } from './relay'
import { sha256Hex } from '../orchestration/hash'
import { execute } from './runner'
import { MissingReply } from './agent-recovery'
import { confirmNewCall, pendingPlan } from './resume'
import type { CollabMessage, CollabSession } from './types'
import { VerificationBlock } from './verification-block'
import { blockVerification } from './verification-gate'
import { runWave, waveTurns } from './execution-wave'
import { reusableStage } from './flow-inputs'
import { sourceChanged } from './documents'

// One lease covers a batch. Only the owner of the lease can dispatch a turn.
// Consultation shares the transcript, never the workflow cursor or delivery copies.
export async function drive(initial: CollabSession, req: Requirement, key: string, cloud: boolean,
  me: number, epoch: number, signal: AbortSignal, opening: CollabMessage | undefined,
  save: (s: CollabSession) => Promise<CollabSession>, check: (dispatch?: boolean) => Promise<void>, lookupId?: string) {
  let s = initial
  const limit = batchLimit(s.workflowId)
  const pending = opening ? remaining(s, opening) : []
  const publish = (ev: AgentEvent) => {
    if (generation() === epoch) updateEvents(initial.id, [ev])
  }
  let count = 0
  let resumeAdvice = !!pendingAdvice(initial)
  while (opening ? pending.length : s.status === 'running' || pendingAdvice(s)) {
    await check()
    const actors = sessionActors(s, useTeamStore.getState().actors, cloud)
    const advice = !opening && pendingAdvice(s)
    if (advice) {
      const actor = actors.find(a => a.enabled && a.id === advice.actorId)
      if (!actor || actor.kind !== 'bot' || (limit > 0 && count >= limit)) return
      await check(true)
      const inquiry = { ...s, stageIndex: advice.index, runId: advice.request.id }
      const consult = (recovery = false) => execute(inquiry,
        req, actor, key, cloud, publish, signal, false, advice.request, undefined, recovery)
      let reply
      if (resumeAdvice) {
        try { reply = await consult(true) }
        catch (error) {
          if (!(error instanceof MissingReply)) throw error
          if (!confirmNewCall()) return
          inquiry.runId = crypto.randomUUID()
        }
      }
      resumeAdvice = false
      reply ??= await consult()
      await check(true)
      count++
      const next = answerAdvice(s, actor, [reply.summary, ...reply.unverifiedItems].join('\n'))
      if (limit > 0 && count >= limit) next.messages.at(-1)!.batchEnd = true
      s = await save(next)
      if (limit > 0 && count >= limit) return
      continue
    }
    const stageIndex = opening ? pending.shift()! : s.stageIndex
    const stage = s.stages[stageIndex]
    const actor = actors.find(a => a.id === stage?.actorId && a.enabled)
    if (!actor || (opening && actor.kind !== 'bot')) throw Error('节点成员已停用')
    if (!opening && stage.slot !== 'clarifier' && stage.slot !== 'freeze' && sourceChanged(s, req)) {
      await check(true)
      s = await save(refreshBaseline(s, me, ''))
      continue
    }
    if (!opening && reusableStage(s, stageIndex, actors, req.revision)) {
      await check(true)
      const last = stageIndex === s.stages.length - 1
      s = await save({ ...s, stageIndex: last ? stageIndex : stageIndex + 1, status: last ? 'completed' : 'running' })
      continue
    }
    if (actor.kind === 'human') {
      const review = stage.slot === 'review'
      const freeze = stage.slot === 'freeze'
      const reason = review ? '请核对验收报告、缺陷与未核对项后确认。' : freeze
        ? '请核对需求页与验收标准，确认后继续。' : '请完成「' + stage.title + '」并确认节点结论。'
      const hash = freeze && s.workflowSnapshot && !s.stages.some(st => st.slot === 'clarifier')
        ? sha256Hex(req.acceptance) : undefined
      await save(pause(s, actor.id, actor.id, review ? 'acceptance' : 'question', reason, freeze ? ['确认需求'] : undefined,
        hash ? { sourceAcceptanceHash: hash } : undefined))
      return
    }
    await check(true)
    const wave = opening ? undefined : waveTurns(s, req, actors, limit ? limit - count : Infinity, me)
    if (lookupId) {
      const turn = wave?.turns[0]
      if (!turn?.lookup || turn.runId !== lookupId) throw Error('只读分支执行配置已变化，请先核对原轮次')
      lookupId = undefined
    }
    if (wave) {
      const first = wave.turns[0]
      s = await save(message({ ...s, runId: first.runId }, first.actor.id, 'plan', '核对「' + stage.title + '」的上游产物。'))
      const results = await runWave(s, key, wave, signal, check, turn => execute(
        { ...s, stageIndex: turn.index, runId: turn.runId }, req, turn.actor, key, cloud, publish, signal, false, undefined,
        { lookup: turn.lookup, limit: wave.settings.limit }))
      for (const [i, turn] of wave.turns.entries()) {
        if (s.status !== 'running' || s.stageIndex !== turn.index) break
        if (i) {
          await check(true)
          s = await save(message({ ...s, runId: turn.runId }, turn.actor.id, 'plan', '核对「' + s.stages[turn.index].title + '」的上游产物。'))
        }
        const result = results[i]
        if (result.status === 'rejected') {
          if (!signal.aborted) {
            await check(true)
            await save(message({ ...s, status: 'failed' }, turn.actor.id, 'failed', String(result.reason)))
          }
          throw result.reason
        }
        await check(true)
        count++
        const next = conclude(s, req, result.value, req.productActorId || s.creatorActorId || me, cloud)
        const stop = limit > 0 && count >= limit && next.status === 'running' &&
          actors.some(a => a.id === next.stages[next.stageIndex]?.actorId && a.kind === 'bot')
        if (stop) next.messages.at(-1)!.batchEnd = true
        s = await save(next)
        localStorage.removeItem(turn.key)
        if (stop) return
      }
      continue
    }
    const plan = opening ? '我会从「' + stage.title + '」的角度回答本轮咨询。'
      : '我来处理「' + stage.title + '」，将对照 ' + req.key + ' 和已有交付文档核查本阶段内容。'
    const note = { stageIndex, consultationId: opening?.id }
    let out
    try {
      const prior = pendingPlan(s)
      if (!opening && s.workflowSnapshot && s.runId && prior && prior === s.messages.at(-1)) {
        try {
          out = await execute(s, req, actor, key, cloud, publish, signal, false, undefined, undefined, true)
        } catch (error) {
          if (!(error instanceof MissingReply)) throw error
          if (!confirmNewCall()) return
        }
      }
      if (!out) {
        s = await save(message({ ...s, runId: crypto.randomUUID() }, actor.id, 'plan', plan, note))
        await check(true)
        out = await execute(opening ? { ...s, stageIndex } : s, req, actor, key, cloud, publish, signal, false, opening)
      }
    } catch (error) {
      if (opening || !(error instanceof VerificationBlock) || signal.aborted) throw error
      await check()
      await save(blockVerification(s, req, error, me))
      return
    }
    await check()
    count++
    if (!opening && actor.botEngine !== 'pi' && currentTurn(s)) {
      const items = await turnQueue(s, me, actor.teamId, 'claim')
      if (items.length) {
        await save(pause(s, actor.id, req.productActorId || s.creatorActorId || me,
          'question', instructionsText(s, items, out.summary)))
        clearInstructions(s)
        return
      }
    }
    if (!opening) clearInstructions(s)
    if (out.advice && !opening) {
      const advice = requestAdvice(s, out.advice, actors, req.productActorId || s.creatorActorId || me)
      s = await save(advice.session)
      if (advice.actor.kind === 'human') return
      continue
    }
    const next = opening
      ? message(s, actor.id, 'summary', out.summary, { ...note, unverifiedItems: out.unverifiedItems })
      : conclude(s, req, out, req.productActorId || s.creatorActorId || me, cloud)
    const full = limit > 0 && count >= limit
    const pauseBatch = !opening && full && next.status === 'running' &&
      actors.some(a => a.id === next.stages[next.stageIndex]?.actorId && a.kind === 'bot')
    if (pauseBatch) next.messages.at(-1)!.batchEnd = true
    s = await save(next)
    // A stop during the summary write must close the remaining recipients, not pause the batch.
    if (pauseBatch || (opening && full && !signal.aborted)) return
  }
}
