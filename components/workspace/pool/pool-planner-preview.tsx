import { Checkbox } from '@heroui/react/checkbox'
import { t } from '@/lib/i18n'
import type { Version, Workspace } from '@/lib/mygo'
import type { useBatchPlan } from '../version/batch-planning'
import { reverseBatch } from './pool-batch-undo'
import { DateConflict } from './timeline'
import styles from './pool.module.scss'

type Plan = ReturnType<typeof useBatchPlan>

export function PoolDatePolicy({ version, plan }: { version?: Version, plan: Plan }) {
  const { completedDates, includeCompleted, setIncludeCompleted, details, dates, setDates, busy } = plan
  const items = details.map(d => d.req).filter(r => includeCompleted || !r.parentId || r.state !== 'done')
  return <>
    {completedDates > 0 && <Checkbox className="mt-2" isSelected={includeCompleted}
      isDisabled={busy} onChange={setIncludeCompleted}>
      <Checkbox.Content><Checkbox.Control><Checkbox.Indicator /></Checkbox.Control>
        <span className="text-xs">{t('同时调整 {0} 条已完成子任务的计划日', completedDates)}</span>
      </Checkbox.Content>
    </Checkbox>}
    <DateConflict version={version} items={items} method={dates} choose={setDates} disabled={busy} />
    {dates === 'clear' && plan.outsideCount > 0 && <p className="mt-1 text-xs text-muted">
      {t('清空计划日时会一并清空对应时段。')}
    </p>}
  </>
}

export function PoolImpact({ plan, data }: { plan: Plan, data: Workspace }) {
  if (!plan.target || !plan.changed || plan.stale || plan.missing) return null
  const children = plan.details.filter(d => d.req.parentId && d.changed)
  const completed = children.filter(d => d.req.state === 'done').length
  const { warning } = reverseBatch(data, plan.command, plan.options)
  if (!warning && !children.length) return null
  return <div className="w-full text-xs" role="status">
    {children.length > 0 && <p>{t('将改动 {0} 条子任务，含 {1} 条已完成', children.length, completed)}</p>}
    {warning && <p className="text-warning-soft-foreground">{warning}</p>}
  </div>
}

export function PoolPreview({ plan }: { plan: Plan }) {
  const { details, target, original, stale, source, field } = plan
  return <div className="@container">
    <div className={styles.line}>
      <h3 className="me-auto">{t('变更预览')}</h3>
      <span className="text-muted">{target?.label}</span>
    </div>
    <ul aria-label={t('调整明细')} className={styles.details}>
      {details.map(({ req, block, gap, changed, invalidDate, plannedDate }) => {
        const old = original.get(req.id)
        const dateChanged = plannedDate !== (req.plannedDate || '')
        const fieldChanged = changed && (field !== 'versionId' || req.versionId !== plan.value)
        const slot = [req.plannedStartTime, req.plannedEndTime].filter(Boolean).join('–')
        return <li key={req.id}>
          <span><span className="font-mono text-muted">{req.key}　</span>{req.parentId ? t('子任务 · ') : ''}
            {req.state === 'done' && <strong>{t('已完成')} · </strong>}{req.title}</span>
          <span>{stale && old && <span className="text-muted">{t('原值')} {source(old)} · {old.plannedDate || t('未定日期')}　</span>}
            {source(req)}{target && (fieldChanged ? ' → ' + target.label : t(' · 不变'))}</span>
          {field === 'versionId' && <span className={invalidDate ? 'text-warning-soft-foreground' : 'text-muted'}>
            {req.plannedDate || t('未定日期')}{slot && ' ' + slot}
            {dateChanged ? ' → ' + (plannedDate ? [plannedDate, slot].filter(Boolean).join(' ') : t('未定日期'))
              : invalidDate && (plan.dates === 'keep' || (req.parentId && req.state === 'done' && !plan.includeCompleted))
                ? ' · ' + t('保留原日期') : null}
          </span>}
          {(gap || block) && <span className={block ? 'text-danger' : 'text-warning-soft-foreground'}>
            {block || `${req.assignee} · ${gap}`}</span>}
        </li>
      })}
    </ul>
  </div>
}
