import { ChevronLeft, Layers, ListChecks, Package, Plus, Search, X } from 'lucide-react'
import { UNASSIGNED_DIRECTION } from '../../../lib/business-lines'
import { useTeamStore } from '../../../lib/cloud/team-store'
import { priorityLabel, requirementCategoryLabel, requirementStateLabel } from '../../../lib/constants'
import type { Workspace } from '../../../lib/mygo'
import { Button } from '../../ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select'
import { Tabs, TabsList, TabsTrigger } from '../../ui/tabs'
import ui from '../dashboard/dashboard.module.scss'
import { directions } from '../version/requirement-filters'
import { dateOptions, VersionExtraFilters } from '../version/version-extra-filters'
import { poolFilters, type VersionFilters } from '../version/version-list-state'
import styles from './pool.module.scss'

export const views = { list: '评审队列', board: '状态看板', calendar: '双周日历' }
export type View = keyof typeof views
export type ChangeFilter = (patch: Partial<VersionFilters>) => void

export function PoolToolbar({ data, filters, onFilter, onView, summary, attention, hasIssues, onCreate, draft, composing,
  batch, selected, onBatch, canBatch, readOnly, reading }: {
  data: Workspace, filters: VersionFilters, onFilter: ChangeFilter, onView: (view: View) => void,
  summary: ReturnType<typeof directions>, attention: number, hasIssues: boolean, onCreate: () => void, draft: boolean, composing: boolean,
  reading: boolean, batch: boolean, selected: number, onBatch: () => void, canBatch: boolean, readOnly: boolean
}) {
  const actors = useTeamStore(s => s.actors)
  const squads = useTeamStore(s => s.squads)
  const { targetVersionId, direction, waiting, priority, category, dateStatus, actorId, projectId, squadId, showIssues, state } = filters
  const extras: [string, Partial<VersionFilters>][] = []
  if (waiting) extras.push(['待产品确认', { waiting: false }])
  if (priority !== 'all') extras.push(['优先级 · ' + priorityLabel(priority), { priority: 'all' }])
  if (category !== 'all') extras.push([requirementCategoryLabel(category), { category: 'all' }])
  if (state !== 'open') extras.push([state === 'all' ? '全部状态' : requirementStateLabel(state), { state: 'open' }])
  if (dateStatus !== 'all') extras.push([dateOptions.find(o => o.value === dateStatus)?.label || '计划日', { dateStatus: 'all' }])
  if (actorId) extras.push([actorId === -1 ? '未指派' : actorId === -2 ? '待认领关联' :
    (actors.find(a => a.id === actorId)?.displayName || '待核对') + ' #' + actorId, { actorId: 0 }])
  if (squadId) extras.push([squadId === -1 ? '未分配小队' : squads.find(s => s.id === squadId)?.name || '待核对小队', { squadId: 0 }])
  if (projectId) extras.push([data.projects.find(p => p.id === projectId)?.name || '待核对项目', { projectId: 0 }])
  if (showIssues) extras.push([hasIssues ? '仅看 Git 异常' : '仅看未合入分支', { showIssues: false }])
  const lines = [{ key: 'all', name: '全部业务线' }, ...summary.list,
    ...(summary.hasUnassigned ? [{ key: UNASSIGNED_DIRECTION, name: '未归属业务线' }] : [])]
  const versions = [{ id: -1, name: '全部版本' }, { id: 0, name: '待排期' }, ...data.versions]
  const version = versions.find(v => v.id === targetVersionId)
  if (direction !== 'all') extras.push(['业务线 · ' + (lines.find(l => l.key === direction)?.name || direction), { direction: 'all' }])
  const count = extras.length
  return <>
    <header className={ui.tools} data-reading={reading}>
      <Tabs className={ui.views} variant="secondary" value={filters.viewMode} onValueChange={key => onView(key as View)}>
        <TabsList aria-label="需求池视图" className={ui.tabs}>
          {Object.entries(views).map(([key, label]) => <TabsTrigger value={key} key={key} className={ui.tab}>
            <span className={ui.tabLabel}>{label}</span>
          </TabsTrigger>)}
        </TabsList>
      </Tabs>
      <div className={styles.controls}>
        <label className={styles.search}><Search size={13} aria-hidden />
          <input type="text" aria-label="搜索需求池" placeholder="搜索编号、需求或经办人" value={filters.query}
            onChange={e => onFilter({ query: e.target.value })} />
          {filters.query && <button type="button" aria-label="清空搜索" onClick={() => onFilter({ query: '' })}><X size={14} /></button>}
        </label>
        <Select aria-label="按版本筛选" value={String(targetVersionId)} onValueChange={id => onFilter({ targetVersionId: +id })}>
          <SelectTrigger className={ui.filter} data-active={targetVersionId >= 0}>
            <Package size={13} aria-hidden /><SelectValue className={ui.filterValue}>
              <span className="truncate" title={version?.name}>{version?.name.split(' ')[0] || '待核对'}</span>
            </SelectValue>
          </SelectTrigger>
          <SelectContent className={ui.options}>{versions.map(v => <SelectItem value={String(v.id)} key={v.id} textValue={v.name}>{v.name}</SelectItem>)}</SelectContent>
        </Select>
        <Select aria-label="按业务线筛选" className={styles.lineFilter} value={direction} onValueChange={direction => onFilter({ direction })}>
          <SelectTrigger className={ui.filter} data-active={direction !== 'all'}>
            <Layers size={13} aria-hidden /><SelectValue className={ui.filterValue} />
          </SelectTrigger>
          <SelectContent className={ui.options}>{lines.map(l => <SelectItem value={l.key} key={l.key} textValue={l.name}>{l.name}</SelectItem>)}</SelectContent>
        </Select>
        <VersionExtraFilters pool directions={summary.list} hasUnassignedDirection={summary.hasUnassigned}
          attentionCount={attention} hasGitErrors={hasIssues} actors={actors} squads={squads} filters={filters}
          projects={data.projects} onFilter={onFilter} activeExtrasCount={extras.length} mobileExtraCount={count} />
        <div className={styles.actions}>
          {!composing && (canBatch || batch || selected > 0) &&
            <Button type="button" variant={batch ? 'outline' : 'secondary'} size="xs" onClick={onBatch}>
              {batch ? <><X aria-hidden />退出批量调整</> : <><ListChecks aria-hidden />{selected ? '继续调整 ' + selected : '批量调整'}</>}
            </Button>}
          {!batch && (!readOnly || draft) && <Button type="button" size="xs" variant={composing ? 'secondary' : 'default'}
            aria-keyshortcuts="c" onClick={onCreate}>
            {composing ? <><ChevronLeft aria-hidden />收起并保留草稿</> : <><Plus aria-hidden />{draft ? '继续新建' : '新建需求'}</>}
          </Button>}
        </div>
      </div>
    </header>
    {!!extras.length && <div className={styles.chips} data-reading={reading}>
      {extras.map(([name, patch]) => <Button key={Object.keys(patch)[0]} size="xs" variant="secondary"
        aria-label={'清除' + name} onClick={() => onFilter(patch)}>{name}<X aria-hidden /></Button>)}
      {extras.length > 1 && <Button size="xs" variant="ghost" onClick={() => onFilter({ ...poolFilters, viewMode: filters.viewMode })}>重置</Button>}
    </div>}
  </>
}
