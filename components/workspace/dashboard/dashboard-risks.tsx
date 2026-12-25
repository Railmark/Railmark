import { t } from '@/lib/i18n'
import { ArrowUpRight, CalendarDays, ChevronDown, ChevronLeft, ChevronRight, Focus, FolderGit2 } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { requirementStateLabel } from '@/lib/constants'
import { dateLabel, dueLabel, type Preview, type Row } from './dashboard-data'
import { Directions, Fold, Health, IssueState, IssueSummary, Person, useOwner } from './dashboard-parts'
import styles from './dashboard-risks.module.scss'

interface Props {
  risks: Row[]
  single: boolean
  reset: () => void
  today: string
  open: boolean
  toggle: () => void
  locate: (id: number) => void
  preview: (target: Preview) => void
}

function Gauge({ done, total }: Row) {
  if (!total) return <span className={styles.gauge}>{t('暂无需求')}</span>
  const segment = 100 / total
  const gap = total <= 24 ? Math.min(3.5, segment / 2) : 0
  return <span className={styles.gauge} role="img" aria-label={t('已完成 {0} / {1} 项需求', done, total)}>
    <svg viewBox="0 0 80 80" fill="none" strokeWidth="4" strokeLinecap={gap ? 'round' : 'butt'} aria-hidden>
      <circle cx="40" cy="40" r="36" pathLength="100" stroke="var(--board-rail)"
        strokeDasharray={`${segment - gap} ${gap}`} />
      {gap ? Array.from({ length: done }, (_, index) => <circle key={index} cx="40" cy="40" r="36" pathLength="100"
        stroke="currentColor" strokeDasharray={`${segment - gap} 100`} strokeDashoffset={-segment * index} />)
        : <circle cx="40" cy="40" r="36" pathLength="100" stroke="currentColor" strokeDasharray={`${100 * done / total} 100`} />}
    </svg>
    <span><strong>{done}</strong> / {total}</span><span>{t('已完成')}</span>
  </span>
}

const STAGE_ORDER = ['done', 'testing', 'in_progress', 'in_review', 'todo', 'backlog'] as const

function StageBreakdown({ row }: { row: Row }) {
  const counts = new Map<string, number>()
  for (const item of row.items) {
    if (item.state === 'canceled') continue
    counts.set(item.state, (counts.get(item.state) ?? 0) + 1)
  }
  const activeTotal = [...counts.values()].reduce((sum, n) => sum + n, 0)
  if (!activeTotal) return null
  const segments = STAGE_ORDER
    .map(state => ({ state, count: counts.get(state) ?? 0, label: requirementStateLabel(state) }))
    .filter(seg => seg.count > 0)
  const pendingSegments = segments.filter(seg => seg.state !== 'done')
  const highPriority = row.pending.filter(item => item.priority === 'urgent' || item.priority === 'high').length
  return (
    <div className={styles.stage} aria-label={t('需求状态分布')}>
      <div className={styles.stageHeader}>
        <span>{t('状态分布')}</span>
        {highPriority > 0
          ? <span className={styles.stageHighlight}>{t('高优未完成 {0} 项', highPriority)}</span>
          : <span>{row.pending.length ? t('待推进 {0} 项', row.pending.length) : t('全部完成')}</span>}
      </div>
      <div className={styles.stageBar} role="img" aria-label={segments.map(s => `${s.label} ${s.count}`).join('、')}>
        {segments.map(seg => (
          <span
            key={seg.state}
            className={styles.stageSegment}
            data-stage={seg.state}
            style={{ flexGrow: seg.count }}
            title={`${seg.label} ${seg.count}`}
          />
        ))}
      </div>
      <div className={styles.stageLegend}>
        {pendingSegments.length
          ? pendingSegments.map(seg => (
            <span key={seg.state} className={styles.stageItem}>
              <i className={styles.stageDot} data-stage={seg.state} aria-hidden="true" />
              {seg.label} <strong className="font-mono">{seg.count}</strong>
            </span>
          ))
          : <span className={styles.stageItem}>{t('全部需求已完成')}</span>}
      </div>
    </div>
  )
}

