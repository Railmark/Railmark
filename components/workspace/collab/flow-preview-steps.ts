import type { TeamActor } from '@/lib/cloud/types'
import type { CollabStage, WorkflowSnapshot } from '@/lib/collab/types'
import { requirementStateLabel } from '@/lib/constants'
import { t } from '@/lib/i18n'

export function localizeStageTitle(raw: string): string {
  const title = raw.trim()
  if (title === '人工确认需求') return t('人工确认需求')
  if (title === '人工验收') return t('人工验收')
  return title
}

export function previewSteps(stages: CollabStage[], snapshot: WorkflowSnapshot, members: TeamActor[], state: string) {
  const actor = (id: number) => members.find(member => member.id === id)
  let previous = state
  const steps = stages.map(stage => {
    const assignee = actor(stage.actorId)
    const name = assignee?.displayName ?? t('成员')
    const title = localizeStageTitle(stage.title)
    const label = title === name.trim() ? title : title + ' · ' + name
    const approver = stage.approverId && (actor(stage.approverId)?.displayName ?? t('成员'))
    const approval = approver ? t('审批人 {0}', approver) : ''
    const confirmation = assignee?.kind === 'human'
      ? [label, approval].filter(Boolean).join(' · ') : approval ? title + ' · ' + approval : ''
    const target = stage.id && snapshot.onPassStates?.[stage.id]
    const next = snapshot.stateBinding && target && target !== previous ? requirementStateLabel(target) : ''
    if (next && target) previous = target
    const consult = stages.filter(item => item.id && stage.nodePolicy?.consultTargets?.includes(item.id))
      .map(item => localizeStageTitle(item.title)).join('、')
    return { label, approval, confirmation, next, policy: stage.nodePolicy, consult }
  })
  const current = requirementStateLabel(state)
  const changes = steps.some(step => step.next)
  const status = changes ? t('手动启动，当前状态为「{0}」', current) : t('手动启动，需求状态保持为「{0}」', current)
  return { steps, changes, status }
}
