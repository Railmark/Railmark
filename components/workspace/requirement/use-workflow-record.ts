import { useState, useEffect, useRef } from 'react'
import { t } from '@/lib/i18n'
import { gitScope } from '@/lib/cloud/local-git-bridge'
import { isDesktopRuntime } from '@/lib/cloud/runtime'
import { ensureCurrent, generation } from '@/lib/cloud/scope'
import { useTeamStore } from '@/lib/cloud/team-store'
import type { Team } from '@/lib/cloud/types'
import { fetchCloudTrustedReceipts } from '@/lib/cloud/workflow-receipts'
import { syncCloudExecutionSession } from '@/lib/cloud/workflow-auth'
import { createCloudWorkflowBackend, type CloudWorkflowBackendOptions } from '@/lib/cloud/workflow-record-repository'
import type { Delivery, Requirement } from '@/lib/mygo'
import { Automation, type ArtifactProbe as WireArtifactProbe, type WorkflowDeliveryRef } from '@/lib/mygo-automation'
import { handoffSnapshot } from '@/lib/planning/handoff'
import type { TrustedReceipt } from '@/lib/orchestration/acceptance'
import {
  deliveryId,
  isLocalBoundDelivery,
  products,
  recheck,
  recheckCloud,
  toArtifactProbeMap,
  type ArtifactProbe,
  type ArtifactProbeMap,
  type ArtifactProbeState,
} from '@/lib/orchestration/delivery'
import type { CloudDraftBinding } from '@/lib/orchestration/draft'
import { createLocalWorkflowBackend, openJournal, type Journal, type WorkflowRecordBackend } from '@/lib/orchestration/journal'
import { pendingJob, type JobControl } from '@/lib/orchestration/queue'
import type { Environment, Run } from '@/lib/orchestration/run'
import { readableError } from '@/lib/utils'
import { useWorkspace } from '@/lib/workspace-store'

const VALID_PROBE_STATES = new Set<ArtifactProbeState>(['missing', 'present', 'invalid', 'unavailable'])

export function normalizeArtifactProbes(list: readonly WireArtifactProbe[]): ArtifactProbeMap {
  const normalized: ArtifactProbe[] = list.map(item => ({
    artifact: item.artifact,
    state: VALID_PROBE_STATES.has(item.state as ArtifactProbeState) ? item.state as ArtifactProbeState : 'unavailable',
    reason: item.reason,
  }))
  return toArtifactProbeMap(normalized)
}

function requirementRecordMeta(reqKey: string): CloudWorkflowBackendOptions {
  const match = /^req:(\d+)$/.exec(reqKey)
  if (!match) return { targets: [], frozen: false }
  const reqId = Number(match[1])
  const data = useWorkspace.getState().data
  const req = data?.requirements.find(r => r.id === reqId)
  if (!data || !req) return { targets: [], frozen: false }
  const parentCanceled = Boolean(req.parentId && data.requirements.some(p => p.id === req.parentId && p.state === 'canceled'))
  const versionReleased = data.versions.some(v => v.id === req.versionId && v.state === 'released')
  return {
    targets: req.projects ?? [],
    frozen: req.state === 'canceled' || parentCanceled || versionReleased,
  }
}

function makeBackend(
  key: string,
  space: string,
  cloudTeamId: number,
  token: number,
  cloudOptions?: CloudWorkflowBackendOptions,
): WorkflowRecordBackend | undefined {
  if (cloudTeamId > 0) return createCloudWorkflowBackend(cloudTeamId, key, token, cloudOptions)
  if (space) return createLocalWorkflowBackend(space, key, Automation.workflowRecord)
  return undefined
}

export function workflowEnvironment(id: number): Environment {
  const data = useWorkspace.getState().data
  const req = data?.requirements.find(r => r.id === id)
  if (!data || !req || req.state === 'canceled' || data.versions.some(v => v.id === req.versionId && v.state === 'released'))
    throw Error(t('需求已冻结或不存在'))
  const team = useTeamStore.getState()
  const cloud = team.teams.find(item => item.id === team.activeTeamId)?.source === 'cloud'
  return {
    projects: req.projects, snapshot: handoffSnapshot(req, data.requirements), history: data.planning?.handoffs ?? [],
    actors: team.actors, userId: team.user?.id, cloud, localExecution: !cloud || isDesktopRuntime(),
  }
}

