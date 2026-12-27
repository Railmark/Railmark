import { t } from '../i18n'
import { displayRemote } from './git-remote'
import { localRows } from '../discussion/types'
import { syncRoster, type Profiles } from '../planning/roster'
import { onWebReopen } from '../planning/handoff-ownership'
import { adjust, validateVersion } from '../planning/lifecycle'
import type {
  Delivery, LogEntry, Requirement, SaveRequirementInput, Version, Workspace,
} from '../mygo'

import { closeCanceled, activeRound } from '../planning/handoff'
import { prepare, check, change, validateIssue, open, admin } from '../planning/workspace'
import { useTeamStore } from './team-store'
import { scopeKey } from './scope'

const WEB_WORKSPACE_KEY = 'railmark.web_workspace.v1'

export interface WebWorkspaceSnapshot extends Workspace {
  profiles?: Profiles
  operations?: string[]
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

const memory = new Map<string, WebWorkspaceSnapshot>()
const key = () => WEB_WORKSPACE_KEY + ':' + scopeKey()

export function readWebSnapshot(): WebWorkspaceSnapshot {
  if (typeof window === 'undefined') return structuredClone(memory.get(key()) ?? DEFAULT_SNAPSHOT)
  const raw = window.localStorage.getItem(key()) ?? (useTeamStore.getState().activeTeamId === 1
    ? window.localStorage.getItem(WEB_WORKSPACE_KEY) : null)
  if (!raw) return structuredClone(DEFAULT_SNAPSHOT)
  const parsed = JSON.parse(raw) as Partial<WebWorkspaceSnapshot>
  // Legacy web snapshots used the raw URL for both the label and the delivery path.
  const safe=(path:string)=>path.includes('://')||path.includes('@') ? displayRemote(path)||t('云端仓库') : path
  for(const p of parsed.projects??[])for(const dir of p.directories??[]){
    dir.remote=displayRemote(dir.remote||'')
    dir.path=safe(dir.path||'')
  }
  for(const r of parsed.requirements??[])for(const link of r.projects??[])link.path=safe(link.path||'')
  return { ...structuredClone(DEFAULT_SNAPSHOT), ...parsed }
}

function workspace({ nextId: _n, logs: _l, ...data }: WebWorkspaceSnapshot): Workspace {
  return prepare(data)
}

export function writeWebSnapshot(snap: WebWorkspaceSnapshot): Workspace {
  closeCanceled(prepare(snap))
  if (typeof window === 'undefined') memory.set(key(), structuredClone(snap))
  else window.localStorage.setItem(key(), JSON.stringify(snap))
  return workspace(snap)
}

export function loadWebWorkspace(): Workspace {
  const snap = readWebSnapshot()
  syncRoster(snap.profiles)
  return workspace(snap)
}

export function selectWebVersion(id: number): void {
  const snap = readWebSnapshot()
  snap.lastVersionId = id
  writeWebSnapshot(snap)
}

export function setWebProjectGrouping(enabled: boolean): void {
  const snap = readWebSnapshot()
  snap.projectGrouping = enabled
  writeWebSnapshot(snap)
}

export function setWebVersionSortMode(mode: string): void {
  const snap = readWebSnapshot()
  snap.versionSortMode = mode
  writeWebSnapshot(snap)
}

export function saveWebVersion(input: Version): number {
  const snap = readWebSnapshot()
  admin()
  const p = prepare(snap).planning
  p.revision++
  if (!input.id) validateVersion(snap,input)
  const cleanName = input.name.trim()
  if (!cleanName) throw new Error(t('请输入版本名称'))
  if (input.id > 0) {
    const reopen = onWebReopen(prepare(snap))
    adjust(prepare(snap), {kind:'version',version:{...input,name:cleanName}})
    reopen()
    writeWebSnapshot(snap)
    return input.id
  }
  const id = snap.nextId++
  snap.versions.push({ ...input, id, revision:1, name: cleanName, sortOrder: snap.versions.length + 1 })
  snap.lastVersionId = id
  writeWebSnapshot(snap)
  return id
}

export function pinWebVersion(id: number, pinned: boolean, expectedRevision: number): Workspace {
  const snap = prepare(readWebSnapshot())
  admin()
  const target = open(snap, id)
  check(target.revision === expectedRevision, t('版本修订冲突'))
  snap.planning.revision++
  snap.versions = snap.versions.map(v => v.id === id ? { ...v, revision: (v.revision ?? 0) + 1, pinned } : v)
  return writeWebSnapshot(snap)
}

export function updateWebVersionHealth(id: number, health: string, expectedRevision: number): Workspace {
  const snap = prepare(readWebSnapshot())
  admin()
  const target = open(snap, id)
  check(target.revision === expectedRevision, t('版本修订冲突'))
  snap.planning.revision++
  snap.versions = snap.versions.map(v => v.id === id ? { ...v, revision: (v.revision ?? 0) + 1, health } : v)
  return writeWebSnapshot(snap)
}

export function deleteWebVersion(version: Version): Workspace {
  const snap = prepare(readWebSnapshot())
  admin()
  const p = snap.planning
  const target = open(snap, version.id)
  check(target.name === version.name, t('版本列表已变化'))
  check(target.revision === version.revision, t('版本修订冲突'))
  check(![...snap.requirements, ...p.goals, ...p.assignments].some(r => r.versionId === version.id), t('非空版本不能删除，请先移走需求、目标与人员'))
  snap.versions = snap.versions.filter(v => v.id !== version.id)
  p.revision++
  if (snap.lastVersionId === version.id) snap.lastVersionId = snap.versions[0]?.id ?? 0
  return writeWebSnapshot(snap)
}

function buildWebDeliveries(snap: WebWorkspaceSnapshot, input: SaveRequirementInput): Delivery[] {
  return (input.projects ?? []).map(link => {
    const proj = snap.projects.find(p => p.id === link.projectId)
    return {
      directoryId: link.directoryId || 0,
      projectId: link.projectId,
      projectName: link.projectName || proj?.name || t('项目 #{0}', link.projectId),
      path: link.path || t('网页工作区'),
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
  const snap = prepare(readWebSnapshot())
  const prev = snap.requirements.find(r => r.id === input.id)
  check(!input.id || prev, t('需求不存在'))
  check(!prev || input.revision === prev.revision, t('需求修订冲突，请刷新后核对更改'))
  const id = input.id || snap.nextId++
  const next: Requirement = {
    key: 'RM-' + id, latestLog: '', sortOrder: snap.requirements.length + 1, ...prev, ...input,
    bodyDocument: input.bodyDocument || prev?.bodyDocument,
    id, title: input.title.trim(), revision: (prev?.revision ?? 0) + 1,
    projects: buildWebDeliveries(snap, input), updatedAt: new Date().toISOString(),
  }
  if (prev?.state === 'canceled' || snap.requirements.some(p => p.id === next.parentId && p.state === 'canceled')) {
    check(prev && prev.background === next.background && prev.scope === next.scope && prev.acceptance === next.acceptance &&
      prev.implementation === next.implementation && prev.bodyDocument === next.bodyDocument, t('需求已取消'))
  }
  validateIssue(snap, next, prev)
  const pending = activeRound(snap.planning, id)
  if (pending) check(pending.productActorId === next.productActorId && pending.engineerId === next.engineerId, t('请从待确认事项转交'))
  if (prev) {
    const move = prev.versionId !== next.versionId || prev.businessLineId !== next.businessLineId
    Object.assign(prev, next)
    if (move) for (const child of snap.requirements.filter(r => r.parentId === id)) {
      change(snap, child, {versionId: next.versionId, direction: next.direction, businessLineId: next.businessLineId})
    }
  } else snap.requirements.push(next)
  snap.planning.revision++
  writeWebSnapshot(snap)
  return id
}

function patchRequirement(id: number, expectedRevision: number, patch: Partial<Requirement>): Workspace {
  const snap = prepare(readWebSnapshot())
  const r = snap.requirements.find(item => item.id === id)
  check(r, t('需求不存在'))
  check(r.revision === expectedRevision, t('需求修订冲突，请刷新后核对更改'))
  change(snap, r, patch)
  snap.planning.revision++
  return writeWebSnapshot(snap)
}

export function updateWebRequirementState(id: number, state: string, expectedRevision: number): Workspace {
  return patchRequirement(id, expectedRevision, { state })
}

export function moveWebRequirementState(id: number, state: string, sortOrder: number, expectedRevision: number): Workspace {
  return patchRequirement(id, expectedRevision, { state, sortOrder })
}

export function quickCreateWebSubIssue(
  parentId: number, title: string, priority: string, assignee: string, assigneeActorId: number | undefined, parentRevision: number,
): Workspace {
  const board = prepare(readWebSnapshot())
  const parent = board.requirements.find(r => r.id === parentId)
  check(parent, t('父需求不存在'))
  check(!parent.parentId, t('不支持二级子任务'))
  check(parent.state !== 'canceled', t('需求已取消'))
  check(parent.revision === parentRevision, t('需求修订冲突，请刷新后核对更改'))
  if (parent.versionId) open(board, parent.versionId)
  board.planning.revision++
  const id = board.nextId++
  const now = new Date().toISOString()
  board.requirements.push({
    id, versionId: parent.versionId, key: `RM-${id}`, parentId, title: title.trim(), category: parent.category,
    direction: parent.direction, businessLineId: parent.businessLineId, assigneeActorId, state: 'todo', priority: priority || 'none', assignee, labels: [],
    squadId: parent.squadId ?? 0, workflowId: parent.workflowId ?? 0, revision: 1,
    sortOrder: board.requirements.length + 1, background: '', implementation: '', scope: '', acceptance: '',
    sourceUrl: '', updatedAt: now, latestLog: '', projects: [],
  })
  validateIssue(board, board.requirements.at(-1)!)
  parent.revision = (parent.revision ?? 1) + 1
  parent.updatedAt = now
  return writeWebSnapshot(board)
}

export function deleteWebRequirement(id: number, logs: number, deliveries: number, revision: number): Workspace {
  const snap = prepare(readWebSnapshot())
  const p = snap.planning
  const removed = snap.requirements.filter(r => r.id === id || r.parentId === id)
  check(removed.length === 1 && removed[0].id === id, t('请先处理子任务'))
  check(removed[0].revision === revision, t('需求修订冲突，请刷新后核对更改'))
  check((snap.logs[id]?.length ?? 0) === logs && removed[0].projects.length === deliveries, t('需求已变化，请重新核对'))
  for (const item of removed) {
    if (item.versionId) open(snap, item.versionId)
    check(!p.handoffs.some(h => h.requirementId === item.id), t('有交接历史，请改为取消需求'))
    if (typeof window !== 'undefined') check(!localRows(id).length, t('有评论记录，请改为取消需求'))
    delete snap.logs[item.id]
  }
  p.revision++
  snap.requirements = snap.requirements.filter(r => r.id !== id && r.parentId !== id)
  delete snap.logs[id]
  return writeWebSnapshot(snap)
}

export function updateWebDeliveryField(
  id: number, projectId: number, directoryId: number, group: string, field: 'state' | 'branch', value: string, expectedRevision: number,
): Workspace {
  const snap = prepare(readWebSnapshot())
  const target = snap.requirements.find(r => r.id === id)
  check(target, t('需求不存在'))
  if (target.versionId) open(snap, target.versionId)
  check(target.revision === expectedRevision, t('需求修订冲突，请刷新后核对更改'))
  const matches = (d: Delivery) => (directoryId > 0 ? d.directoryId === directoryId : d.projectId === projectId) && d.group === group
  check(target.projects.some(matches), t('绑定已变化，请刷新'))
  snap.planning.revision++
  snap.requirements = snap.requirements.map(r => r.id !== id ? r : {
    ...r, revision: (r.revision ?? 0) + 1, updatedAt: new Date().toISOString(),
    projects: r.projects.map(d => matches(d) ? { ...d, [field]: value } : d),
  })
  return writeWebSnapshot(snap)
}
