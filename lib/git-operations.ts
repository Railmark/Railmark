import { t, textForLocale } from './i18n'
import { expireCatalog, gitScope, confirmCloudTarget, listLocalDirectoriesForBinding } from './cloud/local-git-bridge'
import { buildDirectoryIndex, matchesDirectory } from './cloud/git-resolution'
import { ensureCurrent, generation } from './cloud/scope'
import { isDesktopRuntime } from './cloud/runtime'
import { GitOps, type GitChange, type GitReview, type DeliveryContext } from './mygo-git'
import type { Requirement } from './mygo'
import { isCloudWorkspaceActive } from './workspace-adapter'
import { useWorkspace } from './workspace-store'
import { readableError } from './utils'

interface Target {
  directoryId: number
  projectId?: number
  path: string
}
export type Review = GitReview & { delivery?: DeliveryContext; target: Target; generation: number; base: string; identity?: string }

function projectFor(target: Target) {
  if (!isDesktopRuntime()) throw new Error(t('请在桌面端核对 Git'))
  const project = useWorkspace
    .getState()
    .data?.projects.find(
      (p) =>
        (target.projectId === undefined || p.id === target.projectId) &&
        matchesDirectory(p, target.directoryId, target.path),
    )
  if (!project && (target.directoryId || isCloudWorkspaceActive())) throw new Error(t('项目绑定已变化，请重新打开项目'))
  return project
}

export async function reviewGit(target: Target, base: string, delivery?: DeliveryContext): Promise<Review> {
  const token = generation()
  const project = projectFor(target)
  const id = project?.id ?? 0
  const review = delivery ? await GitOps.reviewDeliveryGit(gitScope(), id, target.directoryId, target.path, base, delivery)
    : await GitOps.reviewGit(gitScope(), id, target.directoryId, target.path, base)
  ensureCurrent(token)
  return {
    ...review,
    delivery,
    target: { ...target, projectId: id },
    base,
    generation: token,
    identity: project?.gitBinding?.match?.identity,
  }
}

export function needsForceBranchDeletion(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error)
  const key = '该分支尚有未合并的提交，如需强制删除请再次确认'
  return message === key || message === textForLocale('en-US', key)
}

export async function applyGit(
  review: Review | undefined,
  kind: string,
  ref = '',
  name = '',
  force = false,
  index?: ReturnType<typeof buildDirectoryIndex>,
) {
  if (!review) throw new Error(t('请刷新并核对仓库后再操作'))
  ensureCurrent(review.generation)
  const project = projectFor(review.target)
  if (isCloudWorkspaceActive()) {
    if (!project || !review.identity || project.gitBinding?.match?.identity !== review.identity)
      throw new Error(t('绑定已失效，请重新绑定'))
    await confirmCloudTarget(project, index)
    ensureCurrent(review.generation)
  }
  const change: GitChange = { kind, ref, name, force }
  const result = await GitOps.applyGit(review.token, change).finally(expireCatalog)
  ensureCurrent(review.generation)
  return result
}

export async function fetchDirectories(requirements: Requirement[]) {
  const token = generation()
  if (!isDesktopRuntime()) throw new Error(t('网页端无法访问本机仓库'))
  const index = isCloudWorkspaceActive() ? buildDirectoryIndex(await listLocalDirectoriesForBinding(true)) : undefined
  const seen = new Set<number>()
  const results: { directoryId: number; error: string }[] = []
  for (const item of requirements)
    for (const link of item.projects) {
      if (!link.directoryId || seen.has(link.directoryId)) continue
      seen.add(link.directoryId)
      ensureCurrent(token)
      try {
        const review = await reviewGit(link, link.baseBranch)
        const error = await applyGit(review, 'fetch', '', '', false, index)
        results.push({ directoryId: link.directoryId, error })
      } catch (e) {
        ensureCurrent(token)
        results.push({ directoryId: link.directoryId, error: readableError(e) })
      }
    }
  return results
}
