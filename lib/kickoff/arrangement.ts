import type { BotEngine, TeamActor, TeamWorkflow, WorkflowNode } from '../cloud/types'
import type { Requirement } from '../mygo'
import { scopeKey, generation, ensureCurrent } from '../cloud/scope'
import { useTeamStore } from '../cloud/team-store'
import { compileFlow } from '../collab/flow-plan'
import { assignmentDefaults, readAssignment, assignmentKey } from '../collab/node-assignments'
import { flowControls } from '../collab/flow-controls'
import { allowsInvites, allowsGuestBots } from '../collab/settings'
import { readPreviewPolicies } from '../collab/plan'
import { assess } from '../orchestration/risk'
import { sha256Hex } from '../orchestration/hash'
import { slotForBot } from '../orchestration/graph'
import { isSlot, catalog } from '../orchestration/catalog'
import type { Policy } from '../orchestration/plan'
import { label as l, type Arrangement, type Draft, type Reply } from './draft'
import { roster, stale } from './requirement'
import { executionBindings, privateBot, privateId } from './builder-actors'

export const digest = (data: unknown) => sha256Hex(JSON.stringify(data))
export function existing(flow: TeamWorkflow): Arrangement {
  return { flow: structuredClone(flow), bots: [], edits: {}, source: digest(flow) }
}

export function generateArrangement(d: Draft, reply: Reply, engine: BotEngine): Arrangement {
  if (d.phase !== 'flows' || !d.confirmed || !d.rejected || !reply.steps?.length) throw stale()
  const { team, squad, actors } = roster(d)
  const bots: TeamActor[] = []
  const nodes: WorkflowNode[] = [
    { id: 'trigger', type: 'workflowStage', position: { x: 0, y: 0 }, data: { kind: 'trigger', title: l('开工', 'Kickoff') } },
  ]
  const edges: TeamWorkflow['edges'] = []
  const edits: Record<string, string> = {}
  const steps = [...reply.steps]
  if (steps.some((s) => s.role === 'coder') && !steps.some((s) => s.role === 'tester'))
    steps.push({ role: 'tester', title: l('独立测试', 'Independent tests'), instructions: catalog.tester.defaultPrompt })
  if (d.targets.length > 1 && steps.some((s) => s.role === 'coder') && !steps.some((s) => s.role === 'contract'))
    steps.splice(
      steps.findIndex((s) => s.role === 'coder'),
      0,
      { role: 'contract', title: l('共享契约', 'Shared contract'), instructions: catalog.contract.defaultPrompt },
    )
  for (const step of steps) {
    const role = step.role
    if (!isSlot(role) && role !== 'custom') throw stale()
    const pool = actors.filter((a) => a.kind === 'bot' && (!squad || squad.actorIds.includes(a.id))).concat(bots)
    let bot = pool.find((a) => slotForBot(a) === role)
    if (!bot) {
      const preset = role === 'custom' ? undefined : catalog[role]
      bot = privateBot(team.id, role, {
        name: step.title.slice(0, 48) + ' Bot',
        engine,
        instructions: step.instructions || preset?.defaultPrompt || step.title,
      })
      bots.push(bot)
    }
    const id = 'task-' + nodes.length
    nodes.push({
      id,
      type: 'workflowStage',
      position: { x: nodes.length * 260, y: 0 },
      data: { kind: 'bot', title: step.title.slice(0, 80), botActorId: bot.id, botRole: bot.botRole, botEngine: bot.botEngine },
    })
    edges.push({ id: 'to-' + id, source: nodes[nodes.length - 2].id, target: id })
    if (step.instructions) edits[id] = step.instructions.slice(0, 1800)
  }
  const coder = nodes.find((_, i) => steps[i - 1]?.role === 'coder')
  const tester = nodes.find((_, i) => steps[i - 1]?.role === 'tester')
  if (coder && tester) edges.push({ id: 'return', source: tester.id, target: coder.id })
  return {
    bots,
    edits,
    flow: {
      teamId: team.id,
      id: privateId(),
      name: reply.title || d.title,
      description: '',
      enabled: true,
      isDefault: false,
      nodes,
      edges,
    },
  }
}

