import { loadDeliveryGit, unmergedDeliveries } from './delivery-git'
import { beginGitCheck, publishGitChecks } from './git-checks'
import { Desk } from './mygo'
import type { Requirement } from './mygo'
import { readableError } from './utils'
import { isLocalGitAvailable } from './workspace-adapter'
import { deliveryIssues } from './workspace-data'

export interface ReleaseFacts {
  unfinished: number
  gitIssues: number
  unmerged: number
  doneButUndelivered: number
  gitError: string
  // 参与计算的目录里最早的一次 git fetch 时间；有目录从没拉取过时 neverFetched 为 true。
  fetchedAt: string
  neverFetched: boolean
}

// 发布前核对：Git 数字只读本地已有记录（git status 和远程跟踪分支），不访问远端。
export async function checkRelease(versionId: number, requirements: Requirement[]): Promise<ReleaseFacts> {
  const facts: ReleaseFacts = {
    unfinished: requirements.filter(item => item.state !== 'done').length,
    doneButUndelivered: requirements.filter(item => item.state === 'done' && item.projects.some(link => link.state !== 'done')).length,
    gitIssues: 0, unmerged: 0, gitError: '', fetchedAt: '', neverFetched: false,
  }
  if (!isLocalGitAvailable() || !requirements.some(item => item.projects.length)) return facts
  try {
    const order = beginGitCheck()
    const [snapshots, deliveries] = await Promise.all([Desk.gitOverview(versionId), loadDeliveryGit(versionId)])
    publishGitChecks(order, snapshots)
    const issueProjects = new Set<number>()
    for (const item of requirements) {
      for (const link of item.projects) {
        if (deliveryIssues(link, snapshots.find(value => value.directoryId === link.directoryId)).length) issueProjects.add(link.projectId)
      }
    }
    facts.gitIssues = issueProjects.size
    const unreadable = snapshots.filter(value => value.issue)
    if (unreadable.length) facts.gitError = `${unreadable.length} 个目录读取 Git 失败：${[...new Set(unreadable.map(value => value.issue))].join('；')}`
    facts.unmerged = unmergedDeliveries(deliveries)
    const readable = deliveries.filter(value => !value.issue || value.unmergedBase)
    facts.neverFetched = readable.some(value => !value.fetchedAt)
    facts.fetchedAt = readable.map(value => value.fetchedAt).filter(Boolean).sort()[0] ?? ''
    const failedDirectories = new Set(unreadable.map(value => value.directoryId))
    const failures = deliveries.filter(value => value.issue && !failedDirectories.has(value.directoryId))
    if (failures.length) {
      const directories = new Set(failures.map(value => value.directoryId))
      const reasons = new Set(failures.map(value => value.issue))
      const message = `${directories.size} 个目录交付核对失败：${[...reasons].join('；')}`
      facts.gitError = [facts.gitError, message].filter(Boolean).join('；')
    }
  } catch (error) {
    facts.gitError = readableError(error)
  }
  return facts
}

export function needsReleaseConfirm(facts: ReleaseFacts): boolean {
  return Boolean(facts.unfinished || facts.gitIssues || facts.unmerged || facts.doneButUndelivered || facts.gitError)
}

const clock = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })
const dayClock = new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })

export function fetchedAtLabel(facts: ReleaseFacts): string {
  if (!facts.fetchedAt) return '按本地记录核对（尚未同步过远端）'
  const date = new Date(facts.fetchedAt)
  const today = date.toDateString() === new Date().toDateString()
  const time = (today ? clock : dayClock).format(date)
  return `上次同步：${time}${facts.neverFetched ? '（部分目录未同步）' : ''}`
}
