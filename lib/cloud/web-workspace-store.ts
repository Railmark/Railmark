import type {
  Delivery, LogEntry, Requirement, SaveRequirementInput, Version, VersionPlacement, Workspace,
} from '../mygo'
import type { ProjectSettingsInput, RequirementMetaInput } from '../mygo-tracker'
import type { CreateCloudProjectInput } from './workspace-project-repository'

const WEB_WORKSPACE_KEY = 'railmark.web_workspace.v1'

interface WebWorkspaceSnapshot extends Workspace {
  nextId: number
  logs: Record<number, LogEntry[]>
}

const DEFAULT_SNAPSHOT: WebWorkspaceSnapshot = {
  versions: [],
  requirements: [],
  projects: [],
  lastVersionId: 0,
  projectGrouping: false,
  versionSortMode: 'manual',
  nextId: 100,
  logs: {},
}

let memorySnapshot: WebWorkspaceSnapshot = structuredClone(DEFAULT_SNAPSHOT)

function readSnapshot(): WebWorkspaceSnapshot {
  if (typeof window === 'undefined') return structuredClone(memorySnapshot)
  try {
    const raw = window.localStorage.getItem(WEB_WORKSPACE_KEY)
    if (!raw) return structuredClone(DEFAULT_SNAPSHOT)
    const parsed = JSON.parse(raw) as Partial<WebWorkspaceSnapshot>
    return {
      ...DEFAULT_SNAPSHOT,
      ...parsed,
      versions: parsed.versions ?? [],
      requirements: parsed.requirements ?? [],
      projects: parsed.projects ?? [],
      logs: parsed.logs ?? {},
      nextId: Number(parsed.nextId) || 100,
    }
  } catch {
    return structuredClone(DEFAULT_SNAPSHOT)
  }
}

function writeSnapshot(snap: WebWorkspaceSnapshot): Workspace {
  memorySnapshot = structuredClone(snap)
  if (typeof window !== 'undefined') {
    window.localStorage.setItem(WEB_WORKSPACE_KEY, JSON.stringify(snap))
  }
  const { nextId: _n, logs: _l, ...workspace } = snap
  return workspace
}

export function loadWebWorkspace(): Workspace {
  return writeSnapshot(readSnapshot())
}

export function selectWebVersion(id: number): void {
  const snap = readSnapshot()
  snap.lastVersionId = id
  writeSnapshot(snap)
}

export function setWebProjectGrouping(enabled: boolean): void {
  const snap = readSnapshot()
  snap.projectGrouping = enabled
  writeSnapshot(snap)
}

export function setWebVersionSortMode(mode: string): void {
  const snap = readSnapshot()
  snap.versionSortMode = mode
  writeSnapshot(snap)
}

export function saveWebVersion(input: Version): number {
  const snap = readSnapshot()
  const cleanName = input.name.trim()
  if (!cleanName) throw new Error('请输入版本名称')
  if (input.id > 0) {
    snap.versions = snap.versions.map(v => v.id === input.id ? { ...input, name: cleanName } : v)
    writeSnapshot(snap)
    return input.id
  }
  const id = snap.nextId++
  snap.versions.push({ ...input, id, name: cleanName, sortOrder: snap.versions.length + 1 })
  snap.lastVersionId = id
  writeSnapshot(snap)
  return id
}

export function reorderWebVersions(placements: VersionPlacement[]): Workspace {
  const snap = readSnapshot()
  const order = new Map(placements.map((p, idx) => [p.id, { state: p.state, sortOrder: idx + 1 }]))
  snap.versions = snap.versions.map(v => {
    const next = order.get(v.id)
    return next ? { ...v, state: next.state, sortOrder: next.sortOrder } : v
  }).sort((a, b) => a.sortOrder - b.sortOrder)
  return writeSnapshot(snap)
}

export function pinWebVersion(id: number, pinned: boolean): Workspace {
  const snap = readSnapshot()
  snap.versions = snap.versions.map(v => v.id === id ? { ...v, pinned } : v)
  return writeSnapshot(snap)
}

export function updateWebVersionHealth(id: number, health: string): Workspace {
  const snap = readSnapshot()
  snap.versions = snap.versions.map(v => v.id === id ? { ...v, health } : v)
  return writeSnapshot(snap)
}

export function deleteWebVersion(id: number): Workspace {
  const snap = readSnapshot()
  const removedReqIds = new Set(snap.requirements.filter(r => r.versionId === id).map(r => r.id))
  snap.versions = snap.versions.filter(v => v.id !== id)
  snap.requirements = snap.requirements.filter(r => r.versionId !== id)
  for (const reqId of removedReqIds) delete snap.logs[reqId]
  if (snap.lastVersionId === id) snap.lastVersionId = snap.versions[0]?.id ?? 0
  return writeSnapshot(snap)
}

function buildWebDeliveries(snap: WebWorkspaceSnapshot, input: SaveRequirementInput): Delivery[] {
  return (input.projects ?? []).map(link => {
    const proj = snap.projects.find(p => p.id === link.projectId)
    return {
      directoryId: link.directoryId || link.projectId,
      projectId: link.projectId,
      projectName: link.projectName || proj?.name || `项目 #${link.projectId}`,
      path: link.path || '网页工作区',
      group: link.group || 'frontend',
      state: link.state || 'todo',
      branch: link.branch ?? '',
      baseBranch: link.baseBranch ?? '',
      pushTarget: link.pushTarget ?? '',
      conflicts: [],
    }
  })
}

