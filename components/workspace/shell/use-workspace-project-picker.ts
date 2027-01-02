'use client'

import { useState } from 'react'
import { t } from '@/lib/i18n'
import { Desk, type Project, type Workspace } from '@/lib/mygo'
import { readableError } from '@/lib/utils'
import { isLocalGitAvailable } from '@/lib/workspace-adapter'
import type { ProjectEditorInput } from '@/components/editors/project-editor'
import { UNASSIGNED_DIRECTION } from '@/lib/business-lines'
import type { View } from '@/lib/types'

export function resolveHeaderCopy(params: {
  area: View; poolArea: boolean; projectArea: boolean; view: View
  fromProjects: boolean; projectName?: string; activeDirection: string
  origin?: { view: string; section?: string }; areaVersionId: number; data: Workspace | null
}) {
  const { area, poolArea, projectArea, view, fromProjects, projectName, activeDirection, origin, areaVersionId, data } = params
  const breadcrumb = area === 'collab' ? t('协作空间') : poolArea ? t('需求池') : area === 'my-work' ? t('我的工作')
    : area.startsWith('team-') ? t('组织与 Bot') : projectArea ? t('本地项目') : area === 'direction' ? t('业务线') : t('版本工作台')
  const context = view === 'requirement' && fromProjects ? projectName
    : area === 'direction' ? (activeDirection === UNASSIGNED_DIRECTION ? t('未归属业务线') : activeDirection)
      : area.startsWith('team-') ? (area === 'team-bots' ? t('Bot 机器') : area === 'team-workflow' ? t('编排流') : t('团队与成员'))
        : origin?.view === 'my-work' && origin.section === 'inbox' ? t('收件箱')
          : !poolArea && (area === 'version' || area === 'requirement') ? data?.versions.find(item => item.id === areaVersionId)?.name : undefined
  return { breadcrumb, context }
}

export function useWorkspaceProjectPicker(editProject: (input: ProjectEditorInput) => void) {
  const [picking, setPicking] = useState(false)
  const [actionError, setActionError] = useState('')

  async function pickProject(target?: Project): Promise<void> {
    if (picking) return
    if (!isLocalGitAvailable()) {
      if (target) {
        setActionError(t('云端或网页模式下暂不支持追加本地目录，可直接新建或编辑云端项目。'))
      } else {
        setActionError('')
        editProject({ kind: 'create-remote' })
      }
      return
    }
    setPicking(true)
    setActionError('')
    try {
      const preview = await Desk.pickDirectory()
      if (preview.path) editProject({ kind: 'import', preview, project: target })
    } catch (problem) {
      setActionError(readableError(problem))
    } finally {
      setPicking(false)
    }
  }

  return { picking, actionError, setActionError, pickProject }
}
