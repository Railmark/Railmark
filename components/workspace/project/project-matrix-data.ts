import { t } from '../../../lib/i18n'
import type { Project, Requirement, Version } from '../../../lib/mygo'
import { isVersionSortMode, versionsInState } from '../../../lib/version-order'
import { topLevelRequirements } from '../../../lib/workspace-data'
import { dateLabel, summarize } from '../dashboard/dashboard-data'

export function matrixSchedule(version: Version) {
  const date = dateLabel(version.releaseDate)
  if (version.health === 'off_track') return (version.releaseDate ? t('原定 ') + date : date) + t(' · 延期')
  return version.releaseDate ? t('计划发布 ') + date : date
}

function summarizeCell(projectId: number, version: Version, items: Requirement[]) {
  const { done, total, pending } = summarize(version, items)
  const missing = pending.filter(item =>
    item.projects.some(link => link.projectId === projectId && !link.branch.trim()))
  return { version, done, total, pending, missing }
}

export type MatrixCell = ReturnType<typeof summarizeCell>

export function projectMatrixData(projects: Project[], versions: Version[], requirements: Requirement[], sortMode: string) {
  const columns = versionsInState(versions, 'open', isVersionSortMode(sortMode) ? sortMode : 'custom')
  const rows = new Map(projects.map(project => [project.id, new Map<number, MatrixCell>()]))
  const byVersion = Map.groupBy(topLevelRequirements(requirements), item => item.versionId)
  for (const version of columns) {
    const groups = new Map<number, Requirement[]>()
    for (const item of byVersion.get(version.id) ?? []) {
      // One requirement can have several deliveries in the same project.
      for (const id of new Set(item.projects.map(link => link.projectId))) {
        if (!rows.has(id)) continue
        if (!groups.has(id)) groups.set(id, [])
        groups.get(id)!.push(item)
      }
    }
    for (const [id, items] of groups) rows.get(id)!.set(version.id, summarizeCell(id, version, items))
  }
  return { columns, rows }
}

export function selectedCell(rows: Map<number, Map<number, MatrixCell>>, projectId: number, versionId?: number) {
  const row = rows.get(projectId)
  return (versionId ? row?.get(versionId) : undefined) ?? row?.values().next().value
}
