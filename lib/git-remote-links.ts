import { remoteWebPath } from './cloud/git-remote'
import { mergeBaseName } from './git-push'

export interface RemoteCompareLink {
  hostLabel: string
  url: string
}

function encodeBranchPath(branch: string): string {
  return branch.split('/').map(encodeURIComponent).join('/')
}

export function buildCompareUrl(remote: string, baseBranch: string, headBranch: string): RemoteCompareLink | null {
  const repo = remoteWebPath(remote)
  if (!repo || !repo.repoPath.includes('/') || repo.repoPath.includes('//')) return null
  const base = mergeBaseName(baseBranch)
  // The source is the verified, already-resolved published name.
  const head = headBranch
  if ([base,head].some(b => !b || b.includes('..') || /[\x00-\x20\\?#:*]/.test(b) ||
    b.split('/').some(part => !part || part === '.')) || base === head) return null

  const { host, repoPath } = repo
  if (host === 'github.com') {
    return {
      hostLabel: 'GitHub PR',
      url: `https://github.com/${repoPath}/compare/${encodeBranchPath(base)}...${encodeBranchPath(head)}?expand=1`,
    }
  }
  if (host === 'gitee.com') {
    return {
      hostLabel: 'Gitee PR',
      url: `https://gitee.com/${repoPath}/compare/${encodeBranchPath(base)}...${encodeBranchPath(head)}`,
    }
  }
  if (/(^|[.-])gitlab([.:-]|$)/.test(host)) {
    const query = `merge_request[source_branch]=${encodeURIComponent(head)}&merge_request[target_branch]=${encodeURIComponent(base)}`
    return {
      hostLabel: 'GitLab MR',
      url: `https://${host}/${repoPath}/-/merge_requests/new?${query}`,
    }
  }
  return null
}