function RiskCard({ row, today, locate, preview }: Pick<Props, 'today' | 'locate' | 'preview'> & { row: Row }) {
  const { version, pending, projects } = row
  const owner = useOwner(version)
  const versionId = version.id
  const repos = [...projects.values()]
  return <article className={styles.card} data-late={version.health === 'off_track'}>
    <div className={styles.summary}>
      <div className={styles.summaryTop}>
        <div className={styles.date}>
          <Health version={version} />
          {version.releaseDate ? <>{t('计划发布')} {dateLabel(version.releaseDate)}<span>{dueLabel(version, today)}</span></> : t('未排期')}
        </div>
        <div className={styles.title}>
          <h3><button type="button" title={version.name} onClick={() => preview({ versionId })}>
            <span className="truncate">{version.name}</span><ArrowUpRight aria-hidden size={15} />
          </button></h3>
          <button type="button" className={styles.locate} aria-label={t('定位 {0}', version.name)} onClick={() => locate(versionId)}>
            <Focus size={13} aria-hidden /><span>{t('定位')}</span>
          </button>
        </div>
      </div>
      <StageBreakdown row={row} />
      <div className={styles.meta}>
        <span className={styles.ownerMeta}><span>{t('负责人')}</span><Person name={owner} /></span>
        {!!row.directions.length && <Directions row={row} />}
        {repos.length > 0 && (
          <Tooltip delayDuration={220}>
            <TooltipTrigger asChild>
              <span className={styles.repoCount}>
                <FolderGit2 size={12} aria-hidden />
                <span className="font-mono tabular-nums">{repos.length}</span>
              </span>
            </TooltipTrigger>
            <TooltipContent side="bottom" align="end" sideOffset={6} collisionPadding={12} showArrow={false} className="max-w-72">
              <div className="space-y-1 py-0.5 text-xs">
                <p className="text-[11px] font-medium text-muted-foreground">{t('本地项目')} · {repos.length}</p>
                <ul className="space-y-0.5 font-mono">
                  {repos.map(repo => <li key={repo} className="break-all">{repo}</li>)}
                </ul>
              </div>
            </TooltipContent>
          </Tooltip>
        )}
      </div>
      <Gauge {...row} />
    </div>
    <div className={styles.details}>
      <div className={styles.columns}>
        <IssueSummary row={row} preview={preview} risk />
        <span>{t('状态')}</span><span>{t('经办人')}</span>
      </div>
      <ScrollArea className={styles.tickets} viewportProps={{
        ...{ 'data-risk-list': '' }, className: styles.ticketViewport, size: 4,
      }}>
        {pending.map(item => <button type="button" key={item.id} id={`dashboard-risk-${item.id}`}
          className={styles.ticket} onClick={() => preview({ versionId, issueId: item.id })}>
          <span><span className="font-mono text-muted">{item.key}</span><span className="truncate" title={item.title}>{item.title}</span></span>
          <IssueState item={item} />
          <span className="truncate" title={item.assignee || t('未指派')}>{item.assignee || t('未指派')}</span>
        </button>)}
        {!pending.length && <p className="py-2 text-muted">{t('当前范围没有未完成需求，风险标记来自版本。')}</p>}
      </ScrollArea>
    </div>
  </article>
}

export function DashboardRisks({ risks, today, open, toggle, locate, preview, single, reset }: Props) {
  const region = useRef<HTMLElement>(null)
  const [first, setFirst] = useState(0)
  const [size, setSize] = useState(2)
  useLayoutEffect(() => {
    const element = region.current!
    const measure = () => setSize(Number(getComputedStyle(element).getPropertyValue('--cards-per-page')) || 2)
    const observer = new ResizeObserver(measure)
    measure()
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  const pages = Math.ceil(risks.length / size)
  const current = Math.min(Math.floor(first / size), Math.max(0, pages - 1))
  const visible = risks.slice(current * size, (current + 1) * size)
  return <section ref={region} className={styles.risks} aria-label={t('需关注的版本')}>
    <div className={styles.header}>
      <h2>{t('需关注的版本')}</h2><span className="font-mono text-muted">{risks.length}</span>
      {!open && <div className={styles.brief}>{risks.slice(0, 2).map(({ version }) =>
        <button type="button" key={version.id} onClick={() => locate(version.id)} aria-label={t('定位 {0}', version.name)}>
          <Health version={version} /><span className="truncate" title={version.name}>{version.name}</span>
        </button>)}</div>}
      <span className="flex-1" />
      {open && pages > 1 && <div className="flex items-center">
        <Button size="icon-xs" variant="ghost" aria-label={t('上一组风险')} disabled={!current} onClick={() => setFirst((current - 1) * size)}><ChevronLeft /></Button>
        <span aria-live="polite">{current + 1}/{pages}</span>
        <Button size="icon-xs" variant="ghost" aria-label={t('下一组风险')} disabled={current + 1 >= pages} onClick={() => setFirst((current + 1) * size)}><ChevronRight /></Button>
      </div>}
      <span className={styles.today}><CalendarDays size={14} aria-hidden />{t('今天 ·')} {dateLabel(today)}</span>
      <Button variant="ghost" size="xs" aria-label={open ? t('收起风险区') : t('展开风险区')} aria-expanded={open}
        aria-controls="dashboard-risks" onClick={toggle}>{open ? t('收起') : t('展开')}<ChevronDown className={`rm-chevron ${open ? '' : '-rotate-90'}`} aria-hidden /></Button>
    </div>
    <Fold open={open} id="dashboard-risks">
      <div className={styles.pair} data-single={single}>
        {visible.map(row => <RiskCard key={row.version.id} row={row} today={today} locate={locate} preview={preview} />)}
        {!pages && <div className={styles.empty} role="status">
          {t('当前筛选下没有需关注的版本')}
          <Button size="xs" variant="outline" onClick={reset}>{t('清除业务线筛选')}</Button>
        </div>}
      </div>
    </Fold>
  </section>
}
