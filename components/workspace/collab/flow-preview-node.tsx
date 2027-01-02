import { Check } from 'lucide-react'
import { Tip } from '@/components/ui/tip'
import type { TeamActor } from '@/lib/cloud/types'
import type { CollabStage } from '@/lib/collab/types'
import { getBotRoleDisplay } from '@/lib/cloud/bot-templates'
import { BOT_ENGINE_LABELS } from '@/lib/cloud/workflow-templates'
import { t } from '@/lib/i18n'
import { capabilitySummary } from '@/lib/capabilities/policy'
import { localizeStageTitle, type previewSteps } from './flow-preview-steps'
import type { RunningFlowData } from './running-flow-data'
import { MemberAvatar } from './group-avatar'
import styles from './flow-preview-node.module.scss'

export type PreviewNodeData = {
  stage: CollabStage
  step?: ReturnType<typeof previewSteps>['steps'][number]
  runtime?: RunningFlowData['nodes'][number]
  members: TeamActor[]
  stages: CollabStage[]
  index: number
  active: boolean
  select: (index: number) => void
}

function subtitle(actor: TeamActor | undefined, title: string, { approval, policy }: NonNullable<PreviewNodeData['step']>) {
  if (!actor) return t('成员')
  const name = actor.displayName.trim()
  if (actor.kind === 'human') return name && name !== title ? name : t('真人')
  return [
    approval, name, policy?.outputName,
    policy?.review && t('独立评审'),
    policy?.questions && t('结构化提问'),
    getBotRoleDisplay(actor),
    actor.botEngine && BOT_ENGINE_LABELS[actor.botEngine],
  ].find(summary => summary && summary !== title)
}

export function PreviewNode({ data }: { data: PreviewNodeData }) {
  const { stage, step, runtime, members, index, active, select } = data
  const actor = members.find(member => member.id === stage.actorId)
  const title = localizeStageTitle(stage.title)
  const number = String(index + 1).padStart(2, '0')
  const summary = runtime?.label ?? (step && subtitle(actor, title, step))
  const label = runtime ? [title, actor?.displayName, runtime.label].filter(Boolean).join(' · ') : step?.label
  const current = runtime && ['running', 'blocked', 'failed'].includes(runtime.status)
  return <Tip content={label}><button type="button" className={styles.node} aria-pressed={active} data-confirm={!!step?.confirmation}
    data-status={runtime?.status} aria-current={current ? 'step' : undefined}
    aria-label={number + ' ' + label} onClick={() => select(index)}>
    {actor && <MemberAvatar actor={actor} size={28} />}
    <span className={styles.text}>
      <span className={styles.heading}>
        <span className={styles.title}>{title}</span>
        <span className={styles.number}>{number}</span>
      </span>
      {summary && <span className={styles.subtitle}>
        {runtime?.status === 'completed' && <Check size={13} aria-hidden />}{summary}
      </span>}
    </span>
  </button></Tip>
}

export function PreviewDetail({ data }: { data: PreviewNodeData }) {
  const { stage, stages, step } = data
  if (!step) return null
  const { label, approval, next, policy, consult } = step
  const target = stage.rejectTo && stages.find(item => item.id === stage.rejectTo)
  const targetTitle = target && localizeStageTitle(target.title)
  const inputs = stages.filter(item => item.id && stage.inputs?.includes(item.id)).map(item => localizeStageTitle(item.title))
  const details = [
    approval,
    next && t('通过 →') + ' ' + next,
    targetTitle && t('退回 →') + ' ' + targetTitle,
    policy?.questions && t('结构化提问'),
    policy?.review && t('独立评审'),
    policy?.outputName && t('产物名称') + ' ' + policy.outputName,
    capabilitySummary(policy),
    consult && t('允许主动咨询') + ' ' + consult,
    inputs.length > 0 && t('上游产物') + ' ' + inputs.join('、'),
  ]
  return <div className={styles.detail}>
    <strong>{label}</strong>
    {details.map(item => item && <span key={item}>{item}</span>)}
    {policy?.requirements && <p>{t('产物要求')} · {policy.requirements}</p>}
  </div>
}
