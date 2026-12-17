import { displayRemote } from './cloud/git-remote'
import { localBranchName } from './workspace-data'

export interface RemoteCompareLink {
  hostLabel: string
  url: string
}

function parseRemoteRepo(remote: string): { host: string, repoPath: string } | null {
  const raw = displayRemote(remote).replace(/\/+$/, '')
  if (!raw) return null
  if (raw.includes('://')) {
    try {
      const parsed = new URL(raw)
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
      const repoPath = parsed.pathname.replace(/^\/+|\/+$/g, '').replace(/\.git$/i, '')
      if (!parsed.hostname || !repoPath.includes('/')) return null
      return { host: parsed.host.toLowerCase(), repoPath }
    } catch {
      return null
    }
  }
  const ssh = raw.match(/^(?:[^@]+@)?([^:/]+):(.+)$/)
  if (!ssh) return null
  const host = ssh[1].toLowerCase()
  const repoPath = ssh[2].replace(/^\/+|\/+$/g, '').replace(/\.git$/i, '')
  if (!host || !repoPath.includes('/')) return null
  return { host, repoPath }
}

function encodeBranchPath(branch: string): string {
  return branch.split('/').map(encodeURIComponent).join('/')
}

export function buildCompareUrl(remote: string, baseBranch: string, headBranch: string): RemoteCompareLink | null {
  const repo = parseRemoteRepo(remote)
  if (!repo) return null
  const base = localBranchName(baseBranch.replace(/^origin\//, ''))
  const head = localBranchName(headBranch)
  if (!base || !head || base === head) return null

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
  if (host === 'gitlab.com' || host.includes('gitlab')) {
    const query = `merge_request[source_branch]=${encodeURIComponent(head)}&merge_request[target_branch]=${encodeURIComponent(base)}`
    return {
      hostLabel: 'GitLab MR',
      url: `https://${host}/${repoPath}/-/merge_requests/new?${query}`,
    }
  }
  return null
}
