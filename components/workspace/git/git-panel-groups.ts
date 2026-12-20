import { t } from '../../../lib/i18n'
import type { GitBranch, GitHistory, GitSnapshot } from '../../../lib/mygo-git'
import type { GitCommitGroup } from './git-commits'

function stripBranchPrefix(value: string): string {
  return value.trim().replace(/^refs\/heads\//, '').replace(/^refs\/remotes\//, '').replace(/^origin\//, '')
}

export function resolveMergeTarget(snapshot?: GitSnapshot, deliveryBase = '', projectBase = ''): GitBranch | undefined {
  if (!snapshot) return undefined
  const currentRef = snapshot.branch ? `refs/heads/${snapshot.branch}` : ''
  const seen = new Set<string>()
  const candidates = [deliveryBase, projectBase, 'main', 'master']
    .map(stripBranchPrefix)
    .filter(name => {
      if (!name || seen.has(name)) return false
      seen.add(name)
      return true
    })

  for (const name of candidates) {
    const remote = snapshot.branches.find(item => item.remote && item.ref === `refs/remotes/origin/${name}`)
    if (remote) return remote
    const local = snapshot.branches.find(item => !item.remote && item.ref === `refs/heads/${name}` && item.ref !== currentRef)
    if (local) return local
  }
  return undefined
}

export function resolveUpstreamBranch(snapshot?: GitSnapshot): GitBranch | undefined {
  if (!snapshot?.upstream) return undefined
  return snapshot.branches.find(item =>
    item.remote && (item.name === snapshot.upstream || item.ref === `refs/remotes/${snapshot.upstream}`))
}

// Git 面板中间栏要显示的提交分组：相对目标合入分支的提交，以及正在查看或当前检出分支的提交。
export function gitCommitGroups({ snapshot, base, branch, history, boundRef, branchLabel }: {
  snapshot?: GitSnapshot
  base: string
  branch?: GitBranch
  history?: { history?: GitHistory, error?: string }
  boundRef?: string
  branchLabel: string
}): GitCommitGroup[] {
  const groups: GitCommitGroup[] = []
  const comparison = history?.history?.comparison
  if (snapshot && base && (!branch || !history?.error)) {
    const error = branch ? comparison?.issue : snapshot.baseIssue
    const baseLabel = (branch ? comparison?.baseLabel : undefined) || base
    const sameAsBase = stripBranchPrefix(branchLabel) === stripBranchPrefix(baseLabel)
    if (!sameAsBase || error) {
      groups.push({
        title: t('{0} 相对 {1} 的提交', branchLabel, baseLabel),
        head: branch ? history?.history?.head : snapshot.head,
        exclude: branch ? comparison?.base : snapshot.releaseBase,
        commits: error ? undefined : branch ? comparison?.commits : snapshot.releaseCommits,
        more: branch ? comparison?.more : snapshot.moreRelease,
        error, empty: t('当前查看的分支没有额外提交'),
      })
    }
  }
  if (branch) {
    groups.push({
      title: branch.ref === boundRef ? t('需求绑定分支 · {0}', branch.name) : t('正在查看 · {0}', branch.name),
      head: history?.history?.head, commits: history?.history?.commits, more: history?.history?.more, error: history?.error,
    })
  } else if (snapshot) {
    groups.push({
      title: t('当前检出 · {0}', branchLabel), head: snapshot.head,
      commits: snapshot.commits, more: snapshot.moreCommits, error: snapshot.historyIssue,
    })
  }
  return groups
}
