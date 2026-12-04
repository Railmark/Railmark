import type { Project } from './mygo'

// 把某个目录分组内的项目挪到目标项目前/后，其他项目在整张列表里的位置不变。
// 返回全部项目 id 的新顺序，交给 Tracker.reorderProjects 保存。
export function reorderWithinGroup(projects: Project[], groupIds: number[], movedIds: number[], target?: {
  id: number, position: 'before' | 'after',
}): number[] {
  const inGroup = new Set(groupIds)
  const moved = movedIds.filter(id => inGroup.has(id) && id !== target?.id)
  if (!moved.length) return projects.map(project => project.id)
  const group = projects.filter(project => inGroup.has(project.id)).map(project => project.id)
  const movedSet = new Set(moved)
  const rest = group.filter(id => !movedSet.has(id))
  let index = rest.length
  if (target) {
    const at = rest.indexOf(target.id)
    if (at >= 0) index = target.position === 'after' ? at + 1 : at
  }
  const nextGroup = [...rest.slice(0, index), ...moved, ...rest.slice(index)]
  let cursor = 0
  return projects.map(project => inGroup.has(project.id) ? nextGroup[cursor++] : project.id)
}

// 与 store 的 reload 一致：当前版本仍存在就用它，否则用上次打开的版本，再否则用列表第一个。0 表示没有版本。
export function currentVersionId(data: { versions: { id: number }[], lastVersionId: number } | null, versionId: number): number {
  if (!data) return 0
  if (data.versions.some(item => item.id === versionId)) return versionId
  if (data.versions.some(item => item.id === data.lastVersionId)) return data.lastVersionId
  return data.versions[0]?.id ?? 0
}
