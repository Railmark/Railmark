import { ensureCurrent, generation } from '../cloud/scope'
import { useCollab, context, save, run } from '../collab/store'
import { activeSession } from '../collab/launch'
import { linkedAssets } from '../collab/assets'
import type { CollabSession } from '../collab/types'
import { Desk, type SaveRequirementInput } from '../mygo'
import { WorkspaceAdapter } from '../workspace-adapter'
import { useWorkspace } from '../workspace-store'
import { readableError } from '../utils'
import { digest } from './arrangement'
import { preview, verifyExecution, type Preview } from './controller'
import { label as l, type Draft, type Outcome } from './draft'
import { kickoffScope, readDraft, saveDraft } from './storage'
import { refreshRoster, roster, stale } from './requirement'
import { bindingFor } from './agent'

const pending = () => l('启动待核实，请查看原协作记录', 'Start unconfirmed. Check the original session.')
export function receipt(s: CollabSession): Pick<Outcome, 'session' | 'status' | 'reason'> {
  const session = s.id
  const last = s.messages.at(-1)
  if (s.status === 'failed' || last?.type === 'failed') return { status: 'failed', session, reason: last?.text || pending() }
  if (s.status === 'blocked' && s.gate) return { status: 'waiting', session, reason: s.gate.reason }
  if (s.messages.some((m) => m.type === 'summary')) return { status: 'started', session }
  return { status: 'pending', session, reason: pending() }
}

async function dispatch(d: Draft, p: Preview): Promise<Outcome> {
  const { ledger, team, member, cloud } = context()
  const epoch = generation()
  if (!d.request || !d.savedId || !d.arrangement || !p.plan) throw stale()
  const { req, plan } = p
  const { workflowSnapshot, stages, creatorActorId } = plan
  const result = { id: req.id, versionId: req.versionId }
  const sessions = await ledger.list()
  ensureCurrent(epoch)
  if (ledger.offline() || useCollab.getState().ledger !== ledger) throw stale()
  const found = sessions.find((s) => s.id === d.request)
  if (found) {
    if (found.requirementId !== d.savedId || found.workflowId !== d.arrangement.flow.id) throw stale()
    return { ...result, ...receipt(found) }
  }
  if (activeSession(sessions, d.savedId, d.arrangement.flow.id))
    throw Error(l('已有活动协作，请先核对', 'An active session already exists.'))
  if (!cloud && d.arrangement.bots.length)
    workflowSnapshot.privateRoles = { teamId: team.id, requirementId: req.id, bots: d.arrangement.bots }
  if (member.id !== creatorActorId) throw stale()
  const initial: CollabSession = {
    id: d.request,
    requirementId: req.id,
    requirementKey: req.key,
    workflowId: d.arrangement.flow.id,
    name: req.title,
    status: 'running',
    stageIndex: 0,
    stages,
    workflowSnapshot,
    creatorActorId,
    messages: [],
    docs: [],
    comments: [],
    assets: linkedAssets(req.sourceUrl || ''),
    revision: 0,
    updatedAt: new Date().toISOString(),
  }
  const session = await save(ledger, initial)
  ensureCurrent(epoch)
  if (ledger.offline()) return { ...result, session: session.id, status: 'pending', reason: pending() }
  // A persisted session and a start event are not execution receipts.
  void run(session).catch((e) => {
    if (ledger === useCollab.getState().ledger) useCollab.setState({ error: readableError(e) })
  })
  return { ...result, session: session.id, status: 'pending', reason: pending() }
}

