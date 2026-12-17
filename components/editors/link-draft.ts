import type { Delivery, DirectoryPreview, ProjectLink } from '../../lib/mygo'
import type { Group } from '../../lib/types'

export function linkKey(target: { directoryId: number, projectId: number, path: string }): string {
  if (target.directoryId > 0) return `directory:${target.directoryId}`
  return target.projectId ? `project:${target.projectId}` : `path:${target.path}`
}

export interface LinkDraft extends ProjectLink {
  draftId: string
  currentBranch: string
  branchPrefix?: string
}

export function fromDelivery(delivery: Delivery, branchPrefix = ''): LinkDraft {
  return {
    directoryId: delivery.directoryId,
    projectId: delivery.projectId,
    projectName: delivery.projectName,
    path: delivery.path,
    group: delivery.group,
    state: delivery.state,
    branch: delivery.branch,
    baseBranch: delivery.baseBranch,
    pushTarget: delivery.pushTarget,
    draftId: `${delivery.group}:${linkKey(delivery)}`,
    currentBranch: '',
    branchPrefix,
  }
}

export function fromPreview(preview: DirectoryPreview, group: Group, defaultBaseBranch = '', branchPrefix = ''): LinkDraft {
  return {
    directoryId: preview.directoryId,
    projectId: preview.projectId,
    projectName: preview.name,
    path: preview.path,
    group,
    state: 'todo',
    branch: '',
    baseBranch: defaultBaseBranch,
    pushTarget: '',
    draftId: `${group}:${linkKey(preview)}`,
    currentBranch: preview.branch,
    branchPrefix,
  }
}
