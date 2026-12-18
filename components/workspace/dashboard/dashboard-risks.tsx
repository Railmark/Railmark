import { ArrowUpRight, CalendarDays, ChevronDown, ChevronLeft, ChevronRight, Focus } from 'lucide-react'
import { useState, type CSSProperties } from 'react'
import { Button } from '../../ui/button'
import { dateLabel, dueLabel, type Preview, type Row } from './dashboard-data'
import { Directions, Fold, Health, IssueState, IssueSummary, Person, previewLimit, useOwner } from './dashboard-parts'
import styles from './dashboard-risks.module.scss'

interface Props {
  risks: Row[]
  today: string
  open: boolean
  toggle: () => void
  locate: (id: number) => void
  preview: (target: Preview) => void
}

function Gauge({ done, total }: Row) {
  if (!total) return <span className="text-xs text-muted">暂无需求</span>
  const segment = 100 / total
  const gap = total <= 24 ? Math.min(3.5, segment / 2) : 0
  return <span className={styles.gauge} role="img" aria-label={`已完成 ${done} / ${total} 项需求`}>
    <svg viewBox="0 0 80 80" fill="none" strokeWidth="4" strokeLinecap={gap ? 'round' : 'butt'} aria-hidden>
      <circle cx="40" cy="40" r="36" pathLength="100" stroke="var(--board-rail)"
        strokeDasharray={`${segment - gap} ${gap}`} />
      {gap ? Array.from({ length: done }, (_, index) => <circle key={index} cx="40" cy="40" r="36" pathLength="100"
        stroke="currentColor" strokeDasharray={`${segment - gap} 100`} strokeDashoffset={-segment * index} />)
        : <circle cx="40" cy="40" r="36" pathLength="100" stroke="currentColor" strokeDasharray={`${100 * done / total} 100`} />}
    </svg>
    <span><strong>{done}</strong> / {total}</span><span>已完成</span>
  </span>
}

function RiskCard({ row, today, locate, preview }: Pick<Props, 'today' | 'locate' | 'preview'> & { row: Row }) {
  const { version, pending } = row
  const owner = useOwner(version)
  const versionId = version.id
  return <article className={styles.card} data-late={version.health === 'off_track'}>
    <div className={styles.summary}>
      <div className={styles.date}>
        <Health version={version} />
        {version.releaseDate ? <>计划发布 {dateLabel(version.releaseDate)}<span>{dueLabel(version, today)}</span></> : '未排期'}
      </div>
      <div className={styles.title}>
        <h3><button type="button" title={version.name} onClick={() => preview({ versionId })}>
          <span className="truncate">{version.name}</span><ArrowUpRight aria-hidden size={15} />
        </button></h3>
        <button type="button" className={styles.locate} aria-label={`定位 ${version.name}`} onClick={() => locate(versionId)}>
          <Focus size={13} aria-hidden /><span>定位</span>
        </button>
      </div>
      <div className={styles.meta}><span>负责人</span><Person name={owner} />{!!row.directions.length && <Directions row={row} />}</div>
      <Gauge {...row} />
    </div>
    <div className={styles.details}>
      <div className={styles.columns}>
        <IssueSummary row={row} preview={preview} risk />
        <span>经办人</span><span>状态</span>
      </div>
      {pending.slice(0, previewLimit).map(item => <button type="button" key={item.id} id={`dashboard-risk-${item.id}`}
        className={styles.ticket} onClick={() => preview({ versionId, issueId: item.id })}>
        <span><span className="font-mono text-muted">{item.key}</span><span className="truncate" title={item.title}>{item.title}</span></span>
        <span className="truncate" title={item.assignee}>{item.assignee || '未指派'}</span><IssueState item={item} />
      </button>)}
      {!pending.length && <p className="py-2 text-muted">当前范围没有未完成需求，风险标记来自版本。</p>}
    </div>
  </article>
}

export function DashboardRisks({ risks, today, open, toggle, locate, preview }: Props) {
  const [page, setPage] = useState(0)
  const pages = Math.ceil(risks.length / 2)
  if (!pages) return null
  const current = Math.min(page, pages - 1)
  const visible = risks.slice(current * 2, current * 2 + 2)
  const maxRows = risks.reduce((n, row) => Math.max(n, Math.min(previewLimit, row.pending.length)), 1)
  return <section className={styles.risks} aria-label="需关注的版本">
    <div className={styles.header}>
      <h2>需关注的版本</h2><span className="font-mono text-muted">{risks.length}</span>
      {!open && <div className={styles.brief}>{risks.slice(0, 2).map(({ version }) =>
        <button type="button" key={version.id} onClick={() => locate(version.id)} aria-label={`定位 ${version.name}`}>
          <Health version={version} /><span className="truncate">{version.name}</span>
        </button>)}</div>}
      <span className="flex-1" />
      {open && pages > 1 && <div className="flex items-center">
        <Button size="icon-xs" variant="ghost" aria-label="上一组风险" disabled={!current} onClick={() => setPage(current - 1)}><ChevronLeft /></Button>
        <span aria-live="polite">{current + 1}/{pages}</span>
        <Button size="icon-xs" variant="ghost" aria-label="下一组风险" disabled={current + 1 >= pages} onClick={() => setPage(current + 1)}><ChevronRight /></Button>
      </div>}
      <span className={styles.today}><CalendarDays size={14} aria-hidden />今天 · {dateLabel(today)}</span>
      <Button variant="ghost" size="xs" aria-label={open ? '收起风险区' : '展开风险区'} aria-expanded={open}
        aria-controls="dashboard-risks" onClick={toggle}>{open ? '收起' : '展开'}<ChevronDown className={open ? 'rotate-180' : ''} aria-hidden /></Button>
    </div>
    <Fold open={open} id="dashboard-risks">
      <div className={styles.pair} style={{ '--risk-rows': maxRows } as CSSProperties}>{visible.map(row =>
        <RiskCard key={row.version.id} row={row} today={today} locate={locate} preview={preview} />)}</div>
    </Fold>
  </section>
}
