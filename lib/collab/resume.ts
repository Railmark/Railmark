import type { TeamActor } from '../cloud/types'
import type { Requirement } from '../mygo'
import { t } from '../i18n'
import { waveTurns } from './execution-wave'
import type { CollabSession } from './types'

export function pendingPlan(s: CollabSession) {
  const last = s.messages.findLast(m => !m.consultationId && m.commentIndex == null && m.stageIndex === s.stageIndex &&
    (m.type !== 'human' || m.returnTo != null || !!m.transferTo || !!m.approvedNodeId))
  return last?.type === 'plan' ? last : undefined
}

export function confirmResume(s: CollabSession, req: Requirement, actors: TeamActor[], me: number): { lookupId?: string } | undefined {
  const last = pendingPlan(s)
  if (s.status !== 'running' || last?.type !== 'plan') return {}
  const turn = waveTurns(s, req, actors, 1, me)?.turns[0]
  if (turn?.lookup && turn.runId === s.runId) return { lookupId: turn.runId }
  if (s.workflowSnapshot && s.runId && last === s.messages.at(-1)) return {}
  if (!confirmNewCall()) return
  return {}
}

export function confirmNewCall() {
  if (typeof window === 'undefined' || !window.confirm(t('上轮仅保存了执行计划，结果未知。重新执行可能再次调用模型并产生费用，是否继续？')))
    return false
  return true
}