export function saveWebRequirement(input: SaveRequirementInput): number {
  const snap = readSnapshot()
  const now = new Date().toISOString()
  const deliveries = buildWebDeliveries(snap, input)
  if (input.id > 0) {
    snap.requirements = snap.requirements.map(r => r.id === input.id
      ? { ...r, ...input, title: input.title.trim(), updatedAt: now, projects: deliveries }
      : r)
    writeSnapshot(snap)
    return input.id
  }
  const id = snap.nextId++
  snap.requirements.push({
    ...input,
    id,
    key: `RM-${id}`,
    title: input.title.trim(),
    sortOrder: snap.requirements.length + 1,
    updatedAt: now,
    latestLog: '',
    projects: deliveries,
  })
  writeSnapshot(snap)
  return id
}

function patchRequirement(id: number, patch: Partial<Requirement>): Workspace {
  const snap = readSnapshot()
  const now = new Date().toISOString()
  snap.requirements = snap.requirements.map(r => r.id === id ? { ...r, ...patch, updatedAt: now } : r)
  return writeSnapshot(snap)
}

export function updateWebRequirementState(id: number, state: string): Workspace {
  return patchRequirement(id, { state })
}

export function moveWebRequirementState(id: number, state: string, sortOrder: number): Workspace {
  return patchRequirement(id, { state, sortOrder })
}

export function updateWebRequirementMeta(id: number, input: RequirementMetaInput): Workspace {
  return patchRequirement(id, input)
}

export function quickCreateWebSubIssue(parentId: number, title: string, priority: string, assignee: string): Workspace {
  const snap = readSnapshot()
  const parent = snap.requirements.find(r => r.id === parentId)
  if (!parent) throw new Error('父需求不存在')
  const id = snap.nextId++
  const now = new Date().toISOString()
  snap.requirements.push({
    id, versionId: parent.versionId, key: `RM-${id}`, parentId, title: title.trim(), category: parent.category,
    direction: '', state: 'todo', priority: priority || 'none', assignee, labels: [],
    sortOrder: snap.requirements.length + 1, background: '', implementation: '', scope: '', acceptance: '',
    sourceUrl: '', updatedAt: now, latestLog: '', projects: [],
  })
  return writeSnapshot(snap)
}

export function deleteWebRequirement(id: number): Workspace {
  const snap = readSnapshot()
  snap.requirements = snap.requirements.filter(r => r.id !== id && r.parentId !== id)
  delete snap.logs[id]
  return writeSnapshot(snap)
}

export function updateWebDeliveryField(
  id: number, directoryId: number, group: string, field: 'state' | 'branch', value: string,
): Workspace {
  const snap = readSnapshot()
  snap.requirements = snap.requirements.map(r => r.id !== id ? r : {
    ...r,
    projects: r.projects.map(d => d.directoryId === directoryId && d.group === group
      ? { ...d, [field]: value }
      : d),
  })
  return writeSnapshot(snap)
}

export function createWebProject(input: CreateCloudProjectInput): number {
  const snap = readSnapshot()
  const cleanName = input.name.trim()
  if (!cleanName) throw new Error('请输入项目显示名')
  const id = snap.nextId++
  const remote = (input.remote ?? '').trim()
  snap.projects.push({
    id,
    name: cleanName,
    sortOrder: snap.projects.length + 1,
    defaultGroup: input.defaultGroup ?? '',
    defaultBaseBranch: input.defaultBaseBranch ?? '',
    branchPrefix: input.branchPrefix ?? '',
    verifyCommand: input.verifyCommand ?? '',
    directories: [{ id, projectId: id, path: remote || '云端仓库', remote }],
  })
  writeSnapshot(snap)
  return id
}

export function saveWebProjectSettings(id: number, input: ProjectSettingsInput): void {
  const snap = readSnapshot()
  const cleanName = input.name.trim()
  if (!cleanName) throw new Error('请输入项目显示名')
  snap.projects = snap.projects.map(p => p.id === id ? {
    ...p,
    name: cleanName,
    defaultGroup: input.defaultGroup ?? '',
    defaultBaseBranch: input.defaultBaseBranch ?? '',
    branchPrefix: input.branchPrefix ?? '',
    verifyCommand: input.verifyCommand ?? '',
  } : p)
  writeSnapshot(snap)
}

export function reorderWebProjects(ids: number[]): Workspace {
  const snap = readSnapshot()
  const order = new Map(ids.map((id, idx) => [id, idx + 1]))
  snap.projects = snap.projects.map(p => ({ ...p, sortOrder: order.get(p.id) ?? p.sortOrder }))
    .sort((a, b) => a.sortOrder - b.sortOrder)
  return writeSnapshot(snap)
}

export function removeWebProject(id: number): Workspace {
  const snap = readSnapshot()
  snap.projects = snap.projects.filter(p => p.id !== id)
  return writeSnapshot(snap)
}

export function loadWebLogs(requirementId: number): LogEntry[] {
  return readSnapshot().logs[requirementId] ?? []
}

export function addWebNote(requirementId: number, text: string): void {
  const snap = readSnapshot()
  const now = new Date().toISOString()
  const id = snap.nextId++
  const existing = snap.logs[requirementId] ?? []
  snap.logs[requirementId] = [{ id, kind: 'note', text, createdAt: now }, ...existing]
  snap.requirements = snap.requirements.map(r => r.id === requirementId
    ? { ...r, latestLog: text, updatedAt: now }
    : r)
  writeSnapshot(snap)
}
