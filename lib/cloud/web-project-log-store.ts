import { t } from '../i18n'
import { sharedRemote } from './git-remote'
import type { LogEntry, Workspace } from '../mygo'
import type { ProjectSettingsInput } from '../mygo-tracker'
import { readWebSnapshot, writeWebSnapshot } from './web-workspace-store'
import type { CreateCloudProjectInput } from './workspace-project-repository'

export function createWebProject(input: CreateCloudProjectInput): number {
  const snap = readWebSnapshot()
  const cleanName = input.name.trim()
  if (!cleanName) throw new Error(t('请输入项目显示名'))
  const id = snap.nextId++
  const remote = sharedRemote(input.remote)
  snap.projects.push({
    id,
    name: cleanName,
    sortOrder: snap.projects.length + 1,
    defaultGroup: input.defaultGroup ?? '',
    defaultBaseBranch: input.defaultBaseBranch ?? '',
    branchPrefix: input.branchPrefix ?? '',
    verifyCommand: input.verifyCommand ?? '',
    directories: [{ id: 0, projectId: id, path: remote || t('云端仓库'), remote }],
  })
  writeWebSnapshot(snap)
  return id
}

export function saveWebProjectSettings(id: number, input: ProjectSettingsInput): void {
  const snap = readWebSnapshot()
  const cleanName = input.name.trim()
  if (!cleanName) throw new Error(t('请输入项目显示名'))
  snap.projects = snap.projects.map(p => p.id === id ? {
    ...p,
    name: cleanName,
    defaultGroup: input.defaultGroup ?? '',
    defaultBaseBranch: input.defaultBaseBranch ?? '',
    branchPrefix: input.branchPrefix ?? '',
    verifyCommand: input.verifyCommand ?? '',
  } : p)
  writeWebSnapshot(snap)
}

export function reorderWebProjects(ids: number[]): Workspace {
  const snap = readWebSnapshot()
  const existing = new Set(snap.projects.map(p => p.id))
  const unique = new Set(ids)
  if (ids.length !== snap.projects.length || unique.size !== ids.length || ids.some(id => !existing.has(id))) {
    throw new Error(t('项目列表已变化'))
  }
  const order = new Map(ids.map((id, idx) => [id, idx + 1]))
  snap.projects = snap.projects.map(p => ({ ...p, sortOrder: order.get(p.id) ?? p.sortOrder }))
    .sort((a, b) => a.sortOrder - b.sortOrder)
  return writeWebSnapshot(snap)
}

export function removeWebProject(id: number): Workspace {
  const snap = readWebSnapshot()
  if (snap.requirements.some(r => r.projects.some(d => d.projectId === id))) {
    throw new Error(t('仍有需求在用，不能移除'))
  }
  snap.projects = snap.projects.filter(p => p.id !== id)
  return writeWebSnapshot(snap)
}

export function loadWebLogs(requirementId: number): LogEntry[] {
  return readWebSnapshot().logs[requirementId] ?? []
}

export function addWebNote(requirementId: number, text: string): void {
  const snap = readWebSnapshot()
  const now = new Date().toISOString()
  const id = snap.nextId++
  const existing = snap.logs[requirementId] ?? []
  snap.logs[requirementId] = [{ id, kind: 'note', text, createdAt: now }, ...existing]
  snap.requirements = snap.requirements.map(r => r.id === requirementId
    ? { ...r, latestLog: text, updatedAt: now }
    : r)
  writeWebSnapshot(snap)
}
