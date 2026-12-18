import type { Delivery, Project, Requirement, Version } from '../../lib/mygo'

export function makeProject(id: number, name: string): Project {
  return {
    id,
    name,
    sortOrder: id,
    defaultGroup: 'frontend',
    defaultBaseBranch: 'main',
    branchPrefix: 'feat/',
    verifyCommand: '',
    directories: [{ id: id * 10, projectId: id, path: `/repo/${name}`, remote: 'origin' }],
  }
}

export function makeDelivery(projectId: number, projectName: string): Delivery {
  return {
    directoryId: projectId * 10,
    projectId,
    projectName,
    path: `/repo/${projectName}`,
    group: 'frontend',
    state: 'in_progress',
    branch: 'feat/ui',
    baseBranch: 'main',
    pushTarget: 'origin/feat/ui',
    conflicts: [],
  }
}

export function makeVersion(partial: Partial<Version> & { id: number, name: string }): Version {
  return {
    state: 'open',
    startDate: '',
    releaseDate: '2026-12-20',
    description: '',
    sortOrder: 0,
    pinned: false,
    health: 'on_track',
    ...partial,
  }
}

export function makeReq(partial: Partial<Requirement> & { id: number, versionId: number, title: string }): Requirement {
  return {
    key: `RM-${partial.id}`,
    parentId: 0,
    category: 'business',
    direction: 'up',
    state: 'todo',
    priority: 'medium',
    assignee: '',
    labels: [],
    sortOrder: partial.id,
    squadId: 0,
    workflowId: 0,
    background: '',
    implementation: '',
    scope: '',
    acceptance: '',
    sourceUrl: '',
    updatedAt: '',
    latestLog: '',
    projects: [],
    ...partial,
  }
}
