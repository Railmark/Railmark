import type { GitBranch, GitHistory, GitSnapshot } from '../../../lib/mygo'
import type { GitCommitGroup } from './git-commits'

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
    groups.push({
      title: `${branchLabel} 相对 ${base} 的提交`,
      head: branch ? history?.history?.head : snapshot.head,
      exclude: branch ? comparison?.base : snapshot.releaseBase,
      commits: error ? undefined : branch ? comparison?.commits : snapshot.releaseCommits,
      more: branch ? comparison?.more : snapshot.moreRelease,
      error, empty: '当前查看的分支没有额外提交',
    })
  }
  if (branch) {
    groups.push({
      title: branch.ref === boundRef ? `需求绑定分支 · ${branch.name}` : `正在查看 · ${branch.name}`,
      head: history?.history?.head, commits: history?.history?.commits, more: history?.history?.more, error: history?.error,
    })
  } else if (snapshot) {
    groups.push({
      title: `当前检出 · ${branchLabel}`, head: snapshot.head,
      commits: snapshot.commits, more: snapshot.moreCommits, error: snapshot.historyIssue,
    })
  }
  return groups
}