export function workflowStorageKeys(
  requirement: Pick<Requirement, 'id' | 'businessLineId' | 'direction'>,
  scope: string,
  activeTeam: Team | undefined,
  desktop: boolean,
) {
  const prefix = 'railmark.workflow.v1:' + scope
  const line = requirement.businessLineId || requirement.direction
  const lineKey = line ? 'line:' + (requirement.businessLineId ? 'id:' : 'name:') + line : ''
  const business = lineKey ? prefix + ':' + lineKey : ''
  const reqKey = 'req:' + requirement.id
  const storage = prefix + ':' + reqKey
  const space = desktop && activeTeam?.source === 'local' ? activeTeam.spaceKey ?? '' : ''
  const cloudTeamId = activeTeam?.source === 'cloud' ? activeTeam.id : 0
  return { storage, reqKey, business, lineKey, space, cloudTeamId }
}

export function buildCloudDraftBinding(
  desktop: boolean,
  cloud: boolean,
  cloudTeamId: number,
  run: Run,
  projects: Delivery[],
): CloudDraftBinding | undefined {
  if (!desktop || !cloud || cloudTeamId <= 0) return undefined
  let targets: WorkflowDeliveryRef[] = []
  if (run.revision) {
    const allowed = run.plan.targets?.length
      ? new Set(run.plan.targets.map(target => deliveryId(target, true)))
      : undefined
    const seen = new Set<string>()
    for (const d of projects) {
      if (!isLocalBoundDelivery(d, true) || !(d.projectId > 0) || !d.branch) continue
      if (allowed && !allowed.has(deliveryId(d, true))) continue
      const key = JSON.stringify([d.projectId, d.directoryId, d.group, d.branch])
      if (seen.has(key)) continue
      seen.add(key)
      targets.push({ projectId: d.projectId, directoryId: d.directoryId, group: d.group, branch: d.branch })
    }
    targets = targets.sort((a, b) =>
      (a.projectId ?? 0) - (b.projectId ?? 0) ||
      a.directoryId - b.directoryId ||
      a.group.localeCompare(b.group) ||
      a.branch.localeCompare(b.branch),
    )
  }
  return { gitScope: gitScope(), cloudTeamId, targets }
}

export async function recheckBeforePass(
  run: Run,
  cloud: boolean,
  desktop: boolean,
  cloudTeamId: number,
  spaceKey: string | undefined,
  projects: Delivery[],
  token: number,
  control?: JobControl,
): Promise<TrustedReceipt[] | undefined> {
  const currentProducts = products(run)
  const step = run.plan.steps[run.cursor]
  if (step?.slot !== 'tester' && step?.slot !== 'review') return undefined
  if (!cloud) {
    if (currentProducts.size) await recheck(run, spaceKey ?? '', (req, test) => Automation.verifyWorkflow({ ...req, jobId: control?.jobId }, test))
    ensureCurrent(token)
    return undefined
  }
  const trustedReceipts = await fetchCloudTrustedReceipts(cloudTeamId, 'req:' + run.plan.requirementId, token)
  ensureCurrent(token)
  if (!currentProducts.size) return trustedReceipts
  const cloudCtx = desktop ? { gitScope: gitScope(), cloudTeamId, control } : undefined
  const probes = desktop
    ? normalizeArtifactProbes(await Automation.localWorkflowArtifactStatuses([...currentProducts.values()].map(p => p.result.artifact).filter(Boolean)))
    : undefined
  ensureCurrent(token)
  let session: Promise<void> | undefined
  await recheckCloud(run, cloudCtx, projects, probes, async (request, test) => {
    control?.signal.throwIfAborted()
    await (session ??= syncCloudExecutionSession(request.gitScope!, cloudTeamId, token))
    control?.signal.throwIfAborted()
    return Automation.verifyWorkflow(request, test)
  }, desktop)
  ensureCurrent(token)
  return trustedReceipts
}

export function useFlushJournal(req: Journal) {
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    const onHide = () => { if (document.hidden) void req.flush().catch(() => {}) }
    document.addEventListener('visibilitychange', onHide)
    return () => {
      mounted.current = false
      document.removeEventListener('visibilitychange', onHide)
      void req.flush().catch(() => {})
    }
  }, [req])
  return mounted
}

