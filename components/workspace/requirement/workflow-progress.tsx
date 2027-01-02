import { t } from '@/lib/i18n'
import { joinLabels } from '@/lib/i18n/format'
import { Check, Circle, CircleAlert, Clock3, LoaderCircle } from 'lucide-react'
import { useEffect, useRef } from 'react'
import type { Plan, Step } from '@/lib/orchestration/plan'
import type { Environment, Run } from '@/lib/orchestration/run'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Tip } from '@/components/ui/tip'
import { WorkflowDetails } from './workflow-parts'
import { nodeOwner, workflowStepLabel } from './workflow-presentation'
import styles from './workflow.module.scss'

const states = {
  done: { get label() { return t('已完成') }, Icon: Check },
  active: { get label() { return t('当前节点') }, Icon: Circle },
  busy: { get label() { return t('执行中') }, Icon: LoaderCircle },
  human: { get label() { return t('待人工处理') }, Icon: Clock3 },
  failed: { get label() { return t('遇阻') }, Icon: CircleAlert },
  pending: { get label() { return t('待执行') }, Icon: Circle },
}

export function WorkflowProgress({ plan, run, actors, current = 'active', waveRunning }: {
  waveRunning?: boolean, plan: Plan, run?: Run, actors: Environment['actors'], current?: 'active' | 'busy' | 'human' | 'failed',
}) {
  const groups: { step: Step, index: number }[][] = []
  for (const [index, step] of plan.steps.entries()) {
    if (step.wave && groups.at(-1)?.[0].step.wave === step.wave) groups.at(-1)!.push({ step, index })
    else groups.push([{ step, index }])
  }
  const cursor = run?.cursor ?? -1
  const labels = new Map(plan.steps.map(step => [step.id, workflowStepLabel(step)]))
  const viewport = useRef<HTMLDivElement>(null)
  const active = useRef<HTMLLIElement>(null)
  useEffect(() => {
    const node = active.current
    const container = viewport.current
    if (!container || !node) return
    function revealCurrent() {
      if (!container || !node) return
      const visible = container.getBoundingClientRect()
      const bounds = node.getBoundingClientRect()
      if (bounds.bottom > visible.bottom - 5) container.scrollTop += bounds.bottom - visible.bottom + 5
      else if (bounds.top < visible.top + 3) container.scrollTop += bounds.top - visible.top - 3
    }
    const observer = new ResizeObserver(revealCurrent)
    revealCurrent()
    observer.observe(container)
    if (container.firstElementChild) observer.observe(container.firstElementChild)
    return () => observer.disconnect()
  }, [cursor])

  return <div className={styles.progress}>
    <ScrollArea scrollbarSize="thin" viewportProps={{
      ref: viewport, size: 0, className: styles.progressViewport,
      role: 'region', 'aria-label': run ? t('工作流进度') : t('启动预览'), tabIndex: 0,
    }}>
      <ol className={styles.stages}>
        {groups.map(group => <li key={group[0].step.id} className={styles.stage} data-parallel={group.length > 1}>
          {group.length > 1 && <small className={styles.wave}>{t('并行组 · {0} 个节点', group.length)}</small>}
          <ul className={styles.nodes}>
            {group.map(({ step, index }) => {
              const actor = actors.find(a => a.teamId === plan.teamId && a.id === step.actorId)
              const owner = nodeOwner(step, actor)
              const runningWithGroup = waveRunning && step.wave && step.wave === plan.steps[cursor]?.wave
              const state = index < cursor ? 'done' : runningWithGroup ? 'busy' : index === cursor ? current : 'pending'
              const { label, Icon } = states[state]
              return <Tip key={step.id} content={label + ' · ' + owner}>
                <li ref={index === cursor ? active : undefined} data-state={state}
                  aria-current={index === cursor ? 'step' : undefined}>
                  <Icon aria-hidden="true" className={state === 'busy' ? 'motion-safe:animate-spin' : undefined} />
                  <span>{labels.get(step.id)}</span><span className="sr-only"> · {label}</span>
                </li>
              </Tip>
            })}
          </ul>
        </li>)}
      </ol>
    </ScrollArea>
    {!!plan.skipped?.length && <p className={styles.muted}>{t('条件未命中 · {0}', joinLabels(plan.skipped))}</p>}
    {typeof plan.workflow === 'number' && <WorkflowDetails title={t('节点依赖与退回路径')}>
      <dl className={styles.dependencies}>
        {plan.steps.map(step => <div key={step.id}><dt>{labels.get(step.id)}</dt>
          <dd>{t('依赖 {0}', joinLabels(step.inputs?.map(id => labels.get(id) ?? id) ?? []) || t('需求原文'))}
            {step.rejectTo && <span> · {t('可退回至 {0}', labels.get(step.rejectTo) ?? step.rejectTo)}</span>}</dd></div>)}
      </dl>
    </WorkflowDetails>}
  </div>
}
