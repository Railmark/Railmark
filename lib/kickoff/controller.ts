import type { TeamActor, TeamWorkflow } from '../cloud/types'
import type { Workspace } from '../mygo'
import { ask } from './agent'
import { compile, digest, existing, generateArrangement, optionsFor, requiredReviewers, revise } from './arrangement'
import { readPreviewPolicies, checkRunners } from '../collab/plan'
import { type Draft } from './draft'
import { roster, materialize, stale, targetVersions } from './requirement'
import { ensureCurrent, generation } from '../cloud/scope'
import { createRunnerCheck } from '../consult/preflight'
import { t } from '../i18n'

export async function recommendOwner(scope: string, d: Draft) {
  if (!d.confirmed || d.phase !== 'clarify') throw stale()
  const { humans, squad, member } = roster(d)
  const available = humans.filter((h) => !squad || squad.actorIds.includes(h.id))
  if (!d.owner && d.previousOwner) {
    const matches = humans.filter((h) => h.displayName === d.previousOwner)
    return {
      ...d,
      phase: 'people' as const,
      owner: matches.length === 1 ? matches[0].id : undefined,
      reason: t('原负责人，请核对成员身份') + ' · ' + d.previousOwner,
    }
  }
  if (d.owner && (available.length <= 1 || (d.product && d.engineer)))
    return { ...d, phase: 'people' as const, reason: t('保留已有负责人') }
  if (!available.length) throw Error(t('当前范围没有可用成员'))
  if (available.length === 1 && member.id === available[0].id)
    return { ...d, phase: 'people' as const, owner: member.id, reason: t('由本人接手') }
  const reply = await ask(
    scope,
    d,
    'people',
    '',
    available.map((h) => ({ id: String(h.id), name: h.displayName, jobs: h.jobs })),
  )
  const selected = (id?: string) => available.find((h) => String(h.id) === id)?.id
  const owner = d.owner || selected(reply.choice)
  return {
    ...d,
    phase: 'people' as const,
    owner,
    product: d.product || selected(reply.productId),
    engineer: d.engineer || selected(reply.engineerId),
    reason: owner ? reply.reason : t('请从可用成员中选择'),
  }
}

export async function recommendFlow(scope: string, d: Draft, ws: Workspace) {
  if (!d.confirmed || !d.owner || d.phase !== 'people') throw stale()
  const req = materialize(d, ws)
  const { options, unavailable, policies } = await optionsFor(d, req)
  const { cloud } = roster(d)
  const check = createRunnerCheck(cloud)
  const usable: TeamWorkflow[] = []
  const seen = new Map<number, Promise<unknown>>()
  for (const flow of options) {
    try {
      const { actors, stages } = compile(d, req, existing(flow), policies)
      for (const stage of stages) {
        const actor = actors.find((a) => a.id === stage.actorId)!
        if (actor.kind === 'human') continue
        if (!seen.has(actor.id)) seen.set(actor.id, check(actor))
        await seen.get(actor.id)
      }
      usable.push(flow)
    } catch (e) {
      unavailable.push(flow.name + ' · ' + String(e))
    }
  }
  const reply = usable.length
    ? await ask(
        scope,
        d,
        'flows',
        '',
        usable.map((f) => ({ id: String(f.id), name: f.name, tasks: f.nodes.map((n) => n.data.title) })),
      )
    : undefined
  const flow = usable.find((f) => String(f.id) === reply?.choice) ?? usable[0]
  const reason = flow
    ? (String(flow.id) === reply?.choice && reply.reason) ||
      t('按现有需求、小队和团队配置优先匹配')
    : t('没有可用流程，可改走人工或主动新建。')
  return {
    ...d,
    phase: 'flows' as const,
    manual: false,
    rejected: !flow,
    recommended: flow?.id,
    reason,
    choices: usable.map((o) => ({ id: o.id, name: o.name, version: digest(o) })),
    unavailable,
    arrangement: flow && existing(flow),
  }
}

export async function createFlow(scope: string, d: Draft, engine: NonNullable<TeamActor['botEngine']>) {
  if (!d.confirmed || !d.rejected || d.phase !== 'flows') throw stale()
  const { actors } = roster(d)
  const reply = await ask(
    scope,
    d,
    'create',
    '',
    actors.filter((a) => a.kind === 'bot').map((a) => ({ role: a.botConfig?.slotKey || a.botRole })),
  )
  return generateArrangement(d, reply, engine)
}

