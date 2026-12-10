'use client'

import type { Delivery, Project, ProjectLink, SaveRequirementInput, Version, VersionPlacement, Workspace } from '../mygo'
import type { RequirementMetaInput } from '../mygo-tracker'
import { getSupabase } from './supabase-client'
import { buildCloudWorkspace, mapCloudDelivery, mapCloudProject, mapCloudRequirement, mapCloudVersion } from './workspace-mapper'

function dedupeProjectLinks(links: ProjectLink[]): ProjectLink[] {
  const seen = new Set<string>()
  const result: ProjectLink[] = []
  for (const link of links) {
    if (link.projectId <= 0) continue
    const group = link.group || 'frontend'
    const key = `${link.projectId}:${group}`
    if (seen.has(key)) continue
    seen.add(key)
    result.push({ ...link, group })
  }
  return result
}

async function syncCloudDeliveries(teamId: number, reqId: number, links: ProjectLink[]): Promise<void> {
  const sb = getSupabase()
  const uniqueLinks = dedupeProjectLinks(links)
  if (uniqueLinks.length > 0) {
    const { error: upsertErr } = await sb.from('deliveries').upsert(
      uniqueLinks.map(link => ({
        team_id: teamId,
        requirement_id: reqId,
        project_id: link.projectId,
        group_name: link.group || 'frontend',
        state: link.state || 'todo',
        branch: link.branch ?? '',
        base_branch: link.baseBranch ?? '',
        push_target: link.pushTarget ?? '',
      })),
      { onConflict: 'requirement_id,project_id,group_name' },
    )
    if (upsertErr) throw upsertErr
  }
  const keepKeys = new Set(uniqueLinks.map(l => `${l.projectId}:${l.group || 'frontend'}`))
  const { data: existing, error: selErr } = await sb.from('deliveries')
    .select('id, project_id, group_name').eq('team_id', teamId).eq('requirement_id', reqId)
  if (selErr) throw selErr
  const staleIds = (existing ?? [])
    .filter(row => !keepKeys.has(`${Number(row.project_id)}:${String(row.group_name)}`))
    .map(row => Number(row.id))
  if (staleIds.length > 0) {
    const { error: delErr } = await sb.from('deliveries').delete().eq('team_id', teamId).in('id', staleIds)
    if (delErr) throw delErr
  }
}

export async function loadCloudWorkspace(teamId: number): Promise<Workspace> {
  const sb = getSupabase()
  const [vRes, pRes, rRes, dRes] = await Promise.all([
    sb.from('versions').select('*').eq('team_id', teamId).order('sort_order').order('id'),
    sb.from('projects').select('*').eq('team_id', teamId).order('sort_order').order('id'),
    sb.from('requirements').select('*').eq('team_id', teamId).order('sort_order').order('id'),
    sb.from('deliveries').select('*').eq('team_id', teamId).order('id'),
  ])
  if (vRes.error) throw vRes.error
  if (pRes.error) throw pRes.error
  if (rRes.error) throw rRes.error
  if (dRes.error) throw dRes.error

  const versions = (vRes.data ?? []).map(mapCloudVersion)
  const projects = (pRes.data ?? []).map(mapCloudProject)
  const projectById = new Map<number, Project>(projects.map(p => [p.id, p]))
  const deliveriesByReq = new Map<number, Delivery[]>()
  for (const row of dRes.data ?? []) {
    const reqId = Number(row.requirement_id)
    const list = deliveriesByReq.get(reqId) ?? []
    list.push(mapCloudDelivery(row, projectById))
    deliveriesByReq.set(reqId, list)
  }
  const requirements = (rRes.data ?? []).map(row =>
    mapCloudRequirement(row, deliveriesByReq.get(Number(row.id)) ?? [], ''),
  )
  return buildCloudWorkspace(versions, projects, requirements)
}

export async function saveCloudVersion(teamId: number, input: Version): Promise<number> {
  const sb = getSupabase()
  const basePayload = {
    team_id: teamId,
    name: input.name.trim(),
    state: input.state || 'open',
    health: input.health || 'on_track',
    start_date: input.startDate ?? '',
    release_date: input.releaseDate ?? '',
    description: input.description ?? '',
    pinned: Boolean(input.pinned),
  }
  if (input.id > 0) {
    const { error } = await sb.from('versions')
      .update({ ...basePayload, sort_order: input.sortOrder ?? 0 })
      .eq('team_id', teamId).eq('id', input.id)
    if (error?.code === '23505') throw new Error('版本名称已存在，请换一个名称')
    if (error) throw error
    return input.id
  }
  let sortOrder = input.sortOrder || 0
  if (!sortOrder) {
    const { data: top } = await sb.from('versions')
      .select('sort_order').eq('team_id', teamId).order('sort_order', { ascending: false }).limit(1)
    sortOrder = (Number(top?.[0]?.sort_order ?? 0) || 0) + 1
  }
  const { data, error } = await sb.from('versions')
    .insert({ ...basePayload, sort_order: sortOrder }).select('id').single()
  if (error?.code === '23505') throw new Error('版本名称已存在，请换一个名称')
  if (error) throw error
  return Number(data.id)
}

export async function reorderCloudVersions(teamId: number, placements: VersionPlacement[]): Promise<Workspace> {
  const sb = getSupabase()
  const results = await Promise.all(placements.map((item, idx) =>
    sb.from('versions').update({ state: item.state, sort_order: idx + 1 }).eq('team_id', teamId).eq('id', item.id),
  ))
  const failed = results.find(r => r.error)
  if (failed?.error) throw failed.error
  return loadCloudWorkspace(teamId)
}