export function revise(a: Arrangement, node: string, reply: Reply) {
  const task = reply.steps?.[0]
  if (!task || reply.steps?.length !== 1 || !a.flow.nodes.some((n) => n.id === node && n.data.kind === 'bot')) throw stale()
  return { ...a, edits: { ...a.edits, [node]: (task.instructions || task.title).trim().slice(0, 1800) } }
}

type Policies = { defaults: Policy; policy: Policy }
export function requiredReviewers(d: Draft, req: Requirement, { defaults, policy }: Policies) {
  const { state, team, squad } = roster(d)
  const source = state.workflows.find(
    (w) =>
      w.teamId === team.id &&
      w.id ===
        (policy.workflow ||
          req.workflowId ||
          defaults.workflow ||
          squad?.defaultWorkflowId ||
          state.workflows.find((w) => w.enabled && w.isDefault && w.teamId === team.id)?.id),
  )
  const approvals = { ...defaults.approvals, ...policy.approvals }
  for (const n of source?.nodes ?? []) {
    const assignment = readAssignment(assignmentKey(scopeKey(), source!.id, n.id))
    if (assignment.approverId && !approvals[n.id]) approvals[n.id] = assignment.approverId
  }
  return Object.entries(approvals).filter(([, id]) => id > 0)
}

export function compile(d: Draft, req: Requirement, a: Arrangement, { defaults, policy }: Policies) {
  const { team, state, actors, humans, member, cloud, squad } = roster(d)
  const { flow, bots, base } = a
  if (!flow.enabled || flow.teamId !== team.id) throw stale()
  if (base) {
    const live = state.workflows.find(w => w.teamId === team.id && w.id === base.id && w.enabled)
    if (a.source || !live || digest(live) !== digest(base)) throw stale()
    for (const node of base.nodes) {
      const { approverId } = readAssignment(assignmentKey(scopeKey(), base.id, node.id))
      if ((approverId || node.data.kind === 'review') && !flow.nodes.some(n => n.id === node.id && n.data.kind === node.data.kind))
        throw Error(l('流程必须保留原有的审核节点', 'Keep the required review stages.'))
    }
  }
  if (a.source) {
    const live = state.workflows.find((w) => w.teamId === team.id && w.id === flow.id && w.enabled)
    if (!live || digest(live) !== a.source || digest(flow) !== a.source || bots.length) throw stale()
  } else if (
    state.workflows.some((w) => w.id === flow.id) || new Set(bots.map(b => b.id)).size !== bots.length ||
    bots.some(
      (b) =>
        b.teamId !== team.id ||
        b.kind !== 'bot' ||
        !b.enabled ||
        state.actors.some((a) => a.id === b.id) ||
        !flow.nodes.some((n) => n.data.botActorId === b.id),
    )
  )
    throw stale()
  const available = [...actors, ...bots]
  // Read node-level settings under the original workflow ID without changing
  // the private ID used for persistence, dispatch and session lookup.
  const settingsFlow = base ? { ...flow, id: base.id } : flow
  const bindings = executionBindings(d, a, defaults, policy)
  const inherited = assignmentDefaults(scopeKey(), settingsFlow, available, humans, assess(req), defaults, { ...policy, bindings })
  const selected = policy.actorIds ?? defaults.actorIds ?? (squad && [...squad.actorIds, ...bots.map(bot => bot.id)])
  const controls = flowControls(settingsFlow.id)
  const res = compileFlow(
    { teamId: team.id, requirement: req, cloud, actors: available, squads: state.squads, workflows: [settingsFlow] },
    settingsFlow,
    member.id,
    inherited,
    { ...policy, bindings, actorIds: selected, optionalGates: controls },
    scopeKey(),
  )
  for (const stage of res.stages) {
    const human = available.find((actor) => actor.id === stage.actorId)?.kind === 'human'
    if (
      (human && !humans.some((h) => h.id === stage.actorId)) ||
      (stage.approverId && !humans.some((h) => h.id === stage.approverId))
    )
      throw Error(l('缺少可执行的成员或独立审核人', 'Missing eligible participant or independent reviewer.'))
    const edit = stage.id && Object.hasOwn(a.edits, stage.id) && a.edits[stage.id]
    if (edit && stage.nodePolicy)
      stage.nodePolicy = { ...stage.nodePolicy, requirements: [stage.nodePolicy.requirements, edit].filter(Boolean).join('\n') }
  }
  const snap = res.workflowSnapshot
  snap.allowInvites = allowsInvites(settingsFlow.id)
  snap.allowGuestBots = allowsGuestBots(settingsFlow.id)
  if (!res.stages.some((s) => ['freeze', 'clarifier'].includes(s.slot))) snap.acceptanceHash = sha256Hex(req.acceptance)
  if (controls.state && req.revision && Object.keys(snap.onPassStates ?? {}).length)
    snap.stateBinding = { revision: req.revision, state: req.state }
  snap.version = digest([snap, res.stages])
  return { ...res, actors: available }
}

