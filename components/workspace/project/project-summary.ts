import { t } from '@/lib/i18n'
import type { Project, Requirement, Version } from '@/lib/mygo'
import { matchesQuery } from '@/lib/workspace-data'

const groupNames: Record<string, string> = { get frontend() { return t('前端') }, get backend() { return t('后端') }, get docs() { return t('文档') } }
export const projectGroup = (value: string) => groupNames[value] ?? (value || t('未分组'))

export function summarizeProjects(projects: Project[], requirements: Requirement[], versions: Version[]) {
  const active = new Set(versions.filter(v => v.state === 'open').map(v => v.id))
  const summaries = new Map(projects.map(p => [p.id, { versions: new Set<number>(), missing: false }]))
  for (const req of requirements) {
    if (req.parentId || !active.has(req.versionId)) continue
    for (const link of req.projects) {
      const summary = summaries.get(link.projectId)
      if (!summary) continue
      summary.versions.add(req.versionId)
      if (req.state !== 'done' && req.state !== 'canceled' && !link.branch.trim()) summary.missing = true
    }
  }
  return summaries
}

export type ProjectSummaries = ReturnType<typeof summarizeProjects>
export const projectFilters = { get all() { return t('全部项目') }, get active() { return t('参与活跃版本') }, get missing() { return t('待绑定分支') }, get unverified() { return t('待配置校验') } }
export type ProjectFilter = keyof typeof projectFilters

export function matchesProject(p: Project, stats: ProjectSummaries, filter: ProjectFilter, query = '') {
  const summary = stats.get(p.id)
  if (filter === 'active' && !summary?.versions.size) return false
  if (filter === 'missing' && !summary?.missing) return false
  if (filter === 'unverified' && p.verifyCommand.trim()) return false
  return matchesQuery(query, p.name, p.verifyCommand, p.defaultBaseBranch, ...p.directories.flatMap(dir => [dir.path, dir.remote]))
}
