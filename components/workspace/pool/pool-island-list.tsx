'use client'

import { Disclosure } from '@heroui/react/disclosure'
import { ArrowDownWideNarrow } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Select, SelectContent, SelectItem, SelectTrigger } from '@/components/ui/select'
import { UNASSIGNED_DIRECTION } from '@/lib/business-lines'
import { useTeamStore } from '@/lib/cloud/team-store'
import { priorityLabel, requirementStateLabel } from '@/lib/constants'
import { t } from '@/lib/i18n'
import type { Requirement, Workspace } from '@/lib/mygo'
import { buildSubIssueMap } from '@/lib/workspace-data'
import { groupRequirements } from '../requirement/requirement-list'
import { DirectionDot } from '../shared/direction-badge'
import { directions } from '../version/requirement-filters'
import { dateOptions, VersionExtraFilters } from '../version/version-extra-filters'
import type { VersionFilters } from '../version/version-list-state'
import { useQueueBots } from './pool-queue-ticket'
import type { ChangeFilter } from './pool-toolbar'
import { PoolIslandRow } from './pool-island-row'
import { QueueEmpty, QueueSearch } from './queue-search'
import type { PoolOrder } from './use-pool-rows'
import styles from './pool-island-list.module.scss'

export function PoolIslandList({
  data,
  groups,
  selected,
  summary,
  attention,
  hasIssues,
  order,
  onSort,
  hasRows,
  filters,
  onFilter,
  onRead,
  onClear,
  onScheduled,
  empty,
}: {
  data: Workspace
  groups: ReturnType<typeof groupRequirements>
  selected: number
  summary: ReturnType<typeof directions>
  attention: number
  hasIssues: boolean
  order: PoolOrder
  onSort: (value: PoolOrder) => void
  hasRows: boolean
  filters: VersionFilters
  onFilter: ChangeFilter
  onRead: (item: Requirement) => void
  onClear: () => void
  onScheduled: (message: string) => void
  empty: boolean
}) {
  const actors = useTeamStore(s => s.actors)
  const squads = useTeamStore(s => s.squads)
  const bots = useQueueBots()
  const children = useMemo(() => buildSubIssueMap(data.requirements), [data.requirements])
  const versions = useMemo(() => new Map(data.versions.map(v => [v.id, v])), [data.versions])
  const [limit, setLimit] = useState(50)
  const [folded, setFolded] = useState(new Set<string>())
  const [moreOpen, setMoreOpen] = useState(false)
  const anchor = useRef<HTMLDivElement>(null)

  const lines = [
    { key: 'all', name: t('全部业务线') },
    ...summary.list,
    ...(summary.hasUnassigned ? [{ key: UNASSIGNED_DIRECTION, name: t('未归属业务线') }] : []),
  ]
  const versionOptions = [{ id: -1, name: t('全部版本') }, { id: 0, name: t('未入版') }, ...data.versions]
  const activeVersion = versionOptions.find(v => v.id === filters.targetVersionId)

  const activeChips: [string, Partial<VersionFilters>][] = []
  if (filters.targetVersionId >= 0) activeChips.push([activeVersion?.name || t('待核对'), { targetVersionId: -1 }])
  if (filters.direction !== 'all') activeChips.push([lines.find(l => l.key === filters.direction)?.name || filters.direction, { direction: 'all' }])
  if (filters.waiting) activeChips.push([t('待产品确认'), { waiting: false }])
  if (filters.priority !== 'all') activeChips.push([t('优先级 · ') + priorityLabel(filters.priority), { priority: 'all' }])
  if (filters.state !== 'open') activeChips.push([filters.state === 'all' ? t('全部状态') : requirementStateLabel(filters.state), { state: 'open' }])
  if (filters.dateStatus !== 'all') activeChips.push([dateOptions.find(o => o.value === filters.dateStatus)?.label || t('计划日'), { dateStatus: 'all' }])
  if (filters.actorId) activeChips.push([actors.find(a => a.id === filters.actorId)?.displayName || t('待核对'), { actorId: 0 }])
  if (filters.squadId) activeChips.push([squads.find(s => s.id === filters.squadId)?.name || t('待核对小队'), { squadId: 0 }])
  if (filters.projectId) activeChips.push([data.projects.find(p => p.id === filters.projectId)?.name || t('待核对项目'), { projectId: 0 }])
  if (filters.showIssues) activeChips.push([hasIssues ? t('仅看 Git 异常') : t('仅看未合入分支'), { showIssues: false }])

  const visible = groups.filter(g => !folded.has(g.key)).flatMap(g => g.items)
  const totalCount = groups.reduce((acc, g) => acc + g.items.length, 0)
  const selectedIdx = visible.findIndex(r => r.id === selected)
  let remaining = Math.max(limit, selectedIdx + 1)

  const sortLabel = order === 'date' ? t('计划日从早到晚') : order === 'state' ? t('需求状态') : t('优先级从高到低')

  return (
    <div className={styles.container}>
      <div className={styles.tray}>
        <div className={styles.toolbar}>
          <div className={styles.toolbarLead}>
            <div className={styles.searchWrap}>
              <QueueSearch
                anchor={anchor}
                floating
                query={filters.query}
                onFilter={onFilter}
                active={activeChips}
                onMore={() => setMoreOpen(true)}
                controls={hasRows && (
                  <Select aria-label={t('排序')} value={order} className={styles.order} onValueChange={v => onSort(v as PoolOrder)}>
                    <SelectTrigger aria-label={t('排序')} data-active={order !== 'priority'}>
                      <ArrowDownWideNarrow size={14} aria-hidden />
                    </SelectTrigger>
                    <SelectContent align="end" className="min-w-40" aria-label={sortLabel}>
                      <SelectItem value="priority">{t('优先级从高到低')}</SelectItem>
                      <SelectItem value="date">{t('计划日从早到晚')}</SelectItem>
                      <SelectItem value="state">{t('需求状态')}</SelectItem>
                    </SelectContent>
                  </Select>
                )}
              >
                <VersionExtraFilters
                  pool
                  iconOnly
                  queue={{ versions: versionOptions, lines, open: moreOpen, setOpen: setMoreOpen, anchor }}
                  activeSummary={activeChips.map(([name]) => name).join(' · ')}
                  directions={summary.list}
                  hasUnassignedDirection={summary.hasUnassigned}
                  attentionCount={attention}
                  hasGitErrors={hasIssues}
                  actors={actors}
                  squads={squads}
                  filters={filters}
                  projects={data.projects}
                  onFilter={onFilter}
                  activeExtrasCount={activeChips.length}
                  mobileExtraCount={activeChips.length}
                />
              </QueueSearch>
            </div>
          </div>

          <div className={styles.lineStrip} role="group" aria-label={t('按业务线筛选')}>
            {lines.map(line => {
              const active = filters.direction === line.key
              return (
                <button
                  key={line.key}
                  type="button"
                  className={styles.linePill}
                  data-active={active || undefined}
                  aria-pressed={active}
                  onClick={() => onFilter({ direction: line.key })}
                >
                  {line.key !== 'all' && <DirectionDot direction={line.key === UNASSIGNED_DIRECTION ? '' : line.key} className="size-1.5" />}
                  <span>{line.name}</span>
                </button>
              )
            })}
          </div>

          <div className={styles.toolbarMeta}>
            <span>{t('共 {0} 条', totalCount)}</span>
          </div>
        </div>

        <div className={styles.sheet}>
          <ScrollArea className={styles.scroll} viewportProps={{ size: 0, className: styles.viewport }}>
            {groups.map(group => {
              const isFolded = folded.has(group.key)
              const items = isFolded ? [] : group.items.slice(0, remaining)
              remaining -= items.length
              if (!items.length && !isFolded) return null
              return (
                <Disclosure
                  key={group.key}
                  isExpanded={!isFolded}
                  onExpandedChange={expanded => {
                    const next = new Set(folded)
                    if (expanded) next.delete(group.key)
                    else next.add(group.key)
                    setFolded(next)
                  }}
                >
                  <Disclosure.Heading level={3} className={styles.groupHeading}>
                    <Disclosure.Trigger className={styles.groupHead}>
                      <Disclosure.Indicator className={styles.groupChevron} />
                      <span className="truncate">{group.label}</span>
                      <span className={styles.groupCount}>{group.items.length}</span>
                    </Disclosure.Trigger>
                  </Disclosure.Heading>
                  <Disclosure.Content inert={isFolded}>
                    {items.map(item => (
                      <PoolIslandRow
                        key={item.id}
                        item={item}
                        data={data}
                        version={versions.get(item.versionId)}
                        subIssues={children.get(item.id)}
                        bot={bots.get(item.id)}
                        selected={selected === item.id}
                        onRead={onRead}
                        onScheduled={onScheduled}
                        onKeyNav={key => {
                          const next = visible[visible.indexOf(item) + (key === 'ArrowUp' ? -1 : 1)]
                          if (!next) return
                          document.getElementById('requirement-link-' + next.id)?.focus()
                        }}
                      />
                    ))}
                  </Disclosure.Content>
                </Disclosure>
              )
            })}

            {remaining === 0 && visible.length > Math.max(limit, selectedIdx + 1) && (
              <Button size="xs" variant="ghost" className="mt-2 w-full" onClick={() => setLimit(Math.max(limit, selectedIdx + 1) + 50)}>
                {t('显示更多需求')}
              </Button>
            )}

            {!groups.length && (
              <div className={styles.empty}>
                <QueueEmpty filters={filters} empty={empty} onClear={onClear} onFilter={onFilter} />
                {!empty && (
                  <Button size="xs" variant="ghost" className="text-accent-soft-foreground" onClick={onClear}>
                    {t('查看全部需求')}
                  </Button>
                )}
              </div>
            )}
          </ScrollArea>
        </div>
      </div>
    </div>
  )
}
