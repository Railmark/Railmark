import { t } from '@/lib/i18n'
import { joinLabels } from '@/lib/i18n/format'
import { deliveryId } from '@/lib/orchestration/delivery'
import { abilities } from '@/lib/orchestration/registry'
import { catalog, templates, type Slot, type Template } from '@/lib/orchestration/catalog'
import { previewPlan, type Context, type Policy, type Step } from '@/lib/orchestration/plan'

import { Button } from '@/components/ui/button'
import { WorkflowDetails } from './workflow-parts'
import { workflowStepLabel } from './workflow-presentation'
import styles from './workflow-policy.module.scss'
import shared from './workflow.module.scss'

export function PolicyEditor({ ctx, value, inherited, onChange }: {
  ctx: Context
  value: Policy
  inherited?: Policy
  onChange: (policy: Policy) => void
}) {
  const actors = ctx.actors.filter(a => a.enabled && a.teamId === ctx.teamId)
  const pool = value.actorIds ?? inherited?.actorIds ?? ctx.squads.find(s => s.id === ctx.requirement.squadId)?.actorIds
  const members = actors.filter(a => !pool || pool.includes(a.id))
  const skills = [...new Set(members.flatMap(abilities))]
  const experts = value.experts ?? inherited?.experts ?? []
  const patch = (changes: Policy) => onChange({ ...value, ...changes })
  // Show all assignment controls even when a saved binding no longer resolves.
  let steps: Step[] | undefined
  try {
    const preview = { ...ctx, requirement: { ...ctx.requirement, workflowId: inherited ? ctx.requirement.workflowId : 0 } }
    steps = previewPlan(preview, inherited, value).steps
  } catch { /* The launch preview reports invalid graphs. */ }
  const labels = new Map(steps?.map(step => [step.id, workflowStepLabel(step)]))
  return <div className={styles.policy}>
    <label className={shared.field}>{t('工作流模板')}{" "}<select value={value.workflow ?? ''} onChange={e => {
      const id = e.target.value
      patch({ workflow: !id ? undefined : Number(id) || id as Template, bindings: {}, capabilities: {}, approvals: {} })
    }}>
      <option value="">{t('继承默认配置')}</option>
      {Object.entries(templates).map(([id, item]) => <option key={id} value={id}>{t(item.name)}</option>)}
      {ctx.workflows.filter(w => w.enabled).map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
    </select></label>
    <WorkflowDetails title={t('候选成员')} meta={t('{0} 位', members.length)}>
      <Button type="button" size="xs" variant="outline" onClick={() => patch({ actorIds: undefined })}>{t('恢复继承')}</Button>
      <div className={styles.options}>
      {actors.map(a => <label key={a.id} className={shared.checkOption}><input type="checkbox" checked={!pool || pool.includes(a.id)}
        onChange={e => patch({
          actorIds: e.target.checked ? [...(pool ?? []), a.id] :
            (pool ?? actors.map(a => a.id)).filter(id => id !== a.id)
        })} />{a.displayName}</label>)}
      </div>
    </WorkflowDetails>
    <label className={shared.checkOption}><input type="checkbox" checked={value.parallel ?? inherited?.parallel ?? false}
      onChange={e => patch({ parallel: e.target.checked })} />{t('模板中的独立专家并行起草')}</label>
    <WorkflowDetails title={t('节点分工与可选专家')} meta={steps && t('{0} 个岗位', steps.filter(s => s.slot !== 'freeze').length)}>
      <p className={shared.muted}>{t('编码前追加专家')}</p>
      <div className={styles.options}>
      {(['contract', 'sql_review', 'sre'] as Slot[]).map(slot =>
        <label key={slot} className={shared.checkOption}><input type="checkbox" checked={experts.includes(slot)}
          onChange={e => patch({ experts: e.target.checked ? [...experts, slot] : experts.filter(s => s !== slot) })} />
          {t(catalog[slot].label)}</label>)}
      </div>
      <div className={styles.assignmentHead} aria-hidden="true"><span>{t('角色')}</span><span>{t('执行人')}</span><span>{t('所需能力')}</span><span>{t('人工复核')}</span></div>
      {steps?.filter(s => s.slot !== 'freeze').map(s => <div key={s.id} className={styles.assignment} role="group" aria-label={labels.get(s.id)}>
        <strong>{labels.get(s.id)}</strong>
        <label className={shared.field}><span className={styles.controlLabel}>{t('执行人')}</span><select aria-label={t('{0} 执行人', labels.get(s.id))}
        value={value.bindings?.[s.id] ?? ''} onChange={e => {
          const bindings = { ...value.bindings }
          if (e.target.value) bindings[s.id] = Number(e.target.value)
          else delete bindings[s.id]
          patch({ bindings })
        }}>
        <option value="">{t('默认分工')}</option>
        {actors.filter(a => (!pool || pool.includes(a.id)) && (s.slot !== 'review' || a.kind === 'human'))
          .map(a => <option key={a.id} value={a.id}>{a.displayName}</option>)}
      </select></label>
        <label className={shared.field}><span className={styles.controlLabel}>{t('所需能力')}</span><select aria-label={t('{0} 所需能力', labels.get(s.id))} value={value.capabilities?.[s.id] ?? inherited?.capabilities?.[s.id] ?? ''}
          onChange={e => patch({ capabilities: { ...value.capabilities, [s.id]: e.target.value } })}>
          <option value="">{t('按岗位匹配')}</option>
          {skills.map(name => <option key={name} value={name}>{name}</option>)}
        </select></label>
        <label className={shared.field}><span className={styles.controlLabel}>{t('人工复核')}</span><select aria-label={t('{0} 人工复核', labels.get(s.id))} value={value.approvals?.[s.id] ?? inherited?.approvals?.[s.id] ?? 0}
          onChange={e => patch({ approvals: { ...value.approvals, [s.id]: Number(e.target.value) } })}>
          <option value={0}>{t('不追加审批')}</option>
          {members.filter(a => a.kind === 'human').map(a => <option key={a.id} value={a.id}>{a.displayName}</option>)}
        </select></label>
        {s.slot === 'coder' && inherited && !!ctx.requirement.projects?.length && <div className={styles.targets}>
          <p className={shared.muted}>{t('仓库分配')}</p>
          {ctx.requirement.projects.map(d => {
          const key = deliveryId(d, Boolean(ctx.cloud))
          return <label key={key} className={shared.field}><span>{d.projectName} / {d.group}</span><select value={value.targetActors?.[key] ?? 0}
            onChange={e => patch({ targetActors: { ...value.targetActors, [key]: Number(e.target.value) } })}>
            <option value={0}>{t('跟随研发节点')}</option>
            {members.map(a => <option key={a.id} value={a.id}>{a.displayName}</option>)}
          </select></label>
          })}
        </div>}
        <p className={styles.inputNote}>{t('输入 · {0}', joinLabels(s.inputs?.map(id => labels.get(id) ?? id) ?? []) || t('需求原文'))}</p>
      </div>)}
    </WorkflowDetails>
    <div><Button type="button" size="xs" variant="outline" onClick={() => onChange({})}>{t('重置此层配置')}</Button></div>
  </div>
}
