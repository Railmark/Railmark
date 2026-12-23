'use client'

import { t } from '@/lib/i18n'
import { joinLabels } from '@/lib/i18n/format'
import type { TeamActor } from '@/lib/cloud/types'
import type { Requirement } from '@/lib/mygo'
import type { Context, Plan, Policy } from '@/lib/orchestration/plan'
import type { assess } from '@/lib/orchestration/risk'
import type { Run } from '@/lib/orchestration/run'
import { Button } from '@/components/ui/button'
import { WorkflowConfirm, WorkflowDetails } from './workflow-parts'
import { PolicyEditor } from './workflow-policy'
import { workflowPlanLabel } from './workflow-presentation'
import { WorkflowProgress } from './workflow-progress'
import styles from './workflow.module.scss'

type Props = {
  run?: Run
  plan?: Plan
  problem?: string
  locked: boolean
  canRestart?: boolean
  cloud: boolean
  business: string
  requirement: Requirement
  ctx: Context
  actors: TeamActor[]
  risk: ReturnType<typeof assess>
  policy: Policy
  defaults: Policy
  onPolicyChange: (policy: Policy) => void
  onDefaultsChange: (policy: Policy) => void
  onLaunch: () => void
}

export function WorkflowLaunchSettings({
  run, plan, problem, locked, canRestart, cloud, business, requirement, ctx, actors, risk, policy, defaults,
  onPolicyChange, onDefaultsChange, onLaunch,
}: Props) {
  return <WorkflowDetails title={run ? t('下次启动配置') : t('启动配置')} meta={run && plan && workflowPlanLabel(plan)}
    className={styles.sectionDisclosure} defaultOpen={false}>
    <fieldset disabled={locked} className={styles.taskFields}>
      <div className={styles.repoLine}>
        <p className={styles.muted}>{t('风险建议 · L{0} · {1} · {2}', risk.level, joinLabels(risk.reasons.map(reason => t(reason))),
          risk.policy.workflow === 'full' ? t('完整交付') : t('轻量交付'))}</p>
        <Button type="button" size="xs" variant="outline" onClick={() => onPolicyChange({ ...policy, ...risk.policy })}>{t('采用建议')}</Button>
      </div>
      <PolicyEditor ctx={ctx} inherited={defaults} value={policy} onChange={onPolicyChange} />
      {business && <WorkflowDetails title={t('业务默认配置')} meta={requirement.direction}>
        <PolicyEditor ctx={ctx} value={defaults} onChange={onDefaultsChange} />
      </WorkflowDetails>}
      {plan ? <WorkflowDetails title={t('启动预览')} meta={t('{0} 个节点', plan.steps.length)}>
        <WorkflowProgress plan={plan} actors={actors} />
      </WorkflowDetails> : problem && <p className={styles.notice} data-tone="warning">{problem}</p>}
    </fieldset>
      <div className={styles.taskFooter}>
        <p>{cloud ? t('配置、草稿和运行记录会同步到当前云端团队（已剥离本机路径）。调用 Bot 时会向所选引擎发送对应资料。') : t('配置、草稿和运行记录保存在本机。调用 Bot 时会向所选引擎发送对应资料。')}</p>
        {run ? <WorkflowConfirm label={t('保留记录并重新开始')} title={t('重新开始整条编排？')} disabled={(locked && !canRestart) || !plan}
          consequence={t('本次运行记录将归入历史，当前未提交的草稿将清除。新运行从首个节点开始，使用这里的启动配置。')} onConfirm={onLaunch} /> :
          <Button type="button" size="sm" disabled={(locked && !canRestart) || !plan} onClick={onLaunch}>{t('开始编排')}</Button>}
      </div>
  </WorkflowDetails>
}
