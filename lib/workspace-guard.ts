'use client'

import { t } from './i18n'
import { ensureCurrent, generation } from './cloud/scope'
import { isDesktopRuntime } from './cloud/runtime'
import { useTeamStore } from './cloud/team-store'

export type WorkspaceMode =
  | { mode: 'cloud'; teamId: number }
  | { mode: 'desktop'; teamId: number }
  | { mode: 'web' }

export function activeCloudTeamId(): number | null {
  const { user, teams, activeTeamId } = useTeamStore.getState()
  if (!user) return null
  const team = teams.find(t => t.id === activeTeamId)
  return team?.source === 'cloud' ? team.id : null
}

export function isCloudWorkspaceActive(): boolean {
  return activeCloudTeamId() !== null
}

export function isLocalGitAvailable(): boolean {
  const { teams, activeTeamId } = useTeamStore.getState()
  return isDesktopRuntime() && !teams.some(t => t.id === activeTeamId && t.source === 'cloud')
}

export function hasBoundLocalGit(targets?: Array<{ directoryId?: number, id?: number }>): boolean {
  if (isLocalGitAvailable()) return true
  if (!isDesktopRuntime() || !targets?.length) return false
  return targets.some(item => (item.directoryId ?? item.id ?? 0) > 0)
}

export function resolveActorIdByName(name: string): number | null {
  const clean = name.trim()
  if (!clean) return null
  const { actors, activeTeamId } = useTeamStore.getState()
  const matches = actors.filter(a => a.teamId === activeTeamId && a.displayName === clean)
  return matches.length === 1 ? matches[0].id : null
}

export function resolveCurrentUserActorId(): number | null {
  const { user, actors, activeTeamId } = useTeamStore.getState()
  if (!user) return null
  return actors.find(a => a.teamId === activeTeamId && a.userId === user.id)?.id ?? null
}

export function resolveMode(): WorkspaceMode {
  const cloudId = activeCloudTeamId()
  if (cloudId !== null) return { mode: 'cloud', teamId: cloudId }
  if (isDesktopRuntime()) return { mode: 'desktop', teamId: useTeamStore.getState().activeTeamId }
  return { mode: 'web' }
}

export async function guardedWrite<T>(
  run: (ctx: WorkspaceMode, guard: () => void) => Promise<T> | T,
): Promise<T> {
  const token = generation()
  const guard = () => ensureCurrent(token)
  const ctx = resolveMode()
  guard()
  const result = await run(ctx, guard)
  guard()
  return result
}

export function requireRevision(revision: number | undefined, message = t('修订冲突，请刷新核对')): number {
  if (typeof revision !== 'number' || !Number.isInteger(revision) || revision <= 0) {
    throw new Error(message)
  }
  return revision
}
