'use client'

import { t } from '../i18n'
import { command } from './planning-rpc'
import { normalizeBotConfig } from './bot-skills-catalog'
import { getSupabase } from './supabase-client'
import { loadCloudSquads } from './squad-repository'
import type {
  CloudUser, SaveBotInput, Team, TeamActor, TeamInvite, TeamRole, TeamSquad, TeamWorkflow,
} from './types'
import { BOT_ROLE_PRESETS, buildStarterWorkflow } from './workflow-templates'

export async function loadCloudTeams(user: CloudUser): Promise<Team[]> {
  const sb = getSupabase()
  const { data: memberships, error: mErr } = await sb
    .from('team_members')
    .select('id, team_id, role')
    .eq('user_id', user.id)
  if (mErr) throw mErr
  if (!memberships?.length) return []

  const byTeam = new Map(memberships.map(row => [Number(row.team_id), row]))

  const { data: teamRows, error: tErr } = await sb
    .from('teams')
    .select('id, name, issue_prefix')
    .in('id', [...byTeam.keys()])
    .order('id', { ascending: true })
  if (tErr) throw tErr

  return (teamRows ?? []).map(row => ({
    id: Number(row.id),
    name: String(row.name),
    issuePrefix: String(row.issue_prefix || 'RM'),
    role: byTeam.get(Number(row.id))?.role ?? 'member',
    membershipId: Number(byTeam.get(Number(row.id))?.id),
    source: 'cloud',
  }))
}

export async function loadCloudTeamDetails(teamId: number, role: TeamRole, seedStarter = true): Promise<{
  actors: TeamActor[]
  squads: TeamSquad[]
  workflows: TeamWorkflow[]
  invites: TeamInvite[]
}> {
  const sb = getSupabase()
  const [actorsRes, membersRes, wfRes, squads] = await Promise.all([
    sb.from('team_actors').select('*').eq('team_id', teamId).order('id', { ascending: true }),
    sb.from('team_members').select('user_id, role').eq('team_id', teamId),
    sb.from('team_workflows').select('*').eq('team_id', teamId).order('id', { ascending: true }),
    loadCloudSquads(teamId),
  ])
  if (actorsRes.error) throw actorsRes.error
  if (membersRes.error) throw membersRes.error
  if (wfRes.error) throw wfRes.error

  const roleMap = new Map<string, TeamRole>()
  for (const m of membersRes.data ?? []) roleMap.set(String(m.user_id), m.role as TeamRole)

  const actors: TeamActor[] = (actorsRes.data ?? []).map(row => ({
    id: Number(row.id),
    teamId: Number(row.team_id),
    kind: row.kind as 'human' | 'bot',
    userId: row.user_id ? String(row.user_id) : undefined,
    displayName: String(row.display_name),
    jobs: Array.isArray(row.jobs) ? row.jobs.map(String) : [],
    email: row.email ? String(row.email) : undefined,
    role: row.user_id ? roleMap.get(String(row.user_id)) : undefined,
    botRole: (row.bot_role || undefined) as TeamActor['botRole'],
    botEngine: (row.bot_engine || undefined) as TeamActor['botEngine'],
    botPrompt: row.bot_prompt ? String(row.bot_prompt) : undefined,
    botConfig: normalizeBotConfig(row.bot_config),
    triggerMode: (row.trigger_mode || 'manual') as TeamActor['triggerMode'],
    enabled: Boolean(row.enabled),
  }))

  let workflows: TeamWorkflow[] = (wfRes.data ?? []).map(row => {
    const graph = (row.graph_json ?? {}) as { nodes?: TeamWorkflow['nodes'], edges?: TeamWorkflow['edges'] }
    return {
      id: Number(row.id),
      teamId: Number(row.team_id),
      name: String(row.name),
      description: String(row.description ?? ''),
      isDefault: Boolean(row.is_default),
      enabled: Boolean(row.enabled),
      nodes: Array.isArray(graph.nodes) ? graph.nodes : [],
      edges: Array.isArray(graph.edges) ? graph.edges : [],
    }
  })

  if (seedStarter && workflows.length === 0 && (role === 'owner' || role === 'admin')) {
    const starter = buildStarterWorkflow(teamId, actors.filter(a => a.kind === 'bot'), 0)
    const { data: inserted, error } = await sb.from('team_workflows').insert({
      team_id: teamId,
      name: starter.name,
      description: starter.description,
      is_default: true,
      enabled: true,
      graph_json: { nodes: starter.nodes, edges: starter.edges },
    }).select('*').single()
    if (!error && inserted) {
      workflows = [{ ...starter, id: Number(inserted.id) }]
    }
  }

  let invites: TeamInvite[] = []
  if (role === 'owner' || role === 'admin') {
    const invRes = await sb.from('team_invites')
      .select('id, team_id, token, role, target_actor_id, target_squad_ids, expires_at')
      .eq('team_id', teamId)
      .is('used_at', null)
      .order('id', { ascending: false })
    if (!invRes.error) {
      const actorNameById = new Map(actors.map(a => [a.id, a.displayName]))
      invites = (invRes.data ?? []).map(row => {
        const targetActorId = row.target_actor_id ? Number(row.target_actor_id) : undefined
        const targetSquadIds = Array.isArray(row.target_squad_ids) ? row.target_squad_ids.map(Number) : undefined
        return {
          id: Number(row.id),
          teamId: Number(row.team_id),
          token: String(row.token),
          role: row.role as 'admin' | 'member',
          targetActorId,
          targetName: targetActorId ? actorNameById.get(targetActorId) : undefined,
          targetSquadIds,
          expiresAt: String(row.expires_at),
        }
      })
    }
  }
  return { actors, squads, workflows, invites }
}

