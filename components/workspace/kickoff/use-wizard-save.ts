'use client'

import type { Requirement, Workspace } from '@/lib/mygo'
import { label as l, type Draft } from '@/lib/kickoff/draft'
import { saveDraft } from '@/lib/kickoff/storage'
import { requirementDocument } from '@/lib/requirement-document'
import { WorkspaceAdapter } from '@/lib/workspace-adapter'
import { useWorkspace } from '@/lib/workspace-store'

export async function saveRequirementOnly(
  scope: string,
  issue: Requirement,
  d: Draft,
  workspace: Workspace,
  check: () => void,
): Promise<Draft> {
  const live = workspace.requirements.find((r) => r.id === issue.id)
  if (!live || live.parentId || ['done', 'canceled'].includes(live.state)) {
    throw Error(l('需求已不可编辑，请刷新后核对。', 'This requirement can no longer be edited. Refresh and check.'))
  }
  const expectedRevision = d.revision ?? live.revision
  if (live.revision !== expectedRevision) {
    throw Error(l('需求已更新，请刷新后再保存。', 'This issue changed. Refresh before saving.'))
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
