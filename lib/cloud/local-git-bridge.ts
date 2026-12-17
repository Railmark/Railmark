'use client'

import { scopeKey } from './scope'
import { Desk, type Directory } from '../mygo'
import { isDesktopRuntime } from './runtime'

const CLOUD_DIR_BIND_KEY = 'railmark.cloud_dir_bind.v1'

export interface CloudLocalBinding {
  directory: Directory
  source: 'manual' | 'remote'
}

export interface LocalDirectoryOption {
  projectName: string
  directory: Directory
}

export function normalizeGitRemote(raw: string): string {
  const cleaned = raw.trim().replace(/\/+$/, '').replace(/\.git$/i, '')
  if (!cleaned) return ''
  const scp = cleaned.match(/^(?:[^@\s/:]+@)?([^:/\s]+):([^/].*)$/)
  if (scp && !cleaned.includes('://')) {
    return `${scp[1].toLowerCase()}/${scp[2].replace(/^\/+/, '').toLowerCase()}`
  }
  try {
    const parsed = new URL(cleaned)
    const path = parsed.pathname.replace(/\/+$/, '').toLowerCase()
    return `${parsed.hostname.toLowerCase()}${path}`
  } catch {
    return cleaned.toLowerCase()
  }
}

function readManualBindMap(): Record<string, number> {
  if (typeof window === 'undefined') return {}
  try {
    const raw = window.localStorage.getItem(CLOUD_DIR_BIND_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as Record<string, unknown>
    const result: Record<string, number> = {}
    for (const [k, v] of Object.entries(parsed)) {
      const id = Number(v)
      if (id > 0) result[k] = id
    }
    return result
  } catch {
    return {}
  }
}

function writeManualBindMap(map: Record<string, number>): void {
  if (typeof window === 'undefined') return
  window.localStorage.setItem(CLOUD_DIR_BIND_KEY, JSON.stringify(map))
}

function bindKey(teamId: number, cloudProjectId: number): string {
  return [scopeKey(), 'personal', teamId, cloudProjectId].join(':')
}

export function getManualCloudBinding(teamId: number, cloudProjectId: number): number {
  return readManualBindMap()[bindKey(teamId, cloudProjectId)] ?? 0
}

export function setManualCloudBinding(teamId: number, cloudProjectId: number, directoryId: number): void {
  const map = readManualBindMap()
  if (directoryId > 0) map[bindKey(teamId, cloudProjectId)] = directoryId
  else delete map[bindKey(teamId, cloudProjectId)]
  writeManualBindMap(map)
}

export function clearManualCloudBinding(teamId: number, cloudProjectId: number): void {
  setManualCloudBinding(teamId, cloudProjectId, 0)
}

export function matchLocalDirectory(
  canonicalRemote: string,
  localDirs: Directory[],
  manualDirectoryId = 0,
): CloudLocalBinding | null {
  if (manualDirectoryId > 0) {
    const manual = localDirs.find(d => d.id === manualDirectoryId)
    if (manual) return { directory: manual, source: 'manual' }
  }
  const normalizedTarget = normalizeGitRemote(canonicalRemote)
  if (!normalizedTarget) return null
  const matched = localDirs.find(d => normalizeGitRemote(d.remote) === normalizedTarget)
  return matched ? { directory: matched, source: 'remote' } : null
}

export async function resolveCloudLocalBindings(
  teamId: number,
  projects: Array<{ id: number, canonicalRemote: string }>,
): Promise<Map<number, CloudLocalBinding>> {
  const result = new Map<number, CloudLocalBinding>()
  if (!isDesktopRuntime() || !projects.length) return result
  try {
    await Desk.selectSpace(1)
    const localWorkspace = await Desk.workspace()
    const localDirs = localWorkspace.projects.flatMap(p => p.directories)
    if (!localDirs.length) return result
    const manualMap = readManualBindMap()
    for (const proj of projects) {
      const manualId = manualMap[bindKey(teamId, proj.id)] ?? 0
      const matched = matchLocalDirectory(proj.canonicalRemote, localDirs, manualId)
      if (matched) result.set(proj.id, matched)
    }
  } catch {
    return result
  }
  return result
}

export async function listLocalDirectoriesForBinding(): Promise<LocalDirectoryOption[]> {
  if (!isDesktopRuntime()) return []
  try {
    await Desk.selectSpace(1)
    const localWorkspace = await Desk.workspace()
    return localWorkspace.projects.flatMap(project =>
      project.directories.map(directory => ({ projectName: project.name, directory })),
    )
  } catch {
    return []
  }
}
