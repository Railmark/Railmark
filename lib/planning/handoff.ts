import { t } from '../i18n'
import { transferRound } from './handoff-ownership'
import { revise, answer } from './questions'
import type { Requirement } from '../mygo'
import type { Command, Handoff, Planning } from './types'
import { actor, check, open, type Board } from './workspace'

export function latestHandoff(history: Handoff[], id: number) {
  return history.findLast((h) => h.requirementId === id)
}

type Source = Pick<Requirement, 'title' | 'implementation' | 'scope' | 'acceptance'>
type ChildSource = Source & Pick<Requirement, 'id'>

// Use one key order for JSONB and local snapshots. Leave missing legacy fields absent.
// Filling them from the current requirement would manufacture an approval.
export function encodeHandoffSource({ title, implementation, scope, acceptance, children }: Source & { children: ChildSource[] }) {
  const items = children.map(({ id, title, implementation, scope, acceptance }) =>
    ({ id, title, implementation, scope, acceptance })).sort((a, b) => a.id - b.id)
  return JSON.stringify({ title, implementation, scope, acceptance, children: items })
}

export function handoffSnapshot(r: Requirement, requirements: Requirement[]) {
  return encodeHandoffSource({ ...r, children: requirements.filter(c => c.parentId === r.id) })
}

export function activeRound(p: Planning, id: number) {
  const h = latestHandoff(p.handoffs, id)
  return h && !['canceled', 'continued'].includes(h.status) ? h : undefined
}

export function closeCanceled(data: Board) {
  for (const r of data.requirements) {
    if (r.state !== 'canceled') continue
    const prev = activeRound(data.planning, r.id)
    if (prev)
      data.planning.handoffs.push({
        ...prev,
        action: 'cancel',
        status: 'canceled',
        createdAt: new Date().toISOString(),
        actorName: t('本地记录'),
        actorId: 0,
      })
  }
}

export function handoff(data: Board, cmd: Extract<Command, { kind: 'handoff' }>) {
  const r = data.requirements.find((i) => i.id === cmd.requirementId)
  check(r && !r.parentId && r.state !== 'canceled', t('需求已取消或不存在'))
  if (r.versionId) open(data, r.versionId)
  const { handoffs } = data.planning
  const prior = latestHandoff(handoffs, r.id)
  const prev = activeRound(data.planning, r.id)
  check(cmd.expectedRound === (prior?.revision ?? 0), t('确认修订冲突'))
  const { action } = cmd
  const submit = action === 'submit'
  const transfer = action === 'transfer'
  const productActorId =
    (submit || transfer ? cmd.productActorId : undefined) ?? prev?.productActorId ?? r.productActorId ?? 0
  const engineerId =
    (submit || transfer ? cmd.engineerId : undefined) ?? prev?.engineerId ?? (r.engineerId || r.assigneeActorId || 0)
  check(productActorId && engineerId, t('请指定产品确认人和人类研发接收人'))
  const product = actor(productActorId)
  const engineer = actor(engineerId)
  const by = ['return', 'draft', 'confirm'].includes(action) ? product : engineer
  const snapshot = handoffSnapshot(r, data.requirements)
  const event: Handoff = {
    requirementId: r.id,
    productActorId,
    engineerId,
    actorId: by.id,
    actorName: by.displayName,
    local: true,
    action,
    createdAt: new Date().toISOString(),
    reason: '',
    snapshot,
    status: 'product',
    summary: prev?.summary ?? '',
    questions: prev?.questions ?? [],
    revision: prior?.revision ?? 0,
  }
  if (submit) {
    check(!prev || prev.status === 'returned' || prev.snapshot !== snapshot, t('已有进行中的确认'))
    check(!prev || (prev.engineerId === engineerId && prev.productActorId === productActorId), t('请先转交确认'))
    const lines = r.acceptance.split('\n').map(line=>line.trim())
    check(cmd.questions?.every(q=>!q.clause || lines.includes(q.clause)), t('请重新核对关联验收条款'))
    event.revision++
    event.summary = cmd.summary?.trim() ?? ''
    event.questions = revise(cmd.questions ?? [], handoffs, prev, prev?.snapshot !== snapshot)
    check(event.summary && event.questions.length && event.questions.every((q) => q.question.trim()), t('请补充拆分摘要和问题'))
  } else {
    check(prev, t('没有进行中的确认'))
    if (transfer) {
      check(cmd.reason?.trim(), t('请说明转交原因'))
      Object.assign(event, transferRound(prev, productActorId, engineerId, cmd.reason ?? ''), {
        actorId: by.id, actorName: by.displayName,
      })
    } else {
      check(snapshot === prev.snapshot, t('标题、拆分、交付范围或验收条件已变更，请研发核对并重新提交'))
      if (action === 'continue') {
        check(prev.status === 'confirmed', t('尚未最终确认'))
        event.status = 'continued'
      } else {
        check(prev.status === 'product', t('当前没有待产品确认的事项'))
        event.questions = answer(cmd.questions ?? [], prev, event)
        if (action === 'return') {
          event.reason = cmd.reason?.trim() ?? ''
          check(event.reason, t('请填写退回原因'))
          event.status = 'returned'
        } else if (action === 'confirm') event.status = 'confirmed'
      }
    }
  }
  handoffs.push(event)
  Object.assign(r, { productActorId, engineerId, revision: (r.revision ?? 0) + 1, updatedAt: event.createdAt })
}
