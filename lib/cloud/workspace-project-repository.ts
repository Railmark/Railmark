'use client'

import { sharedRemote } from './git-remote'
import type { LogEntry } from '../mygo'
import type { ProjectSettingsInput } from '../mygo-tracker'
import { command } from './planning-rpc'
import { getSupabase } from './supabase-client'
import { mapCloudLog } from './workspace-mapper'

export interface CreateCloudProjectInput extends ProjectSettingsInput {
  remote?: string
}

export async function createCloudProject(teamId: number, input: CreateCloudProjectInput): Promise<number> {
  const sb = getSupabase()
  const { data: top } = await sb.from('projects')
    .select('sort_order').eq('team_id', teamId).order('sort_order', { ascending: false }).limit(1)
  const sortOrder = (Number(top?.[0]?.sort_order ?? 0) || 0) + 1
  const { data, error } = await sb.from('projects').insert({
    team_id: teamId,
    name: input.name.trim(),
    canonical_remote: sharedRemote(input.remote),
    default_group: input.defaultGroup ?? '',
    default_base_branch: input.defaultBaseBranch ?? '',
    branch_prefix: input.branchPrefix ?? '',
    verify_command: input.verifyCommand ?? '',
    sort_order: sortOrder,
  }).select('id').single()
  if (error) throw error
  return Number(data.id)
}

export async function saveCloudProjectSettings(teamId: number, id: number, input: ProjectSettingsInput): Promise<void> {
  const { error } = await getSupabase().from('projects').update({
    name: input.name.trim(),
    default_group: input.defaultGroup ?? '',
    default_base_branch: input.defaultBaseBranch ?? '',
    branch_prefix: input.branchPrefix ?? '',
    verify_command: input.verifyCommand ?? '',
  }).eq('team_id', teamId).eq('id', id)
  if (error) throw error
}

export async function reorderCloudProjects(teamId: number, ids: number[]): Promise<void> {
  await command(teamId, { kind: 'reorderProjects', ids })
}

export async function removeCloudProject(teamId: number, id: number): Promise<void> {
  await command(teamId, { kind: 'removeProject', id })
}

export async function loadCloudLogs(teamId:number, requirementId: number): Promise<LogEntry[]> {
  const { data, error } = await getSupabase().from('requirement_logs')
    .select('*').eq('team_id',teamId).eq('requirement_id', requirementId).order('id', { ascending: false })
  if (error) throw error
  return (data ?? []).map(mapCloudLog)
}

export async function addCloudNote(
  teamId: number, requirementId: number, text: string, actorId: number | null = null,
): Promise<void> {
  const { error } = await getSupabase().from('requirement_logs').insert({
    team_id: teamId, requirement_id: requirementId, actor_id: actorId, kind: 'note', text,
  })
  if (error) throw error
}