export async function pinCloudVersion(teamId: number, id: number, pinned: boolean): Promise<Workspace> {
  const { error } = await getSupabase().from('versions').update({ pinned }).eq('team_id', teamId).eq('id', id)
  if (error) throw error
  return loadCloudWorkspace(teamId)
}

export async function updateCloudVersionHealth(teamId: number, id: number, health: string): Promise<Workspace> {
  const { error } = await getSupabase().from('versions').update({ health }).eq('team_id', teamId).eq('id', id)
  if (error) throw error
  return loadCloudWorkspace(teamId)
}

export async function deleteCloudVersion(teamId: number, id: number): Promise<Workspace> {
  const { error } = await getSupabase().from('versions').delete().eq('team_id', teamId).eq('id', id)
  if (error) throw error
  return loadCloudWorkspace(teamId)
}

export async function saveCloudRequirement(
  teamId: number, input: SaveRequirementInput, assigneeActorId: number | null = null,
): Promise<number> {
  const sb = getSupabase()
  let reqId = input.id
  const basePayload = {
    team_id: teamId,
    version_id: input.versionId,
    parent_id: input.parentId > 0 ? input.parentId : null,
    title: input.title.trim(),
    category: input.category ?? '',
    direction: input.direction ?? '',
    state: input.state || 'todo',
    priority: input.priority || 'none',
    assignee: input.assignee ?? '',
    assignee_actor_id: assigneeActorId,
    labels: input.labels ?? [],
    background: input.background ?? '',
    implementation: input.implementation ?? '',
    scope: input.scope ?? '',
    acceptance: input.acceptance ?? '',
    source_url: input.sourceUrl ?? '',
    updated_at: new Date().toISOString(),
  }
  if (reqId > 0) {
    const { error } = await sb.from('requirements').update(basePayload).eq('team_id', teamId).eq('id', reqId)
    if (error) throw error
  } else {
    const keyRes = await sb.rpc('allocate_issue_key', { p_team_id: teamId })
    if (keyRes.error) throw keyRes.error
    const { data, error } = await sb.from('requirements')
      .insert({ ...basePayload, issue_key: String(keyRes.data || 'RM-1') }).select('id').single()
    if (error) throw error
    reqId = Number(data.id)
  }
  await syncCloudDeliveries(teamId, reqId, input.projects ?? [])
  return reqId
}

export async function updateCloudRequirementState(teamId: number, id: number, state: string): Promise<Workspace> {
  const { error } = await getSupabase().from('requirements')
    .update({ state, updated_at: new Date().toISOString() }).eq('team_id', teamId).eq('id', id)
  if (error) throw error
  return loadCloudWorkspace(teamId)
}

export async function moveCloudRequirementState(teamId: number, id: number, state: string, sortOrder: number): Promise<Workspace> {
  const { error } = await getSupabase().from('requirements')
    .update({ state, sort_order: sortOrder, updated_at: new Date().toISOString() }).eq('team_id', teamId).eq('id', id)
  if (error) throw error
  return loadCloudWorkspace(teamId)
}

export async function updateCloudRequirementMeta(
  teamId: number, id: number, input: RequirementMetaInput, assigneeActorId: number | null = null,
): Promise<Workspace> {
  const { error } = await getSupabase().from('requirements').update({
    priority: input.priority || 'none',
    assignee: input.assignee ?? '',
    assignee_actor_id: assigneeActorId,
    labels: input.labels ?? [],
    updated_at: new Date().toISOString(),
  }).eq('team_id', teamId).eq('id', id)
  if (error) throw error
  return loadCloudWorkspace(teamId)
}

export async function quickCreateCloudSubIssue(
  teamId: number, parentId: number, title: string, priority: string, assignee: string,
  assigneeActorId: number | null = null,
): Promise<Workspace> {
  const sb = getSupabase()
  const { data: parent, error: pErr } = await sb.from('requirements')
    .select('version_id, category').eq('team_id', teamId).eq('id', parentId).single()
  if (pErr) throw pErr
  const keyRes = await sb.rpc('allocate_issue_key', { p_team_id: teamId })
  if (keyRes.error) throw keyRes.error
  const { error } = await sb.from('requirements').insert({
    team_id: teamId,
    version_id: Number(parent.version_id),
    parent_id: parentId,
    issue_key: String(keyRes.data || 'RM-1'),
    title: title.trim(),
    category: String(parent.category ?? ''),
    state: 'todo',
    priority: priority || 'none',
    assignee: assignee ?? '',
    assignee_actor_id: assigneeActorId,
    updated_at: new Date().toISOString(),
  })
  if (error) throw error
  return loadCloudWorkspace(teamId)
}

export async function deleteCloudRequirement(teamId: number, id: number): Promise<void> {
  const { error } = await getSupabase().from('requirements').delete().eq('team_id', teamId).eq('id', id)
  if (error) throw error
}

export async function updateCloudDeliveryField(
  teamId: number, reqId: number, projectId: number, group: string, field: 'state' | 'branch', value: string,
): Promise<Workspace> {
  const patch = field === 'state' ? { state: value } : { branch: value }
  const { error } = await getSupabase().from('deliveries').update(patch)
    .eq('team_id', teamId).eq('requirement_id', reqId).eq('project_id', projectId).eq('group_name', group)
  if (error) throw error
  return loadCloudWorkspace(teamId)
}