export async function optionsFor(d: Draft, req: Requirement) {
  const epoch = generation()
  const policies = await readPreviewPolicies(req)
  ensureCurrent(epoch)
  const { state, team, squad } = roster(d)
  const options: TeamWorkflow[] = []
  const unavailable: string[] = []
  for (const flow of state.workflows.filter((f) => f.enabled && f.teamId === team.id)) {
    try {
      compile(d, req, existing(flow), policies)
      options.push(flow)
    } catch (e) {
      unavailable.push(flow.name + ' · ' + (e instanceof Error ? e.message : String(e)))
    }
  }
  const pref = [
    policies.policy.workflow,
    req.workflowId,
    policies.defaults.workflow,
    squad?.defaultWorkflowId,
    options.find((f) => f.isDefault)?.id,
  ].filter((id): id is number => typeof id === 'number' && id > 0)
  const rank = (f: TeamWorkflow) => (pref.includes(f.id) ? pref.indexOf(f.id) : pref.length)
  options.sort((a, b) => rank(a) - rank(b))
  return { options, unavailable, policies }
}

export async function publishCopy(d: Draft) {
  const { team, state } = roster(d)
  const a = d.arrangement
  if (
    !a ||
    !d.savedId ||
    !d.result?.session ||
    d.result.id !== d.savedId ||
    a.flow.teamId !== team.id ||
    d.published ||
    !['admin', 'owner'].includes(team.role)
  )
    throw stale()
  const epoch = generation()
  const mapping = new Map<number, number>()
  for (const bot of a.bots) {
    if (bot.teamId !== team.id || bot.kind !== 'bot' || !bot.botRole || !bot.botEngine) throw stale()
    const id = await state.saveBot({
      teamId: team.id,
      displayName: bot.displayName,
      botEngine: bot.botEngine,
      botPrompt: bot.botPrompt || '',
      botConfig: bot.botConfig,
      botRole: bot.botRole,
      enabled: true,
      triggerMode: 'manual',
    })
    ensureCurrent(epoch)
    mapping.set(bot.id, id)
  }
  const copy = structuredClone(a.flow)
  for (const node of copy.nodes) {
    const id = node.data.botActorId
    if (id && mapping.has(id)) node.data.botActorId = mapping.get(id)
    if (Object.hasOwn(a.edits, node.id)) node.data.subtitle = a.edits[node.id]
  }
  await useTeamStore
    .getState()
    .saveWorkflow({ ...copy, name: copy.name + ' · ' + l('副本', 'Copy'), id: 0, teamId: team.id, isDefault: false })
  ensureCurrent(epoch)
}
