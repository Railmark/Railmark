import { CalendarDays, Check, ListChecks, Package, PackageMinus, X } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { OptionSelect } from '@/components/ui/option-select'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Tip } from '@/components/ui/tip'
import { t } from '@/lib/i18n'
import type { Workspace } from '@/lib/mygo'
import { StateGlyph } from '../shared/status'
import { fields, type useBatchPlan } from '../version/batch-planning'
import { PoolDatePolicy } from './pool-planner-preview'
import styles from './pool-batch-layout.module.scss'

type Plan = ReturnType<typeof useBatchPlan>
type Row = Plan['details'][number]

function versionLabel(name: string) {
  return name.match(/^v?\d+(?:\.\d+)*(?=\s)/i)?.[0] || name
}

function hasDateOnlyChange(plan: Plan) {
  return plan.details.some(row => row.changed && row.req.versionId === plan.value)
}

export function batchAction(plan: Plan) {
  if (!plan.target || !plan.changed) return t('确认调整')
  if (plan.field !== 'versionId' || hasDateOnlyChange(plan)) return t('确认调整 {0} 条', plan.changed)
  return plan.value ? t('将 {0} 条移入 {1}', plan.changed, versionLabel(plan.target.label)) : t('将 {0} 条移出版本', plan.changed)
}

export function batchOutcome(plan: Plan, visibleIds?: ReadonlySet<number>) {
  const changes = plan.details.filter(row => row.changed)
  const who = changes.length === 1 ? changes[0].req.key : changes.length + ' ' + t('条需求')
  const focus = changes.find(({ req }) => !visibleIds || visibleIds.has(req.parentId || req.id))?.req
  const text = plan.field !== 'versionId' ? t('已更新 {0} 的{1}', who, fields[plan.field])
    : hasDateOnlyChange(plan) ? t('已调整 {0} 的排期', who)
    : plan.value ? t('已将 {0} 安排至 {1}', who, plan.target?.label) : t('已将 {0} 移出版本', who)
  return { text, focusId: focus?.parentId || focus?.id }
}

function BatchTarget({ data, plan }: { data: Workspace, plan: Plan }) {
  const { options, value, busy, changeValue, field } = plan
  const label = t('目标{0}', fields[field])
  if (field !== 'versionId') return <OptionSelect label={label} value={String(value)}
    onChange={id => changeValue(Number(id))} disabled={busy}
    options={[{ value: '-1', label: t('选择目标{0}', fields[field]) }, ...options]} />
  const short = (date: string) => date.slice(5).replace('-', '/')
  return <>
    <div role="group" aria-label={label}>
      {data.versions.filter(v => v.state === 'open').map(({ id, name, startDate, releaseDate }) =>
        <button key={id} type="button" className={styles.version} aria-pressed={value === id} disabled={busy}
          aria-label={t('选择 {0}，{1} 至 {2}', name, startDate || t('未定开始日期'), releaseDate || t('未定发布日期'))}
          onClick={() => changeValue(id)}>
          <Package size={16} aria-hidden />
          <span>{name}<small>{startDate && releaseDate ? short(startDate) + ' – ' + short(releaseDate)
            : startDate ? short(startDate) + t(' 开始') : releaseDate ? short(releaseDate) + t(' 发布') : t('未定日期')}</small></span>
          {value === id && <Check size={14} aria-hidden />}
        </button>)}
      <button type="button" className={styles.version} aria-pressed={value === 0} disabled={busy} onClick={() => changeValue(0)}>
        <PackageMinus size={16} aria-hidden />
        <span>{t('移出版本')}<small>{t('保留原计划日')}</small></span>
        {value === 0 && <Check size={14} aria-hidden />}
      </button>
    </div>
    <PoolDatePolicy version={data.versions.find(v => v.id === value)} plan={plan} />
  </>
}

