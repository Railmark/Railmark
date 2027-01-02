'use client'

import type { Requirement, Workspace } from '@/lib/mygo'
import { type Draft } from '@/lib/kickoff/draft'
import { saveDraft } from '@/lib/kickoff/storage'
import { requirementDocument } from '@/lib/requirement-document'
import { WorkspaceAdapter } from '@/lib/workspace-adapter'
import { useWorkspace } from '@/lib/workspace-store'
import { t } from '@/lib/i18n'

export async function saveRequirementOnly(
  scope: string,
  issue: Requirement,
  d: Draft,
  workspace: Workspace,
  check: () => void,
): Promise<Draft> {
  const live = workspace.requirements.find((r) => r.id === issue.id)
  if (!live || live.parentId || ['done', 'canceled'].includes(live.state)) {
    throw Error(t('需求已不可编辑，请刷新后核对。'))
  }
  const expectedRevision = d.revision ?? live.revision
  if (live.revision !== expectedRevision) {
    throw Error(t('需求已更新，请刷新后再保存。'))
  }
  const saveRequestId = d.saveRequestId || crypto.randomUUID()
  const staged = await saveDraft(scope, { ...d, saveRequestId, revision: expectedRevision })
  check()
  const title = staged.title.trim() || live.title
  const acceptance = staged.acceptance.trim() || live.acceptance
  const nextReq: Requirement = {
    ...live,
    title,
    acceptance,
    background: live.background || staged.documentContext?.background || staged.original,
  }
  const bodyDocument = JSON.stringify(requirementDocument(nextReq, true))
  await WorkspaceAdapter.saveRequirement(
    {
      ...nextReq,
      bodyDocument,
      revision: expectedRevision,
      projects: live.projects.map((p) => ({
        ...p,
        draftId: `${p.projectId}:${p.directoryId}:${p.group}:${p.branch}`,
      })),
    },
    saveRequestId,
  )
  check()
  await useWorkspace.getState().reload()
  check()
  const refreshed = useWorkspace.getState().data?.requirements.find((r) => r.id === issue.id)
  return saveDraft(scope, {
    ...staged,
    title: refreshed?.title ?? title,
    acceptance: refreshed?.acceptance ?? acceptance,
    revision: refreshed?.revision ?? expectedRevision,
    saveRequestId: undefined,
  })
}
