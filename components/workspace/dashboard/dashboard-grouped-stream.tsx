import { t } from '@/lib/i18n'
import { ArrowRight, ArrowUpRight, CalendarDays } from 'lucide-react'
import type { CSSProperties } from 'react'
import { Button } from '@/components/ui/button'
import { dateLabel, directionTitle, type Preview, type Row } from './dashboard-data'
import { Direction, Health, IssueState, Meter, Person, useOwner } from './dashboard-parts'
import styles from './dashboard-stream.module.scss'

interface Props {
  names: string[]
  groups: Map<string, Row[]>
  selected: number
  selectedDirection: string
  preview: (target: Preview) => void
  choose: (name: string) => void
  onDirection?: (name: string) => void
  showList: () => void
  rows: Row[]
}

function GroupVersion({ row, direction, selected, selectedDirection, preview }:
  Pick<Props, 'selected' | 'selectedDirection' | 'preview'> & { row: Row, direction: string }) {
  const { version, pending, done, total } = row
  const owner = useOwner(version)
  const open = (issueId?: number) => preview({ versionId: version.id, direction, issueId })
  const active = selected === version.id && selectedDirection === direction
  const related = selected === version.id && !selectedDirection
  return <article data-active={active} data-related={related} className={styles.card}>
    <button type="button" className={styles.cardTitle} data-version={version.id} title={version.name} onClick={() => open()}
      aria-current={active ? 'true' : undefined}>
      <span className="flex items-center justify-between gap-2">
        <span className="truncate" title={version.name}>{version.name}</span><Health version={version} />
      </span>
      <span className="sr-only">{directionTitle(direction)}{t('，预览版本')}</span>
      <span className="flex items-center gap-3 font-mono">
        <Meter done={done} total={total} /><span aria-hidden className="shrink-0">{done}/{total}</span>
      </span>
    </button>
    {pending.slice(0, 2).map(item => <button type="button" className={styles.task} key={item.id}
      id={`dashboard-business-${item.id}`} onClick={() => open(item.id)}>
      <span title={item.title} className="truncate">{item.title}</span><IssueState item={item} />
    </button>)}
    {!pending.length && <p className={styles.complete}>{done === total ? t('全部完成') : t('暂无未完成需求')}</p>}
    <div className={styles.cardFoot}>
      <Person name={owner} />
      {pending.length > 2 && <button type="button" className={styles.more} onClick={() => open()}
        aria-label={t('还有 {0} 项未完成，查看全部需求', pending.length - 2)}>
        {t('另')} {pending.length - 2} {t('项未完成')} <ArrowRight size={13} /></button>}
      <span className="ml-auto inline-flex shrink-0 items-center gap-1"><CalendarDays size={12} />{dateLabel(version.releaseDate)}</span>
    </div>
  </article>
}

export function DashboardGroupedStream({ names, groups, rows, selected, selectedDirection, preview, onDirection, choose, showList }: Props) {
  const empty = rows.filter(row => !row.total).length
  const tracks = 1 + Math.max(0, ...[...groups.values()].map(versions => versions.length))
  return <section>
    <div className={`${styles.heading} ${styles.boardHeading}`}><h2>{t('按业务线分组')}</h2>
      <span className="text-muted">{t('{0} 条业务线', groups.size)} · {t('{0} 个版本', rows.length)} · {t('{0} 项需求', rows.reduce((n, r) => n + r.total, 0))}</span>
      {!!empty && !!groups.size && <Button className="ms-auto" size="xs" variant="ghost" onClick={showList}>
        {t('{0} 个版本暂无需求，查看版本列表', empty)} <ArrowRight /></Button>}
    </div>
    {!groups.size && <div className={styles.noGroups}>
      <p>{t('当前范围的 {0} 个版本暂无需求，添加需求后会按业务线显示。', empty)}</p>
      <Button size="xs" variant="outline" onClick={showList}>{t('查看版本列表')} <ArrowRight /></Button>
    </div>}
    <div className={styles.groups} style={{ '--tracks': tracks } as CSSProperties}>
      {names.map(name => {
        const versions = groups.get(name)
        if (!versions) return null
        return <section className={styles.lane} key={name} aria-label={directionTitle(name)}>
          <div className={styles.laneHead}>
            <button type="button" onClick={() => choose(name)} aria-label={t('筛选业务线 {0}', directionTitle(name))}>
              <Direction name={name} /><span className="font-mono text-muted">
                {versions.reduce((n, v) => n + v.done, 0)} / {versions.reduce((n, v) => n + v.total, 0)}
              </span>
            </button>
            {onDirection && <Button variant="ghost" size="icon-xs" title={t('进入{0}看板', directionTitle(name))} onClick={() => onDirection(name)}><ArrowUpRight /></Button>}
          </div>
          {versions.map(row => <GroupVersion key={row.version.id} row={row} direction={name} selected={selected}
            selectedDirection={selectedDirection} preview={preview} />)}
        </section>
      })}
    </div>
  </section>
}
