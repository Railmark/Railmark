import { useEffect } from 'react'
import { gitScope } from '@/lib/cloud/local-git-bridge'
import { beginGitCheck, publishGitChecks } from '@/lib/git-checks'
import type { Project } from '@/lib/mygo'
import { GitOps } from '@/lib/mygo-git'
import { hasBoundLocalGit, isLocalGitAvailable } from '@/lib/workspace-adapter'

export function useInspectProjects(projects: Project[]) {
  const local = isLocalGitAvailable()
  const scope = gitScope()
  const ids = projects.map(p => `${p.id}:${p.directories[0]?.id ?? 0}`).join(',')

  useEffect(() => {
    if (!local || !projects.length) return
    let live = true
    const order = beginGitCheck()
    const targets = projects.flatMap(p => {
      const dir = p.directories[0]
      return dir && dir.id > 0 && dir.path && hasBoundLocalGit([dir]) ? [{ projectId: p.id, dir }] : []
    })
    if (!targets.length) return
    void Promise.allSettled(targets.map(item =>
      GitOps.inspectGit(scope, item.projectId, item.dir.id, item.dir.path),
    )).then(results => {
      if (!live || scope !== gitScope()) return
      const ok = results.flatMap(r => r.status === 'fulfilled' ? [r.value] : [])
      if (ok.length) publishGitChecks(order, ok)
    })
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [local, scope, ids])
}
