import { t } from '@/lib/i18n'
import { useState } from 'react'
import type { Run, Environment } from '@/lib/orchestration/run'
import { transfer } from '@/lib/orchestration/transfer'
import { candidates } from '@/lib/orchestration/registry'
import { deliveryId, isCloudRun } from '@/lib/orchestration/delivery'
import { contractOf, inputsFor } from '@/lib/orchestration/outputs'
import type { Pending } from '@/lib/orchestration/checkpoint'
import { WorkflowDetails, WorkflowEditor, WorkflowText } from './workflow-parts'
import { outputNames, workflowStepLabel } from './workflow-presentation'
import styles from './workflow.module.scss'
import { Button } from '@/components/ui/button'

export function WorkflowControls({ run, actors, env, value, pending, onTransfer, part }: {
  actors: Environment['actors'], run: Run, env: () => Environment, value: Pending, pending: (patch: Partial<Pending>) => void,
  onTransfer: (fn: () => Run) => void
  part: 'inputs' | 'controls'
}) {
  const [reason, setReason] = useState('')
  const [id, setId] = useState(0)
  const step = run.plan.steps[run.cursor]
  const pool = actors.filter(a => a.enabled && a.teamId === run.plan.teamId && (!run.plan.pool || run.plan.pool.includes(a.id)))
  const available = candidates(pool, step)
  const approver = pool.find(a => a.id === step.approverId)
  if (part === 'inputs') {
    let inputs
    try { inputs = inputsFor(run, step) }
    catch { return null /* The execution and submit actions report missing inputs. */ }
    const visible = inputs.filter(item => step.slot !== 'review' || item.kind !== 'tests')
    return visible.length > 0 && <WorkflowDetails title={t('上游交接')} meta={t('{0} 份产物', visible.length)}>
      {visible.map(item => {
        const source = run.plan.steps.find(s => s.id === item.producer)
        const label = source && workflowStepLabel(source)
        return <WorkflowDetails key={item.producer} title={outputNames[item.kind] ?? label ?? t('节点产物')}
          meta={[label, t('第 {0} 轮', item.round)].filter(Boolean).join(' · ')}>
          {item.items.map(row => <div key={row.id}>
            {row.id !== item.producer && <p className={styles.muted}>{row.id}</p>}
            <WorkflowText text={row.text} label={t('上游产物')} bounded />
          </div>)}
        </WorkflowDetails>
      })}
    </WorkflowDetails>
  }
  return <>
    {step.slot === 'contract' && run.plan.targets?.length > 1 && <p>{t('请在节点产出中逐行确认共享字段，如 page:number。下游各仓必须逐项核对。')}</p>}
    {step.slot === 'coder' && run.plan.targets?.length > 1 && <>
      <WorkflowDetails title={t('上游共享契约')}>
        <WorkflowText text={contractOf(run) ?? t('待确认')} label={t('共享契约')} bounded />
      </WorkflowDetails>
      {run.plan.targets.map(d => {
        const key = deliveryId(d, isCloudRun(run))
        const actor = pool.find(a => a.id === (step.targetActors?.[key] ?? step.actorId))
        return <div key={key} className={styles.repo}>
          <strong>{d.projectName} / {d.group}</strong><p className={styles.muted}>{actor?.displayName ?? t('内置 Bot')}</p>
          <WorkflowEditor aria-label={t('{0} 实际契约', d.projectName)} placeholder={t('核对实现后逐行填写字段名:类型')} value={value.contracts?.[key] ?? ''}
            onChange={e => pending({ contracts: { ...value.contracts, [key]: e.target.value } })} />
          <WorkflowEditor aria-label={t('{0} 人工凭据', d.projectName)} placeholder={t('无副本时填写外部提交或 Diff 位置')} value={value.evidence[key] ?? ''}
            onChange={e => pending({ evidence: { ...value.evidence, [key]: e.target.value } })} />
        </div>
      })}
    </>}
    {!!step.approverId && <label className={styles.checkOption}><input type="checkbox" checked={value.approvedBy === step.approverId}
      onChange={e => pending({ approvedBy: e.target.checked ? step.approverId : undefined })} />
      {t('已由 {0} 核对本次产出（本机记录）', approver?.displayName ?? t('失效成员，请转交'))}</label>}
    <WorkflowDetails title={t('转交当前节点')}>
      {step.targetActors && <p className={styles.muted}>{t('转交执行会将所有仓库交给接收人，保留已有交付记录。')}</p>}
      <label className={styles.field}>{t('接收人')}{" "}<select value={id} onChange={e => setId(Number(e.target.value))}>
          <option value={0}>{t('请选择')}</option>
          {pool.filter(a => available.includes(a) || (step.approverId && a.kind === 'human')).map(a =>
            <option key={a.id} value={a.id}>{a.displayName}</option>)}
        </select>
      </label>
      <label className={styles.field}>{t('转交原因')}<WorkflowEditor aria-label={t('转交原因')} value={reason} onChange={e => setReason(e.target.value)} /></label>
      <div className={styles.actions}>
        <Button type="button" size="sm" variant="outline" onClick={() => onTransfer(() => transfer(run, env(), id, reason))}>{t('转交执行')}</Button>
        {!!step.approverId && <Button type="button" size="sm" variant="outline" onClick={() => onTransfer(() => transfer(run, env(), id, reason, true))}>{t('转交审批')}</Button>}
      </div>
    </WorkflowDetails>
  </>
}
