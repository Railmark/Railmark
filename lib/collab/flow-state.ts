import type { Requirement, Workspace } from '../mygo'
import type { TeamActor } from '../cloud/types'
import type { CollabSession } from './types'
import { latestHandoff } from '../planning/handoff'
import { activeSummary, approvedSummary, lastReturn } from './flow-inputs'
import { generation, ensureCurrent } from '../cloud/scope'
import { useWorkspace } from '../workspace-store'
import { context, save, useCollab } from './store'
import { flowParticipant } from './participants'
import { message } from './relay'

export function pendingState(session: CollabSession) {
  const targets = session.workflowSnapshot?.onPassStates
  if (!targets) return
  const end = session.status === 'completed' ? session.stageIndex : session.stageIndex - 1
  for (let index = end; index >= 0; index--) {
    const stage = session.stages[index]
    const state = targets[stage.id!]
    if (!state) continue
    const history = session.messages.slice(lastReturn(session, index) + 1)
    const completed = activeSummary(session, index) ?? history.findLast(m => m.type === 'human' && m.stageIndex === index &&
      m.actorId === stage.actorId && !m.intervention && !m.consultationId && m.returnTo == null && !m.transferTo &&
      !m.reviewAction && !m.advice && !m.stateApplication && (['review', 'freeze'].includes(stage.slot) || m.inputRevision !== undefined))
    if (!completed) continue
    if (stage.approverId) {
      try {
        if (!approvedSummary(session, index).approval) continue
      } catch { continue }
    }
    return { stage: stage.title, state, messageId: completed.id }
  }
}

function stateRevision(s: CollabSession, req: Requirement) {
  const original = s.workflowSnapshot?.stateBinding
  if (!original) return
  if (original.revision === req.revision && original.state === req.state) return req.revision
  const prior = s.messages.findLast(m => m.stateApplication)?.stateApplication
  if (prior?.revision === req.revision && prior?.state === req.state &&
    s.messages.some(m => m.id === prior.messageId)) return req.revision
}

export function stateAction(s: CollabSession, req: Requirement, data: Workspace, member: TeamActor | undefined,
  sessions: CollabSession[], busy: boolean) {
  const pending = pendingState(s)
  if (!pending || pending.state === req.state || !s.workflowSnapshot?.stateBinding) return
  const handoff = latestHandoff(data.planning?.handoffs ?? [], req.id)
  const signed = handoff && handoff.status !== 'canceled'
  const other = sessions.some(row => row.id !== s.id && row.requirementId === req.id && row.status !== 'completed')
  const allowed = member?.enabled && member.kind === 'human' && flowParticipant(s, member.id) &&
    (member.role === 'owner' || member.role === 'admin' || req.productActorId === member.id ||
      req.engineerId === member.id || req.assigneeActorId === member.id || (!s.workflowSnapshot.cloud && s.creatorActorId === member.id))
  const revision = stateRevision(s, req)
  const reason = busy || s.lease || s.status === 'running' || s.status === 'failed' ? '执行结束后可应用' as const
    : !allowed ? '请由需求负责人或管理员操作' as const
      : !revision ? '需求版本已变化，请重新核对' as const
        : other ? '其他协作仍在进行' as const
          : req.state === 'canceled' || req.parentId || data.versions.some(v => v.id === req.versionId && v.state === 'released')
            ? '需求已冻结或不可操作' as const
            : s.status !== 'completed' && (signed || req.projects.length || s.stages.some(stage => ['tester', 'coder'].includes(stage.slot)))
              ? '交付或签署期间请等待协作完成' as const
              : undefined
  return { ...pending, revision, reason }
}

export async function applyState(expected: CollabSession, messageId: string) {
  const { ledger, session, member } = context(expected.id)
  const epoch = generation()
  if (!session || session.revision !== expected.revision || session.lease) throw Error('会话已变化，请刷新后再核对')
  const token = await ledger.acquire(session)
  try {
    await ledger.confirmExecution(session, token)
    ensureCurrent(epoch)
    const store = useWorkspace.getState()
    const { offline, sessions, busy, conflicts } = useCollab.getState()
    const data = store.data
    const req = data?.requirements.find(r => r.id === session.requirementId)
    if (!req || !data || offline || conflicts.some(c => c.local.id === session.id)) throw Error('当前无法更新需求状态')
    const pending = stateAction(session, req, data, member, sessions, busy.includes(session.id))
    if (!pending || pending.reason || pending.messageId !== messageId || !pending.revision) throw Error('状态依据已变化，请重新核对')
    await store.updateRequirementState(req.id, pending.state, pending.revision)
    ensureCurrent(epoch)
    const updated = useWorkspace.getState().data?.requirements.find(r => r.id === req.id)
    if (updated?.state === pending.state && updated.revision === pending.revision + 1) {
      const next = message(session, member.id, 'human', '需求状态已更新 · ' + updated.state, {
        stateApplication: { messageId, state: updated.state, revision: updated.revision },
      })
      await save(ledger, next, token)
    }
  } finally { await ledger.release(session.id, token) }
}