function PreviewRow({ plan, row, hidden, remove }: { plan: Plan, row: Row, hidden: boolean, remove?: () => void }) {
  const { req, changed, plannedDate, block, gap, invalidDate } = row
  const prior = plan.original.get(req.id)
  const slot = [req.plannedStartTime, req.plannedEndTime].filter(Boolean).join('–')
  const dateChanged = plannedDate !== (req.plannedDate || '')
  const keep = plan.dates === 'keep' || (req.parentId && req.state === 'done' && !plan.includeCompleted)
  const delta = !!plan.target && changed && (plan.field !== 'versionId' || req.versionId !== plan.value)
  const before = plan.source(req)
  const after = plan.field === 'versionId' && !plan.value ? t('未入版') : plan.target?.label
  return <li className={styles.row}>
    <div className={styles.issue}>
      <StateGlyph state={req.state} />
      <div>
        <strong>{req.parentId ? t('子任务 · ') : ''}{req.title}</strong>
        <div className={styles.meta}>
          <code>{req.key}</code>
          {hidden && <span className="text-warning-soft-foreground">{t('筛选外')}</span>}
          {plan.field === 'versionId' && <span className={invalidDate && !dateChanged ? 'text-warning-soft-foreground' : undefined}>
            <CalendarDays size={12} className="me-1 inline" aria-hidden />
            {req.plannedDate || t('未定日期')}{slot && ' ' + slot}
            {dateChanged ? ' → ' + (plannedDate ? [plannedDate, slot].filter(Boolean).join(' ') : t('未定日期'))
              : invalidDate && ' · ' + (keep ? t('保留原日期') : t('超出范围'))}
          </span>}
          {plan.stale && prior && <span>{t('原值')} {plan.source(prior)} · {prior.plannedDate || t('未定日期')}</span>}
          {!remove && !!req.parentId && <span>{t('随主需求调整')}</span>}
          {block ? <span className="text-danger">{block}</span> : gap && changed && <span className="text-warning-soft-foreground">{req.assignee} · {gap}</span>}
        </div>
      </div>
    </div>
    <Tip content={delta ? before + ' → ' + after : before}>
      <span className={styles.delta}>
        {plan.field === 'versionId' && req.versionId ? versionLabel(before) : before}
        {delta && <> → <b>{plan.field === 'versionId' && plan.value ? versionLabel(after || '') : after}</b></>}
      </span>
    </Tip>
    {remove && <Button type="button" size="icon-xs" variant="ghost" title={t('取消选择 {0}', req.key)} disabled={plan.busy} onClick={remove}><X aria-hidden /></Button>}
  </li>
}

interface Props {
  plan: Plan
  data: Workspace
  ids: number[]
  visibleIds?: ReadonlySet<number>
  onSelectionChange?: (ids: Set<number>) => void
  paneToggle?: ReactNode
  footer: ReactNode
}

export function BatchLayout({ plan, data, ids, visibleIds, onSelectionChange, paneToggle, footer }: Props) {
  const [limit, setLimit] = useState(50)
  const { details, roots, busy, field, changeField, target } = plan
  const selected = new Set(ids)
  const hidden = new Set(details.filter(({ req }) => visibleIds && !visibleIds.has(req.parentId || req.id)).map(row => row.req.id))
  const outside = ids.filter(id => hidden.has(id)).length
  const movesTree = field === 'versionId' || field === 'businessLineId'
  const groups = target ? [
    { label: t('将调整'), items: details.filter(d => d.changed) },
    { label: t('保持不变'), items: details.filter(d => !d.changed) },
  ] : [{ label: t('当前值'), items: details }]
  function remove(id: number) {
    const next = new Set(ids)
    next.delete(id)
    if (movesTree) for (const { req } of details) if (req.parentId === id) next.delete(req.id)
    onSelectionChange?.(next)
  }
  return <section className={styles.shell} aria-label={t('批量调整预览')} aria-busy={busy}>
    <header className={styles.header}>
      {paneToggle}
      <h2>{t('变更预览')}</h2>
      <Tabs value={field} onValueChange={changeField} className="min-w-0">
        <TabsList aria-label={t('调整字段')} className="[&_.tabs__tab]:h-7 [&_.tabs__tab]:px-2 [&_.tabs__tab]:text-xs">
          {Object.entries(fields).map(([key, text]) => <TabsTrigger key={key} disabled={busy} value={key}>{text}</TabsTrigger>)}
        </TabsList>
      </Tabs>
    </header>
    <div className={styles.layout}>
      <ScrollArea className={styles.preview} viewportProps={{ size: 0, className: styles.previewInner }}>
        {!details.length ? <div className={styles.empty}>
          <ListChecks size={26} aria-hidden /><strong>{t('尚未选择需求')}</strong>{t('先在队列中勾选需求')}
        </div> : <>
          {details.length > roots && <p className="text-muted">{t('{0} 条主需求', roots)} · {t('{0} 条子任务', details.length - roots)}</p>}
          {outside > 0 && onSelectionChange && <Button type="button" size="xs" variant="secondary" disabled={busy}
            onClick={() => onSelectionChange(new Set(ids.filter(id => !hidden.has(id))))}>
            {t('取消选择筛选外的 {0} 条', outside)}
          </Button>}
          {groups.map(({ label, items }, index) => items.length > 0 && <div key={label} className={styles.group}>
            <h3>{label} · {items.length}</h3>
            <ul aria-label={label}>{items.slice(0, Math.max(0, limit - (index ? groups[0].items.length : 0))).map(row => {
              const followsParent = movesTree && !!row.req.parentId && selected.has(row.req.parentId)
              return <PreviewRow key={row.req.id} row={row} plan={plan} hidden={hidden.has(row.req.id)}
                remove={onSelectionChange && !followsParent ? () => remove(row.req.id) : undefined} />
            })}</ul>
          </div>)}
          {details.length > limit && <Button size="xs" variant="ghost" onClick={() => setLimit(limit + 50)}>{t('显示更多需求')}</Button>}
        </>}
      </ScrollArea>
      <aside className={styles.plan}>
        <ScrollArea className={styles.choices} viewportProps={{ size: 0, className: styles.choiceInner }}>
          <h3>{t('目标{0}', fields[field])}</h3>
          <BatchTarget plan={plan} data={data} />
        </ScrollArea>
        {footer}
      </aside>
    </div>
  </section>
}
