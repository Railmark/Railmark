'use client'

import type { ProjectLink, SaveRequirementInput } from '../mygo'
import type { RequirementMetaInput } from '../mygo-tracker'
import { command } from './planning-rpc'
import { commitAndLoad } from './workspace-loader'

export { loadCloudWorkspace } from './workspace-loader'
export {
  deleteCloudVersion,
  pinCloudVersion,
  reorderCloudVersions,
  saveCloudVersion,
  updateCloudVersionHealth,
} from './workspace-version-repository'

function dedupeProjectLinks(links: ProjectLink[]): ProjectLink[] {
  const seen = new Set<string>()
  const result: ProjectLink[] = []
  for (const link of links) {
    if (link.projectId <= 0) continue
    const group = link.group || 'frontend'
    const key = `${link.projectId}:${group}`
    if (seen.has(key)) continue
    seen.add(key)
    result.push({ ...link, group })
  }
  return result
}

export function saveCloudRequirement(teamId: number, input: SaveRequirementInput, assigneeActorId: number | null = null) {
  const projects = dedupeProjectLinks(input.projects).map(({ projectId, group, state, branch, baseBranch, pushTarget }) => ({
    projectId,
    group,
    state,
    branch,
    baseBranch,
    pushTarget,
  }))
  const {
    id,
    versionId,
    parentId,
    title,
    category,
    direction,
    businessLineId,
    state,
    priority,
    assignee,
    labels,
    squadId,
    workflowId,
    background,
    implementation,
    scope,
    acceptance,
    sourceUrl,
    productActorId,
    engineerId,
    plannedDate,
    revision,
  } = input
  return command(teamId, {
    kind: 'issue',
    input: {
      id,
      versionId,
      parentId,
      title,
      category,
      direction,
      businessLineId,
      state,
      priority,
      assignee,
      assigneeActorId,
      labels,
      squadId,
      workflowId,
      background,
      implementation,
      scope,
      acceptance,
      sourceUrl,
      productActorId,
      engineerId,
      plannedDate,
      revision,
      projects,
    },
  })
}
export const updateCloudRequirementState = (teamId: number, id: number, state: string) =>
  commitAndLoad(teamId, { kind: 'state', input: { id, state } })
export const moveCloudRequirementState = (teamId: number, id: number, state: string, sortOrder: number) =>
  commitAndLoad(teamId, { kind: 'state', input: { id, state, sortOrder } })
export const updateCloudRequirementMeta = (
  teamId: number,
  id: number,
  input: RequirementMetaInput,
  assigneeActorId: number | null = null,
) => commitAndLoad(teamId, { kind: 'meta', input: { ...input, id, assigneeActorId } })
export const quickCreateCloudSubIssue = (
  teamId: number,
  parentId: number,
  title: string,
  priority: string,
  assignee: string,
  assigneeActorId: number | null = null,
) => commitAndLoad(teamId, { kind: 'child', input: { parentId, title, priority, assignee, assigneeActorId } })
export const deleteCloudRequirement = (teamId: number, id: number, logs: number, deliveries: number, revision?: number) =>
  command(teamId, { kind: 'deleteIssue', input: { id, logs, deliveries, revision } })
export const updateCloudDeliveryField = (
  teamId: number,
  id: number,
  projectId: number,
  group: string,
  field: 'state' | 'branch',
  value: string,
) => commitAndLoad(teamId, { kind: 'delivery', input: { id, projectId, group, [field]: value } })
