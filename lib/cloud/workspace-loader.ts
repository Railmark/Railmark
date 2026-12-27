'use client'

import { t } from '../i18n'
import type { Delivery, Project, Workspace } from '../mygo'
import { resolveCloudLocalBindings } from './local-git-bridge'
import { getSupabase } from './supabase-client'
import {
  buildCloudWorkspace,
  mapCloudDelivery,
  mapCloudProject,
  mapCloudRequirement,
  mapCloudVersion,
} from './workspace-mapper'

import { encodeHandoffSource } from '../planning/handoff'
import { prepare } from '../planning/workspace'
import type { Command, Planning } from '../planning/types'
import { command } from './planning-rpc'
import { ensureCurrent, generation } from './scope'
import { useTeamStore } from './team-store'
import { loadCloudTeamDetails } from './team-repository'

export async function commitAndLoad(teamId: number, cmd: object, expected?: number, key?: string) {
  const token = generation()
  await command(teamId, cmd, expected, key)
  ensureCurrent(token)
  if ('kind' in cmd && ['profile', 'depart'].includes(String(cmd.kind))) {
    const team = useTeamStore.getState().teams.find((t) => t.id === teamId)
    const details = await loadCloudTeamDetails(teamId, team?.role ?? 'member')
    ensureCurrent(token)
    useTeamStore.setState(details)
  }
  return loadCloudWorkspace(teamId)
}

export function cloudPlan(teamId: number, cmd: Command, expected: number, key: string) {
  // Legacy batch handlers reject an empty outer selection. They must never
  // move a tree while silently ignoring its per-issue date changes.
  const payload = cmd.kind === 'batch' && cmd.scheduleById ? { kind: 'batch', schedule: cmd } : cmd
  return commitAndLoad(teamId, payload, expected, key)
}

type Row = Record<string, unknown>
interface Snapshot {
  versions: Row[]
  projects: Row[]
  requirements: Row[]
  deliveries: Row[]
  planning: Planning
}
export async function loadCloudWorkspace(teamId: number, signal?: AbortSignal): Promise<Workspace> {
  const token = generation()
  const { data, error } = await getSupabase().rpc('planning_workspace', { t: teamId })
  signal?.throwIfAborted()
  ensureCurrent(token)
  if (error) throw error
  if (!data) {
    await useTeamStore.getState().bootstrap()
    throw new Error(t('没有团队访问权限'))
  }
  const snap = data as Snapshot
  const projectRows = snap.projects
  const bindings = await resolveCloudLocalBindings(
    teamId,
    projectRows.map((row) => ({ id: Number(row.id), canonicalRemote: String(row.canonical_remote ?? '') })),
    false, signal,
  )
  ensureCurrent(token)
  const versions = snap.versions.map(mapCloudVersion)
  const projects = projectRows.map((row) => mapCloudProject(row, bindings.get(Number(row.id))?.match, bindings.get(Number(row.id))))
  const projectById = new Map<number, Project>(projects.map((p) => [p.id, p]))
  const deliveriesByReq = new Map<number, Delivery[]>()
  for (const row of snap.deliveries) {
    const reqId = Number(row.requirement_id)
    const list = deliveriesByReq.get(reqId) ?? []
    list.push(mapCloudDelivery(row, projectById))
    deliveriesByReq.set(reqId, list)
  }
  const requirements = snap.requirements.map((row) => mapCloudRequirement(row, deliveriesByReq.get(Number(row.id)) ?? [], ''))
  for (const event of snap.planning.handoffs) {
    event.snapshot = encodeHandoffSource(JSON.parse(event.snapshot))
  }
  return prepare({ ...buildCloudWorkspace(versions, projects, requirements), planning: snap.planning })
}
