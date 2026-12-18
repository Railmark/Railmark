import { ArrowRight } from 'lucide-react'
import type { ReactNode } from 'react'
import type { Workspace } from '../../../lib/mygo'
import { Button } from '../../ui/button'
import { ErrorLine } from '../../ui/form-parts'
import { OptionSelect } from '../../ui/option-select'
import { Tabs, TabsList, TabsTrigger } from '../../ui/tabs'
import { fields, useBatchPlan } from '../version/batch-planning'
import { adjustment, type Result } from './pool-result'
import { ConflictLink, DateConflict, Timeline } from './timeline'
import styles from './pool.module.scss'

export function PoolPlanner({ data, ids, single, children, header, onCancel, onSaved, canSkip }: {
  data: Workspace, ids: number[], single?: number, children?: ReactNode, header?: ReactNode,
  onCancel: () => void, onSaved: (result: Result) => void, canSkip?: boolean
}) {
  const batch = single === undefined
  const { field, value, dates, setDates, busy, error, options, target, details, roots, missing, changed,
    outsideCount, stale, original, blocked, source, changeValue, changeField, refresh, submit } = useBatchPlan({
    data, ids, initialVersionId: batch ? -1 : single || data.versions.find(v => v.state === 'open')?.id,
    onClose: (gap, command) => onSaved(adjustment(data, command,
      batch ? '已保存批量调整' : (data.requirements.find(r => r.id === ids[0])?.key || '需求') + ' 的版本安排已更新', gap)),
  })
  const version = data.versions.find(v => v.id === value)
  const moving = field === 'versionId'
  const showPreview = batch || details.length > 1 || stale
  const next = !batch && !single && canSkip
  const hint = !ids.length ? '先在队列中勾选需求' : !target ? '请选择目标' + fields[field]
    : !changed ? (batch ? '没有需要保存的变更' : '当前已在此版本') : batch ? `将变更 ${changed} 条，${details.length - changed} 条不变`
    : dates === 'clamp' ? `${outsideCount} 条计划日调整至版本边界` : dates === 'clear' ? `清空 ${outsideCount} 条越界计划日` : '保留原计划日'
  return <section className={styles.panel} aria-label={batch ? '批量调整预览' : '需求审阅'} aria-busy={busy}>
    {batch ? <header className={styles.bar}>
      <h2 className="me-auto">批量调整</h2>
      <Tabs value={field} onValueChange={changeField}>
        <TabsList aria-label="调整字段" className="[&_.tabs__tab]:h-7 [&_.tabs__tab]:text-xs">
          {Object.entries(fields).map(([key, text]) => <TabsTrigger key={key} disabled={busy} value={key}>{text}</TabsTrigger>)}
        </TabsList>
      </Tabs>
    </header> : header}
    <div className={`${styles.body} rm-enter`}>
      {children}
      {batch && <div className={styles.line}>
        <strong className="me-auto">{roots} 条主需求 · {details.length - roots} 条子任务</strong>
        <OptionSelect label={`目标${fields[field]}`} value={String(value)}
          className={styles.choice} onChange={id => changeValue(Number(id))} disabled={busy}
          options={[{ value: '-1', label: `选择目标${fields[field]}` }, ...options]} />
      </div>}
      {moving && <>
        <Timeline versions={data.versions} value={value} plans={details.map(d => d.req.plannedDate || '')}
          onChange={changeValue} disabled={busy}
          reset={!batch && !!single && <Button type="button" size="xs" variant={value === 0 ? 'secondary' : 'ghost'}
            disabled={busy} aria-pressed={value === 0} onClick={() => changeValue(value === 0 ? single : 0)}>
            {value === 0 ? '保留原版本' : '退回待排期'}</Button>} />
        <DateConflict version={version} items={details.map(d => d.req)} method={dates} choose={setDates} disabled={busy} />
      </>}
      {showPreview && details.length > 0 && <>
        <div className={styles.line}>
          <h3 className="me-auto">变更预览</h3>
          <span className="text-muted">{target?.label}</span>
        </div>
        <ul aria-label="调整明细" className={styles.details}>
          {details.map(({ req, block, gap, changed, invalidDate, plannedDate }) => {
            const old = original.get(req.id)
            return <li key={req.id}>
              <span><span className="font-mono text-muted">{req.key}　</span>{req.parentId ? '子任务 · ' : ''}{req.title}</span>
              <span>{stale && old && <span className="text-muted">原值 {source(old)} · {old.plannedDate || '未定日期'}　</span>}
                {source(req)}{target && (changed ? ' → ' + target.label : ' · 不变')}</span>
              {moving && <span className={invalidDate ? 'text-warning-soft-foreground' : 'text-muted'}>{req.plannedDate || '未定日期'}
                {plannedDate !== (req.plannedDate || '') && ` → ${plannedDate || '未定日期'}`}</span>}
              {(gap || block) && <span className={block ? 'text-danger' : 'text-warning-soft-foreground'}>
                {block || `${req.assignee} · ${gap}`}</span>}
            </li>
          })}
        </ul>
      </>}
    </div>
    <footer className={styles.footer}>
      {missing && <p role="alert" className="w-full text-danger">选中项已被移除，请取消并重新选择。</p>}
      {stale && <p role="alert" className="w-full text-danger">规划已更新，请核对当前值并重新预览。</p>}
      <ErrorLine message={error} />
      {outsideCount && !dates ? <ConflictLink /> : <span className="me-auto text-muted" role="status">{hint}</span>}
      {(batch || canSkip) && <Button size="xs" type="button" variant="ghost" onClick={onCancel} disabled={busy}>
        {batch ? '取消' : '暂不安排'}</Button>}
      {(stale || error) && <Button size="xs" type="button" variant="outline" disabled={busy} onClick={refresh}>重新预览</Button>}
      <Button size="xs" type="button" isPending={busy} disabled={blocked || busy} onClick={submit}>
        {batch ? '确认调整' : value === 0 ? '确认退回待排期' : !version || !changed ? '安排版本'
          : `移入 ${version.name.split(' ')[0]}${next ? ' 并继续' : ''}`}{next && <ArrowRight aria-hidden />}
      </Button>
    </footer>
  </section>
}
