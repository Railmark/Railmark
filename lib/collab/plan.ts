import { linkedAssets } from './assets'
import type { Requirement } from '../mygo'
import type { TeamActor, TeamWorkflow } from '../cloud/types'
import { compileFlow } from './flow-plan'
import { assignmentDefaults, eligibleHumans } from './node-assignments'
import { assess } from '../orchestration/risk'
import { allowsInvites, allowsGuestBots } from './settings'
import { flowControls } from './flow-controls'
import { generation, scopeKey } from '../cloud/scope'
import { isDesktopRuntime } from '../cloud/runtime'
import { createCloudWorkflowBackend } from '../cloud/workflow-record-repository'
import { createLocalWorkflowBackend, openJournal, parseRecord } from '../orchestration/journal'
import { Automation } from '../mygo-automation'
import { workflowStorageKeys } from '../../components/workspace/requirement/use-workflow-record'
import type { Policy } from '../orchestration/plan'
import { sha256Hex } from '../orchestration/hash'
import { useTeamStore } from '../cloud/team-store'
import { createRunnerCheck } from '../consult/preflight'
import { t } from '../i18n'
import type { CollabSession, CollabStage } from './types'

export function currentMember(state = useTeamStore.getState()) {
  const team = state.teams.find(item => item.id === state.activeTeamId)
  const cloud = team?.source === 'cloud'
  const humans = state.actors.filter(a => a.teamId === team?.id && a.kind === 'human' && a.enabled)
  const member = humans.find(a => a.userId === (cloud ? state.user?.id : 'local-owner'))
    ?? (cloud ? undefined : humans[0])
  return { team, cloud, member }
}

function effectiveFlow(requirement: Requirement, flow: TeamWorkflow, defaults?: Policy, policy?: Policy) {
  const state = useTeamStore.getState()
  const { team, cloud, member } = currentMember(state)
  if (!team || !member) throw Error(t('当前账号尚未绑定团队成员席位'))
  const current = state.workflows.find(w => w.id === flow.id && w.teamId === team.id)
  if (!current) throw Error('指定工作流已停用或不存在')
  const scope = scopeKey(state)
  const humans = eligibleHumans(state.actors, team.id, !!cloud, member.id)
  const inherited = assignmentDefaults(scope, current, state.actors, humans, assess(requirement), defaults, policy)
  const controls = flowControls(flow.id)
  const compiled = compileFlow({ ...state, teamId: team.id, requirement, cloud }, current, member.id, inherited,
    { ...policy, optionalGates: controls }, scope)
  if (!compiled.stages.some(stage => stage.slot === 'freeze' || stage.slot === 'clarifier')) {
    compiled.workflowSnapshot.acceptanceHash = sha256Hex(requirement.acceptance)
    compiled.workflowSnapshot.version = sha256Hex(JSON.stringify([compiled.workflowSnapshot.version, compiled.workflowSnapshot.acceptanceHash]))
  }
  if (controls.state && Number.isSafeInteger(requirement.revision) && requirement.revision && requirement.revision > 0 &&
    Object.keys(compiled.workflowSnapshot.onPassStates ?? {}).length) {
    const binding = { revision: requirement.revision, state: requirement.state }
    compiled.workflowSnapshot.stateBinding = binding
    compiled.workflowSnapshot.version = sha256Hex(JSON.stringify([compiled.workflowSnapshot.version, binding]))
  }
  return compiled
}

export function stagesFor(requirement: Requirement, flow: TeamWorkflow): CollabStage[] {
  return effectiveFlow(requirement, flow).stages
}

async function policies(req: Requirement) {
  const { team } = currentMember()
  const epoch = generation()
  const keys = workflowStorageKeys(req, scopeKey(), team, isDesktopRuntime())
  const backend = (key: string) => keys.cloudTeamId
    ? createCloudWorkflowBackend(keys.cloudTeamId, key, epoch, { targets: req.projects })
    : keys.space ? createLocalWorkflowBackend(keys.space, key, Automation.workflowRecord) : undefined
  const record = await openJournal(localStorage, keys.storage, backend(keys.reqKey))
  const line = keys.business ? await openJournal(localStorage, keys.business, backend(keys.lineKey), true) : undefined
  return { defaults: line?.current().policy, policy: record.current().policy }
}

// Recommendation must never upload a legacy record or acquire a lease.
export async function readPreviewPolicies(req: Requirement) {
  const { team } = currentMember()
  const epoch = generation()
  const keys = workflowStorageKeys(req, scopeKey(), team, isDesktopRuntime())
  async function read(key: string, storage: string, line: boolean): Promise<Policy> {
    if (!key || (!line && !req.id)) return {}
    const backend = keys.cloudTeamId
      ? createCloudWorkflowBackend(keys.cloudTeamId, key, epoch, { targets: req.projects })
      : keys.space ? createLocalWorkflowBackend(keys.space, key, Automation.workflowRecord) : undefined
    const row = await backend?.command(0, '', '')
    if (row?.locked) throw Error('其他窗口正在执行任务')
    const raw = row?.revision ? row.body : localStorage.getItem(storage)
    return raw ? parseRecord(raw, storage, line, row?.revision ? backend : undefined).policy : {}
  }
  return { defaults: await read(keys.lineKey, keys.business, true), policy: await read(keys.reqKey, keys.storage, false) }
}

export function runnerId(actor: TeamActor) {
  const engine = actor.botEngine ?? 'codex'
  if (engine === 'grok') return 'api:grok'
  if (engine === 'custom') return 'api:custom'
  return engine
}

export async function checkRunners(stages: CollabStage[], actors: TeamActor[]) {
  const { team, cloud } = currentMember()
  if (!team) throw Error(t('请重新选择团队'))
  const check = createRunnerCheck(cloud)
  for (const { actorId } of stages) {
    const actor = actors.find(a => a.id === actorId && a.teamId === team.id)
    if (!actor?.enabled) throw Error('当前节点成员已停用')
    if (actor.kind === 'human') continue
    await check(actor)
  }
}

export async function previewFlow(req: Requirement, flow: TeamWorkflow) {
  const { defaults, policy } = await policies(req)
  const preview = effectiveFlow(req, flow, defaults, policy)
  const snapshot = preview.workflowSnapshot
  snapshot.allowInvites = allowsInvites(flow.id)
  snapshot.allowGuestBots = allowsGuestBots(flow.id)
  snapshot.version = sha256Hex(JSON.stringify([snapshot.version, snapshot.allowInvites, snapshot.allowGuestBots]))
  return preview
}

export async function newSession(req: Requirement, flow: TeamWorkflow, name: string): Promise<CollabSession> {
  return {
    id: crypto.randomUUID(), requirementId: req.id, requirementKey: req.key, workflowId: flow.id,
    name: name.trim() || req.title, status: 'running', stageIndex: 0, ...await previewFlow(req, flow),
    messages: [], docs: [], comments: [], assets: linkedAssets(req.sourceUrl || ''), revision: 0, updatedAt: new Date().toISOString(),
  }
}
