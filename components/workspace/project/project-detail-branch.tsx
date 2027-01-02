import { ContentSkeleton } from '@/components/ui/content-skeleton'
import { t } from '@/lib/i18n'
import { GitBranch, TriangleAlert } from 'lucide-react'
import { useEffect, useState } from 'react'
import { gitScope } from '@/lib/cloud/local-git-bridge'
import { beginGitCheck, publishGitChecks, useGitChecks } from '@/lib/git-checks'
import type { Directory, Project } from '@/lib/mygo'
import { GitOps } from '@/lib/mygo-git'
import { readableError } from '@/lib/utils'
import { hasBoundLocalGit, isLocalGitAvailable } from '@/lib/workspace-adapter'
import { LoadingSwap } from '../shared/loading-swap'
import { OverflowTip } from '@/components/ui/tip'

function useCheckout(project: Project, directory?: Directory) {
  const local = isLocalGitAvailable()
  const scope = gitScope()
  const id = directory?.id
  const path = directory?.path
  const projectId = project.id
  const check = useGitChecks(s => id ? s.checks[id] : undefined)
  const [failure, setFailure] = useState<{ order: number, scope: string, path: string, message: string }>()
  const match = project.gitBinding?.match

  useEffect(() => {
    // Cloud matches already carry the branch from the desktop repository catalog.
    if (!local || !id || !path) return
    let live = true
    const order = beginGitCheck()
    GitOps.inspectGit(scope, projectId, id, path).then(value => {
      if (live && scope === gitScope()) publishGitChecks(order, [value])
    }).catch(error => {
      if (live && scope === gitScope()) setFailure({ order, scope, path, message: readableError(error) })
    })
    return () => { live = false }
  }, [local, scope, projectId, id, path])

  if (!directory || !id || !hasBoundLocalGit([directory]) || (!local && match?.directory.id !== id)) return
  const status = check?.status
  const error = failure?.scope === scope && failure.path === path && failure.order > (check?.order ?? 0)
    ? failure.message : status?.issue
  return { branch: error ? undefined : status?.branch ?? match?.branch, head: status?.head, error }
}

export function useProjectBranch(project: Project, directory?: Directory): string | undefined {
  return useCheckout(project, directory)?.branch
}

export function ProjectDetailBranch({ project, directory }: { project: Project, directory: Directory }) {
  const checkout = useCheckout(project, directory)
  if (!checkout) return <span className="text-muted">{t('未连接本机')}</span>
  const { branch, head, error } = checkout
  const label = branch || (head ? t('分离 HEAD') : t('未检出'))
  return (
    <LoadingSwap loading={!error && branch === undefined} fallback={<ContentSkeleton rows={1} label={t('正在读取…')} />}>
      {error ? (
        <span className="flex min-w-0 items-center gap-1.5 text-warning-soft-foreground">
          <TriangleAlert size={13} aria-hidden className="shrink-0" />
          <OverflowTip className="truncate" text={error}>{t('读取失败 ·')} {error}</OverflowTip>
        </span>
      ) : (
        <span className="flex min-w-0 items-center gap-1.5">
          <GitBranch aria-hidden size={13} className="shrink-0 text-muted" />
          {!project.gitBinding?.match && <span className="sr-only">{t('当前分支')} </span>}
          <OverflowTip className="min-w-0 truncate font-mono" text={label}>
            {project.gitBinding?.match && t('当前分支 · ')}{label}
          </OverflowTip>
        </span>
      )}
    </LoadingSwap>
  )
}