export async function changeTask(scope: string, d: Draft, id: string, instruction: string) {
  const a = d.arrangement
  const node = a?.flow.nodes.find((n) => n.id === id && n.data.kind === 'bot')
  if (!a || !node || !instruction.trim() || d.phase !== 'preview' || d.request) throw stale()
  return revise(
    a,
    id,
    await ask(scope, d, 'revise', instruction, [{ node: id, title: node.data.title, task: a.edits[id] || node.data.subtitle }]),
  )
}

export async function preview(d: Draft, ws: Workspace) {
  if (!d.owner || !d.confirmed || !d.clarified || d.question || !d.acceptance.trim() || (!d.manual && !d.arrangement))
    throw stale()
  const epoch = generation()
  const req = materialize(d, ws)
  const { humans, squad, cloud } = roster(d)
  if (
    squad &&
    !squad.actorIds.includes(d.owner) &&
    ws.requirements.find((r) => r.id === d.issueId)?.assigneeActorId !== d.owner
  )
    throw stale()
  const policies = await readPreviewPolicies(req)
  ensureCurrent(epoch)
  const reviewers = requiredReviewers(d, req, policies)
  const plan = d.manual ? undefined : compile(d, req, d.arrangement!, policies)
  if (
    reviewers.some(
      ([node, id]) =>
        !humans.some((h) => h.id === id) || !plan?.stages.some((stage) => stage.id === node && stage.approverId === id),
    )
  )
    throw Error(
      t('缺少强制独立审核人，不能开工。请核对流程审批设置。'),
    )
  const first = plan?.stages[0]
  const firstActor = plan?.actors.find((a) => a.id === first?.actorId)
  const mode = !plan ? 'manual' : firstActor?.kind === 'human' ? 'waiting' : first?.slot === 'coder' ? 'coder' : 'bot'
  const versions = plan && req.projects.length ? await targetVersions(d, req) : []
  ensureCurrent(epoch)
  const participants = new Set(plan?.stages.flatMap((s) => [s.actorId, s.approverId, ...Object.values(s.targetActors ?? {})]))
  if (
    plan &&
    plan.stages.some((s) =>
      Object.values(s.targetActors ?? {}).some((id) => !plan.actors.some((a) => a.enabled && a.kind === 'bot' && a.id === id)),
    )
  )
    throw stale()
  const actors = plan?.actors.filter((a) => participants.has(a.id))
  const signature = digest([
    req.title,
    req.category,
    req.background.trim(),
    req.acceptance,
    req.assigneeActorId,
    req.productActorId || 0,
    req.engineerId || 0,
    req.versionId,
    req.direction,
    req.squadId,
    req.priority,
    req.labels,
    req.plannedDate || '',
    req.plannedStartTime || '',
    req.plannedEndTime || '',
    req.workflowId,
    req.state,
    req.implementation,
    req.scope,
    req.sourceUrl,
    req.projects.map((p) => [p.projectId, p.directoryId, p.branch, p.group, p.baseBranch, p.pushTarget, p.state]).sort(),
    versions.sort(),
    plan?.workflowSnapshot.allowInvites,
    plan?.workflowSnapshot.allowGuestBots,
    plan?.workflowSnapshot.onPassStates,
    plan?.stages,
    actors?.map((a) => [a.id, a.displayName, a.botRole, a.botEngine, a.botPrompt, a.botConfig]).sort(),
    humans.find((h) => h.id === d.owner)?.displayName,
    cloud,
    d.manual,
    d.arrangement,
  ])
  return { plan, mode, req, signature }
}

export async function verifyExecution(d: Draft, p: Awaited<ReturnType<typeof preview>>) {
  if (!p.plan) return
  if (roster(d).cloud && !d.arrangement?.source)
    throw Error(
      t('云端未授权需求专用流程，保留草稿。可选已有流程或人工。'),
    )
  const all = p.plan.stages.flatMap((stage) => [
    stage,
    ...Object.values(stage.targetActors ?? {}).map((actorId) => ({ ...stage, actorId })),
  ])
  await checkRunners(all, p.plan.actors)
}
export type Preview = Awaited<ReturnType<typeof preview>>
