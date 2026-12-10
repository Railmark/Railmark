'use client'

import { getSupabase } from './supabase-client'
import type { SaveSquadInput, TeamSquad } from './types'
import { sanitizeIssuePrefix } from './workflow-templates'

export async function loadCloudSquads(teamId: number): Promise<TeamSquad[]> {
  const sb = getSupabase()
  const [squadRes, linkRes] = await Promise.all([
    sb.from('team_squads').select('*').eq('team_id', teamId).order('id', { ascending: true }),
    sb.from('team_squad_actors').select('squad_id, actor_id').eq('team_id', teamId),
  ])
  if (squadRes.error) {
    // Gracefully fall back if migration 0003 is not yet applied on remote DB.
    if (squadRes.error.code === '42P01') return []
    throw squadRes.error
  }
  const actorMap = new Map<number, number[]>()
  for (const link of linkRes.data ?? []) {
    const sid = Number(link.squad_id)
    const list = actorMap.get(sid) ?? []
    list.push(Number(link.actor_id))
    actorMap.set(sid, list)
  }
  return (squadRes.data ?? []).map(row => ({
    id: Number(row.id),
    teamId: Number(row.team_id),
    name: String(row.name),
    issuePrefix: String(row.issue_prefix || 'SQ'),
    description: String(row.description ?? ''),
    defaultWorkflowId: row.default_workflow_id ? Number(row.default_workflow_id) : undefined,
    actorIds: actorMap.get(Number(row.id)) ?? [],
  }))
}

export async function saveCloudSquad(input: SaveSquadInput): Promise<number> {
  const sb = getSupabase()
  const payload = {
    team_id: input.teamId,
    name: input.name.trim(),
    issue_prefix: sanitizeIssuePrefix(input.issuePrefix),
    description: input.description.trim(),
    default_workflow_id: input.defaultWorkflowId ?? null,
  }
  let squadId = input.id
  if (squadId) {
    const { error } = await sb.from('team_squads').update(payload).eq('id', squadId)
    if (error) throw error
    const { error: delErr } = await sb.from('team_squad_actors').delete().eq('squad_id', squadId)
    if (delErr) throw delErr
  } else {
    const { data, error } = await sb.from('team_squads').insert(payload).select('id').single()
    if (error) throw error
    squadId = Number(data.id)
  }
  const uniqueActorIds = [...new Set(input.actorIds)]
  if (uniqueActorIds.length > 0) {
    const { error } = await sb.from('team_squad_actors').insert(
      uniqueActorIds.map(actorId => ({ squad_id: squadId, actor_id: actorId, team_id: input.teamId })),
    )
    if (error) throw error
  }
  return squadId
}

export async function toggleCloudSquadActor(teamId: number, squadId: number, actorId: number, add: boolean): Promise<void> {
  const sb = getSupabase()
  if (add) {
    const { error } = await sb.from('team_squad_actors').insert({ squad_id: squadId, actor_id: actorId, team_id: teamId })
    if (error) throw error
  } else {
    const { error } = await sb.from('team_squad_actors').delete().eq('squad_id', squadId).eq('actor_id', actorId)
    if (error) throw error
  }
}

export async function removeCloudSquad(squadId: number): Promise<void> {
  const { error } = await getSupabase().from('team_squads').delete().eq('id', squadId)
  if (error) throw error
}
