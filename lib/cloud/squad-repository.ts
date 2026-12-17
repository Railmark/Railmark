'use client'

import { command } from './planning-rpc'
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
  if (linkRes.error) throw linkRes.error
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
  return command(input.teamId, {
    kind: 'squad', ...input, name: input.name.trim(), issuePrefix: sanitizeIssuePrefix(input.issuePrefix),
    description: input.description.trim(), actorIds: [...new Set(input.actorIds)],
  })
}

export async function toggleCloudSquadActor(teamId: number, squadId: number, actorId: number, add: boolean): Promise<void> {
  await command(teamId, { kind:'squadMember', squadId, actorId, add })
}

export async function removeCloudSquad(teamId:number, squadId:number):Promise<void> {
  await command(teamId, { kind:'deleteSquad', squadId })
}
