import { t } from '@/lib/i18n'
import { Layers, ListFilter, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { DirectionDot } from '../shared/direction-badge'
import { useHasWideWorkspaceHeader, useHasWorkspaceHeader, WorkspaceHeaderSlot } from '../shell/workspace-header-layout'
import headerStyles from '../shell/workspace-header.module.scss'
import { directionTitle, statuses, views, type BoardView, type HealthFilter } from './dashboard-data'
import styles from './dashboard.module.scss'

interface Props {
  view: BoardView
  direction: string
  status: HealthFilter
  directions: string[]
  counts: Record<HealthFilter, number>
  onView: (view: BoardView) => void
  onStatus: (status: HealthFilter) => void
  onDirection: (name: string) => void
  onCreate: () => void
  onCreateDirection?: () => void
}

export function DashboardToolbar(props: Props) {
  const { view, status, direction, directions, counts, onCreate, onCreateDirection } = props
  const hasHeader = useHasWorkspaceHeader()
  const inlineFilters = useHasWideWorkspaceHeader()
  const tabsNode = (
    <Tabs className={styles.views} variant="secondary" aria-label={t('交付视图切换')} value={view} onValueChange={key => props.onView(key as BoardView)}>
      <TabsList aria-label={t('看板视图')} className={styles.tabs}>
        {Object.entries(views).map(([key, label]) => (
          <TabsTrigger key={key} value={key} className={styles.tab} data-board-view={key}>
            <span className={styles.tabLabel}>{label}</span>
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  )
  const filtersNode = (
    <>
      <Select aria-label={t('按业务线筛选')} value={direction ? 'line:' + direction : 'all'}
        onValueChange={key => props.onDirection(key === 'all' ? '' : key.slice(5))}>
        <SelectTrigger className={styles.filter} data-active={!!direction}>
          <Layers size={14} aria-hidden /><SelectValue className={styles.filterValue}><span className="truncate">{direction ? directionTitle(direction) : t('全部业务')}</span></SelectValue>
        </SelectTrigger>
        <SelectContent className={styles.options}>
          <SelectItem value="all">{t('全部业务')}</SelectItem>
          {directions.map(name => <SelectItem key={name} value={'line:' + name} textValue={directionTitle(name)}>
            <DirectionDot direction={name} /><span className="truncate">{directionTitle(name)}</span>
          </SelectItem>)}
        </SelectContent>
      </Select>
      <Select aria-label={t('按版本健康筛选')} value={status} onValueChange={key => props.onStatus(key as HealthFilter)}>
        <SelectTrigger className={styles.filter} data-active={status !== 'all'}>
          <ListFilter size={14} aria-hidden /><SelectValue className={styles.filterValue}>{statuses[status]}</SelectValue>
        </SelectTrigger>
        <SelectContent className={styles.options}>
          {(Object.keys(statuses) as HealthFilter[]).map(key =>
            <SelectItem value={key} key={key} textValue={statuses[key]}>
              {statuses[key]}<span className="ms-auto font-mono text-xs text-muted">{counts[key]}</span>
            </SelectItem>)}
        </SelectContent>
      </Select>
      {!inlineFilters && onCreateDirection && <Button type="button" size="xs" variant={hasHeader ? 'ghost' : 'secondary'} className={`${styles.addLine} rounded-full`}
        onClick={onCreateDirection}><Plus aria-hidden />{t('新建业务线')}</Button>}
    </>
  )
  const actionsNode = (
    <>
      {inlineFilters && filtersNode}
      {inlineFilters && onCreateDirection && <Button type="button" size="xs" variant="ghost" className={`${styles.addLine} rounded-full text-muted hover:text-foreground`}
        onClick={onCreateDirection}><Plus aria-hidden />{t('新建业务线')}</Button>}
      <Button type="button" size="xs" className="rounded-full" onClick={onCreate}><Plus aria-hidden />{t('新建版本')}</Button>
    </>
  )

  if (hasHeader) {
    return <>
      <WorkspaceHeaderSlot tabs={tabsNode} actions={actionsNode} />
      {!inlineFilters && <div className={headerStyles.filterBar}>{filtersNode}</div>}
    </>
  }

  return <header className={styles.tools}>
    {tabsNode}
    <div className={styles.controls}>
      {filtersNode}
      {actionsNode}
    </div>
  </header>
}
