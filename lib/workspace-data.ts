import { plannedTarget } from './git-push'
import { requirementCategoryLabel } from './constants'
import type { Delivery, Requirement, Version, Workspace } from './mygo'
import type { GitRequest, GitStatus } from './types'

const shortDate = new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric' })
const logDate = new Intl.DateTimeFormat('zh-CN', {
  month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
})

export function displayDate(value: string, format: 'short' | 'time' = 'short'): string {
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return ''
  return (format === 'short' ? shortDate : logDate).format(date)
}

export function versionDates(version: Version): string {
  if (version.startDate && version.releaseDate && version.startDate === version.releaseDate) {
    return version.startDate
  }
  return [version.startDate, version.releaseDate].filter(Boolean).join(' 至 ')
}

export function matchesQuery(query: string, ...values: string[]): boolean {
  const needle = query.trim().toLocaleLowerCase()
  return !needle || values.some(value => value.toLocaleLowerCase().includes(needle))
}

export function requirementMatches(requirement: Requirement, query: string): boolean {
  return matchesQuery(query, requirement.key, requirement.title, requirement.direction, requirement.assignee,
    ...requirement.labels, requirement.background, requirement.implementation,
    requirementCategoryLabel(requirement.category),
    ...requirement.projects.flatMap(d => [d.projectName, d.path, d.branch]))
}

export function buildSubIssueMap(requirements: Requirement[]): Map<number, Requirement[]> {
  const map = new Map<number, Requirement[]>()
  for (const item of requirements) {
    if (!item.parentId) continue
    const list = map.get(item.parentId)
    if (list) list.push(item)
    else map.set(item.parentId, [item])
  }
  return map
}

export function topLevelRequirements(requirements: Requirement[]): Requirement[] {
  return requirements.filter(item => !item.parentId)
}

export function pushTargetNeedsReview(delivery: Delivery, git?: GitStatus): boolean {
  return Boolean(delivery.pushTarget && git && !git.issue && !git.pushTarget)
}

export function localBranchName(value: string): string {
  return value.trim().replace(/^refs\/heads\//, '')
}

export function resolveGitRequest(data: Workspace | null, request?: GitRequest): GitRequest | undefined {
  if (!data || !request) return undefined
  if (request.requirementId !== undefined) {
    const delivery = data.requirements.find(item => item.id === request.requirementId)?.projects.find(item =>
      item.directoryId > 0 && item.directoryId === request.directoryId && item.path===request.path &&
      item.projectId===request.delivery?.projectId && item.group === request.delivery?.group)
    if (delivery) return { ...request, name: delivery.projectName, path: delivery.path, delivery }
    return undefined
  }

  const project = data.projects.find(item => (request.projectId===undefined||item.id===request.projectId) &&
    item.directories.some(dir => dir.id>0 && dir.id === request.directoryId && dir.path===request.path))
  const directory = project?.directories.find(item => item.id === request.directoryId)
  if (project && directory) return { ...request, name: project.name, path: directory.path }
  return undefined
}

// 需要处理的异常：计入异常数，按警告样式显示。
export function deliveryIssues(delivery: Delivery, git?: GitStatus): string[] {
  if (!git) return []
  if (git.issue) return [git.issue]
  const issues: string[] = []
  if (pushTargetNeedsReview(delivery, git)) {
    issues.push(`推送目标待确认，预期为 ${delivery.pushTarget}`)
  } else if (delivery.pushTarget && !plannedTarget(delivery.branch,delivery.pushTarget)) {
    issues.push('推送目标含歧义，请核对远端和分支名')
  } else if (delivery.pushTarget && git.pushTarget && 'origin/'+plannedTarget(delivery.branch,delivery.pushTarget) !== git.pushTarget) {
    issues.push(`默认推送目标为 ${git.pushTarget}，预期为 ${delivery.pushTarget}`)
  }
  if (git.conflicted) issues.push(`工作区有 ${git.conflicted} 个冲突项`)
  return issues
}

// 仅供参考的中性提示：分支同时被其他版本使用、本地检出和绑定分支不同，不计入异常数。
export function deliveryNotices(delivery: Delivery, git?: GitStatus): string[] {
  const notices: string[] = []
  if (delivery.conflicts.length) notices.push(`绑定分支 ${delivery.branch} 也关联到版本 ${delivery.conflicts.join('、')}`)
  if (git && !git.issue && delivery.branch && localBranchName(delivery.branch) !== git.branch) {
    notices.push(`本地检出 ${git.branch || '分离 HEAD'}，需求绑定 ${delivery.branch}`)
  }
  return notices
}