export async function createCloudTeam(name: string, prefix: string, ownerName: string): Promise<number> {
  const { data, error } = await getSupabase().rpc('create_team_with_owner', {
    p_name: name.trim(),
    p_prefix: prefix.trim().toUpperCase() || 'RM',
    p_owner_name: ownerName.trim() || t('管理员'),
  })
  if (error) throw error
  return Number(data)
}

export async function saveCloudBot(input: SaveBotInput): Promise<TeamActor> {
  const payload = {
    team_id: input.teamId,
    kind: 'bot',
    display_name: input.displayName.trim(),
    bot_role: input.botRole,
    bot_engine: input.botEngine,
    bot_prompt: input.botPrompt.trim() || BOT_ROLE_PRESETS[input.botRole].defaultPrompt,
    bot_config: normalizeBotConfig(input.botConfig) ?? {},
    trigger_mode: input.triggerMode,
    enabled: input.enabled,
  }
  const sb = getSupabase()
  let id = input.id
  if (id) {
    const { error } = await sb.from('team_actors').update(payload).eq('id', input.id)
    if (error) throw error
  } else {
    const { data, error } = await sb.from('team_actors').insert(payload).select('id').single()
    if (error) throw error
    id = Number(data.id)
  }
  return { ...input, id, kind: 'bot', displayName: payload.display_name, botPrompt: payload.bot_prompt,
    botConfig: normalizeBotConfig(payload.bot_config) }
}

export async function saveCloudWorkflow(wf: TeamWorkflow): Promise<TeamWorkflow> {
  const sb = getSupabase()
  const graph = { nodes: wf.nodes, edges: wf.edges }
  if (wf.id > 0) {
    const { error } = await sb.from('team_workflows').update({
      name: wf.name,
      description: wf.description,
      enabled: wf.enabled,
      graph_json: graph,
      updated_at: new Date().toISOString(),
    }).eq('id', wf.id)
    if (error) throw error
    return wf
  }
  const { data, error } = await sb.from('team_workflows').insert({
    team_id: wf.teamId,
    name: wf.name,
    description: wf.description,
    is_default: wf.isDefault,
    enabled: wf.enabled,
    graph_json: graph,
  }).select('id').single()
  if (error) throw error
  return { ...wf, id: Number(data.id) }
}

export async function setCloudDefaultWorkflow(teamId: number, id: number): Promise<void> {
  const sb = getSupabase()
  const updatedAt = new Date().toISOString()
  // Mark the new default first so the team never briefly has no default if the second write fails.
  const { error } = await sb.from('team_workflows').update({ is_default: true, updated_at: updatedAt }).eq('id', id).eq('team_id', teamId)
  if (error) throw error
  const { error: clearError } = await sb.from('team_workflows').update({ is_default: false, updated_at: updatedAt }).eq('team_id', teamId).neq('id', id)
  if (clearError) throw clearError
}

export async function deleteCloudWorkflow(teamId: number, id: number): Promise<void> {
  const sb = getSupabase()
  // Foreign keys clear squad, requirement and run references (on delete set null).
  const { error } = await sb.from('team_workflows').delete().eq('id', id).eq('team_id', teamId).eq('is_default', false)
  if (error) throw error
}

export async function addCloudPlaceholderMember(teamId: number, displayName: string, email: string, targetSquadIds: number[]): Promise<void> {
  await command(teamId,{kind:'placeholder',displayName,email,targetSquadIds})
}

export async function updateCloudMemberRole(teamId:number,userId:string,role:'admin'|'member') {
  await command(teamId,{kind:'role',userId,role})
}

export async function createCloudInvite(
  teamId: number, token: string, role: 'admin' | 'member', expiresAt: string,
  targetActorId?: number, targetSquadIds: number[] = [],
): Promise<number> {
  const { data, error } = await getSupabase().from('team_invites').insert({
    team_id: teamId, token, role, target_actor_id: targetActorId ?? null, target_squad_ids: targetSquadIds, expires_at: expiresAt,
  }).select('id').single()
  if (error) throw error
  return Number(data.id)
}

export async function toggleCloudBot(actorId: number, enabled: boolean): Promise<void> {
  const { error } = await getSupabase().from('team_actors').update({ enabled }).eq('id', actorId)
  if (error) throw error
}

export async function removeCloudActor(teamId: number, actor: TeamActor): Promise<void> {
  const sb = getSupabase()
  if (actor.kind === 'human' && actor.userId) {
    await sb.from('team_members').delete().eq('team_id', teamId).eq('user_id', actor.userId)
  }
  const { error } = await sb.from('team_actors').delete().eq('id', actor.id)
  if (error) throw error
}

export async function acceptCloudInvite(token: string, displayName: string): Promise<number> {
  const { data, error } = await getSupabase().rpc('accept_team_invite', {
    p_token: token,
    p_display_name: displayName,
  })
  if (error) throw error
  return Number(data)
}