export function useWorkflowRecord(
  storage: string,
  reqKey: string,
  business: string,
  lineKey: string,
  space: string,
  cloudTeamId = 0,
) {
  const [journals, set] = useState<{ req: Journal, line?: Journal }>()
  const [error, fail] = useState('')
  const metaKey = useWorkspace(s => {
    const match = /^req:(\d+)$/.exec(reqKey)
    if (!match || !s.data) return ''
    const req = s.data.requirements.find(r => r.id === Number(match[1]))
    if (!req) return ''
    const parentCanceled = Boolean(req.parentId && s.data.requirements.some(p => p.id === req.parentId && p.state === 'canceled'))
    const versionReleased = s.data.versions.some(v => v.id === req.versionId && v.state === 'released')
    const frozen = req.state === 'canceled' || parentCanceled || versionReleased
    const targets = (req.projects ?? []).map(p => `${p.projectId}:${p.directoryId}:${p.group}:${p.branch}:${p.bindingState ?? ''}`).join('|')
    return `${frozen ? '1' : '0'}:${targets}`
  })
  useEffect(() => {
    const token = generation()
    let alive = true
    let loading = false
    let loaded: typeof journals
    async function refresh() {
      if (!alive || loading || document.hidden || pendingJob(storage)) return
      loading = true
      const before = loaded?.req.current()
      const defaults = loaded?.line?.current()
      const unchanged = () => alive && !pendingJob(storage) && before === loaded?.req.current() && defaults === loaded?.line?.current()
      try {
        if (loaded && !await loaded.req.changed() && !await loaded.line?.changed()) {
          if (unchanged()) fail('')
          return
        }
        if (!unchanged()) return
        const cloudMeta = cloudTeamId > 0 ? requirementRecordMeta(reqKey) : undefined
        const reqBackend = makeBackend(reqKey, space, cloudTeamId, token, cloudMeta)
        const lineBackend = lineKey ? makeBackend(lineKey, space, cloudTeamId, token, cloudMeta) : undefined
        const req = await openJournal(localStorage, storage, reqBackend)
        const line = business ? await openJournal(localStorage, business, lineBackend, true) : undefined
        if (!unchanged()) return
        loaded = { req, line }
        fail('')
        set(loaded)
      } catch (e) {
        if (unchanged()) fail(readableError(e))
      } finally { loading = false }
    }
    void Promise.resolve(pendingJob(storage)).then(refresh, refresh)
    const timer = (space || cloudTeamId > 0) ? setInterval(refresh, 5000) : undefined
    window.addEventListener('focus', refresh)
    window.addEventListener('storage', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      alive = false
      clearInterval(timer)
      window.removeEventListener('focus', refresh)
      window.removeEventListener('storage', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [storage, reqKey, business, lineKey, space, cloudTeamId, metaKey])
  return { journals, error }
}

const emptyProbes: ArtifactProbeMap = new Map()

export function useLocalWorkflowArtifacts(desktop: boolean, run?: Run): { probes: ArtifactProbeMap, error: string } {
  const artifactsKey = run ? [...products(run).values()].map(p => p.result.artifact).filter(Boolean).sort().join(',') : ''
  const [found, setFound] = useState<{ key: string, probes: ArtifactProbeMap, error: string }>({ key: '', probes: emptyProbes, error: '' })
  useEffect(() => {
    if (!desktop || !artifactsKey) return
    let alive = true
    const ids = artifactsKey.split(',')
    void Automation.localWorkflowArtifactStatuses(ids)
      .then(list => { if (alive) setFound({ key: artifactsKey, probes: normalizeArtifactProbes(list), error: '' }) })
      .catch(e => { if (alive) setFound({ key: artifactsKey, probes: emptyProbes, error: readableError(e) }) })
    return () => { alive = false }
  }, [desktop, artifactsKey])
  if (!desktop || !artifactsKey) return { probes: emptyProbes, error: '' }
  return found.key === artifactsKey
    ? { probes: found.probes, error: found.error }
    : { probes: emptyProbes, error: '' }
}
