import { t } from '../i18n'
import { displayRemote } from './git-remote'
import type { Delivery, LogEntry, Project, Requirement, Version, Workspace } from '../mygo'
import type { CloudLocalBinding, Resolution } from './git-resolution'

import { scopeKey } from './scope'
const WEB_PREFS_KEY = 'railmark.web_prefs.v1'

export interface WebWorkspacePrefs {
  lastVersionId: number
  projectGrouping: boolean
  versionSortMode: string
}

const DEFAULT_PREFS: WebWorkspacePrefs = {
  lastVersionId: 0,
  projectGrouping: false,
  versionSortMode: 'manual',
}

export function readWebPrefs(): WebWorkspacePrefs {
  if (typeof window === 'undefined') return DEFAULT_PREFS
  try {
    const raw = window.localStorage.getItem(WEB_PREFS_KEY + scopeKey())
    if (!raw) return DEFAULT_PREFS
    const parsed = JSON.parse(raw) as Partial<WebWorkspacePrefs>
    return {
      lastVersionId: Number(parsed.lastVersionId) || 0,
      projectGrouping: Boolean(parsed.projectGrouping),
      versionSortMode: typeof parsed.versionSortMode === 'string' && parsed.versionSortMode ? parsed.versionSortMode : 'manual',
    }
  } catch {
    return DEFAULT_PREFS
  }
}

export function updateWebPrefs(patch: Partial<WebWorkspacePrefs>): void {
  if (typeof window === 'undefined') return
  const next = { ...readWebPrefs(), ...patch }
  window.localStorage.setItem(WEB_PREFS_KEY + scopeKey(), JSON.stringify(next))
}

export function mapCloudVersion(row: Record<string, unknown>): Version {
  return {
    id: Number(row.id),
    name: String(row.name ?? ''),
    state: String(row.state ?? 'open'),
    ownerId: Number(row.owner_id ?? 0),
    revision: Number(row.revision ?? 0),
    startDate: String(row.start_date ?? ''),
    releaseDate: String(row.release_date ?? ''),
    description: String(row.description ?? ''),
    sortOrder: Number(row.sort_order ?? 0),
    pinned: Boolean(row.pinned),
    health: String(row.health ?? 'on_track'),
  }
}

export function mapCloudProject(row: Record<string, unknown>, binding?: CloudLocalBinding, resolution?:Resolution): Project {
  const id = Number(row.id)
  const remote = displayRemote(String(row.canonical_remote ?? ''))
  return {
    id,
    name: String(row.name ?? ''),
    sortOrder: Number(row.sort_order ?? 0),
    canonicalRemote:remote,gitBinding:resolution,
    defaultGroup: String(row.default_group ?? ''),
    defaultBaseBranch: String(row.default_base_branch ?? ''),
    branchPrefix: String(row.branch_prefix ?? ''),
    verifyCommand: String(row.verify_command ?? ''),
    directories: [{
      id: binding ? binding.directory.id : 0,
      projectId: id,
      path: binding ? binding.directory.path : (remote || t('云端仓库')),
      remote: binding?.directory.remote || remote,
    }],
  }
}

export function mapCloudDelivery(
  row: Record<string, unknown>,
  projectById: Map<number, Project>,
): Delivery {
  const projectId = Number(row.project_id)
  const project = projectById.get(projectId)
  const dir = project?.directories[0]
  return {
    directoryId: dir?.id ?? 0,
    bindingState: project?.gitBinding?.state,
    projectId,
    projectName: project?.name ?? t('项目 #{0}', projectId),
    path: dir?.path || t('云端仓库'),
    group: String(row.group_name ?? 'frontend'),
    state: String(row.state ?? 'todo'),
    branch: String(row.branch ?? ''),
    baseBranch: String(row.base_branch ?? ''),
    pushTarget: String(row.push_target ?? ''),
    conflicts: [],
  }
}

export function mapCloudRequirement(
  row: Record<string, unknown>,
  deliveries: Delivery[],
  latestLog = '',
): Requirement {
  const rawLabels = Array.isArray(row.labels) ? row.labels.map(String) : []
  return {
    id: Number(row.id),
    versionId: Number(row.version_id ?? 0),
    businessLineId: Number(row.business_line_id ?? 0),
    assigneeActorId: Number(row.assignee_actor_id ?? 0),
    productActorId: Number(row.product_actor_id ?? 0),
    engineerId: Number(row.engineer_id ?? 0),
    plannedDate: String(row.planned_date ?? ''),
    plannedStartTime: String(row.planned_start_time ?? ''),
    plannedEndTime: String(row.planned_end_time ?? ''),
    revision: Number(row.revision ?? 0),
    key: String(row.issue_key || `RM-${row.id}`),
    parentId: row.parent_id ? Number(row.parent_id) : 0,
    title: String(row.title ?? ''),
    category: String(row.category ?? ''),
    direction: String(row.direction ?? ''),
    state: String(row.state ?? 'todo'),
    priority: String(row.priority ?? 'none'),
    assignee: String(row.assignee ?? ''),
    labels: rawLabels,
    sortOrder: Number(row.sort_order ?? 0),
    squadId: row.squad_id ? Number(row.squad_id) : 0,
    workflowId: row.workflow_id ? Number(row.workflow_id) : 0,
    background: String(row.background ?? ''),
    implementation: String(row.implementation ?? ''),
    scope: String(row.scope ?? ''),
    acceptance: String(row.acceptance ?? ''),
    ...(row.body_document ? { bodyDocument: String(row.body_document) } : {}),
    sourceUrl: String(row.source_url ?? ''),
    updatedAt: String(row.updated_at ?? ''),
    latestLog: String(row.latest_log ?? latestLog ?? ''),
    projects: deliveries,
  }
}

declare module '../mygo' { interface LogEntry { actorId?: number } }
export function mapCloudLog(row: Record<string, unknown>): LogEntry {
  return {
    id: Number(row.id),
    ...(row.actor_id ? {actorId:Number(row.actor_id)} : {}),
    kind: String(row.kind ?? 'note'),
    text: String(row.text ?? ''),
    createdAt: String(row.created_at ?? ''),
  }
}

export function buildCloudWorkspace(
  versions: Version[],
  projects: Project[],
  requirements: Requirement[],
): Workspace {
  const prefs = readWebPrefs()
  const hasLast = versions.some(v => v.id === prefs.lastVersionId)
  return {
    versions,
    projects,
    requirements,
    lastVersionId: hasLast ? prefs.lastVersionId : (versions[0]?.id ?? 0),
    projectGrouping: prefs.projectGrouping,
    versionSortMode: prefs.versionSortMode,
  }
}