export async function confirmKickoff(scope: string, view: Draft, expected: string): Promise<Draft> {
  const epoch = generation()
  function guard() {
    ensureCurrent(epoch)
    if (kickoffScope() !== scope) throw stale()
  }
  async function commit() {
    guard()
    let d = readDraft(scope, view.id)
    if (!d || d.phase !== 'preview' || !expected) throw stale()
    if (d.result && d.request && d.digest === expected && (!d.intent || view.version !== d.version)) return d
    if (d.version !== view.version || (d.digest && d.digest !== expected) || (d.proposalHash && expected !== d.proposalHash))
      throw stale()
    if (!bindingFor(scope)) throw stale()
    await refreshRoster(d)
    guard()
    if (d.intent) return recoverKickoff(scope, d)
    await useWorkspace.getState().reload()
    guard()
    const data = useWorkspace.getState().data
    if (!data) throw stale()
    const p = await preview(d, data)
    guard()
    if (p.signature !== expected) throw stale()
    if (p.plan) {
      const { ledger } = context()
      const list = await ledger.list()
      guard()
      if (ledger.offline()) throw Error(l('请联网后再开工', 'Reconnect before starting.'))
      const active = activeSession(list, p.req.id, d.arrangement!.flow.id)
      if (active && active.id !== d.request)
        throw Error(l('该流程已有协作，请查看原记录', 'This workflow has an active session.'))
    }
    const request = d.request || d.previewRequest || crypto.randomUUID()
    const persist = async (change: Partial<Draft>) => {
      guard()
      d = await saveDraft(scope, { ...d!, ...change })
      return d
    }
    const target = { id: p.req.id, versionId: p.req.versionId }
    try {
      await verifyExecution(d, p)
    } catch (e) {
      return persist({ request, digest: expected, result: { ...target, status: 'failed', reason: readableError(e) } })
    }
    guard()
    if (useWorkspace.getState().data !== data || !bindingFor(scope)) throw stale()
    if ((await preview(d, data)).signature !== expected) throw stale()
    guard()
    const intent: SaveRequirementInput = JSON.parse(
      JSON.stringify(p.req, (key, value) =>
        ['latestLog', 'conflicts', 'updatedAt', 'sortOrder', 'key'].includes(key) ? undefined : key === 'path' ? '' : value,
      ),
    )
    d = await persist({ request, digest: expected, approvedAt: new Date().toISOString(), intent, result: undefined })
    guard()
    return recoverKickoff(scope, d)
  }
  const locks = typeof navigator !== 'undefined' && navigator.locks
  return locks ? locks.request('railmark:confirm:' + digest([scope, view.id]), commit) : commit()
}

// Replay the exact, already confirmed requirement write after a lost response.
// An existing session is only observed: never take over or start it again.
async function recoverKickoff(scope: string, confirmed: Draft): Promise<Draft> {
  const epoch = generation()
  const { request, digest: expected, intent } = confirmed
  if (!request || !expected || !intent || !confirmed.approvedAt) throw stale()
  let d = confirmed
  function guard() {
    ensureCurrent(epoch)
    if (kickoffScope() !== scope || readDraft(scope, d.id)?.version !== d.version) throw stale()
  }
  async function persist(change: Partial<Draft>) {
    guard()
    d = await saveDraft(scope, { ...d, ...change })
    return d
  }
  guard()
  const { team, cloud, humans } = roster(d)
  if (
    !intent.assigneeActorId ||
    [intent.assigneeActorId, intent.engineerId, intent.productActorId].some((id) => id && !humans.some((h) => h.id === id))
  )
    throw stale()
  if (!d.savedId) {
    const id = cloud
      ? await WorkspaceAdapter.saveRequirement(intent, request)
      : await Desk.saveKickoff(team.id, team.spaceKey || '', request, expected, intent)
    if (!id) throw stale()
    await persist({ savedId: id })
  }
  const id = d.savedId!
  await useWorkspace.getState().reload()
  guard()
  const latest = useWorkspace.getState().data
  const req = latest?.requirements.find((r) => r.id === id)
  if (
    !latest ||
    !req ||
    !req.revision ||
    req.assigneeActorId !== d.owner ||
    req.acceptance !== intent.acceptance ||
    req.title !== intent.title ||
    req.background.trim() !== intent.background.trim() ||
    (d.sourceVersion && req.revision !== d.sourceVersion)
  )
    throw stale()
  await persist({ sourceVersion: req.revision })
  const fresh = await preview(d, latest)
  if (fresh.signature !== expected) throw stale()
  guard()
  if (d.manual) return persist({ intent: undefined, result: { id, versionId: req.versionId, status: 'manual' } })
  try {
    await verifyExecution(d, fresh)
  } catch (e) {
    return persist({ result: { id, versionId: req.versionId, status: 'failed', reason: readableError(e) } })
  }
  guard()
  let result: Outcome
  try {
    result = await dispatch(d, fresh)
  } catch (e) {
    guard()
    result = { id, versionId: req.versionId, status: 'pending', reason: readableError(e) }
  }
  return persist({ intent: result.session ? undefined : d.intent, result })
}
