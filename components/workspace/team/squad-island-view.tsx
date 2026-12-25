'use client'

import type { Selection, SortDescriptor } from 'react-aria-components'
import { CheckCircle2, Search, TriangleAlert, X } from 'lucide-react'
import { useMemo, useState, type RefObject } from 'react'
import { t } from '@/lib/i18n'
import { useWorkspace } from '@/lib/workspace-store'
import {
  SortableColumnHeader,
  Table,
  TableBody,
  TableCell,
  TableColumn,
  TableContent,
  TableHeader,
  TableRow,
  TableScrollContainer,
} from '@/components/ui/table'
import { FloatingIslandSplit } from '../shared/floating-island-tray'
import { BotCharacterAvatar } from './bot-character-avatar'
import { SquadIslandInspector } from './squad-island-inspector'
import { workflowCoverage } from './squad-workflow-rail'
import type { SquadActions, SquadView } from './squad-views'
import { computeActorWorkloads, computeSquadAvgLoad } from './workload-utils'
import styles from './team-island.module.scss'

export function SquadIslandView({
  entries, selected, query, searchRef, onQueryChange, onSelect, actions,
}: {
  entries: SquadView[]
  selected: SquadView
  query: string
  searchRef: RefObject<HTMLInputElement | null>
  onQueryChange: (value: string) => void
  onSelect: (id: number) => void
  actions: SquadActions
}) {
  const data = useWorkspace(s => s.data)
  const [sort, setSort] = useState<SortDescriptor>({ column: 'name', direction: 'ascending' })
  const workloads = useMemo(() => computeActorWorkloads(data), [data])
  const allActors = actions.actors ?? []

  const sorted = useMemo(() => {
    const dir = sort.direction === 'descending' ? -1 : 1
    return [...entries].sort((a, b) => {
      if (sort.column === 'bots') return (a.bots.length - b.bots.length) * dir
      if (sort.column === 'load') return (computeSquadAvgLoad(a.humans, workloads).avg - computeSquadAvgLoad(b.humans, workloads).avg) * dir
      if (sort.column === 'workflow') return (a.workflow?.name ?? '').localeCompare(b.workflow?.name ?? '', 'zh-CN') * dir
      return a.squad.name.localeCompare(b.squad.name, 'zh-CN') * dir
    })
  }, [entries, sort, workloads])

  function onSelectionChange(keys: Selection) {
    if (keys === 'all') return
    const first = [...keys][0]
    if (first !== undefined) onSelect(Number(first))
  }

  const toolbar = (
    <div className={styles.toolbar}>
      <div className={styles.toolbarLeft}>
        <div className={styles.searchCapsule}>
          <Search className="size-3.5 shrink-0" aria-hidden />
          <input ref={searchRef} type="search" aria-label={t('搜索小团队')} placeholder={t('搜索小团队…')}
            value={query} onChange={e => onQueryChange(e.target.value)} />
          {query && (
            <button type="button" className={styles.clearBtn} aria-label={t('清空小团队搜索')}
              onClick={() => { onQueryChange(''); requestAnimationFrame(() => searchRef.current?.focus()) }}>
              <X className="size-3" aria-hidden />
            </button>
          )}
        </div>
        <span className="shrink-0 text-xs tabular-nums text-muted">{t('{0} 个小团队', entries.length)}</span>
      </div>
    </div>
  )

  const table = (
    <Table variant="primary" className="min-h-0 flex-1">
      <TableScrollContainer>
        <TableContent aria-label={t('小团队列表')} selectionMode="single" disallowEmptySelection
          selectedKeys={new Set([String(selected.squad.id)])} onSelectionChange={onSelectionChange}
          sortDescriptor={sort} onSortChange={setSort}>
          <TableHeader>
            <TableColumn id="name" isRowHeader allowsSorting>
              {({ sortDirection }) => <SortableColumnHeader sortDirection={sortDirection}>{t('小团队与职责')}</SortableColumnHeader>}
            </TableColumn>
            <TableColumn id="bots" allowsSorting>
              {({ sortDirection }) => <SortableColumnHeader sortDirection={sortDirection}>{t('协同 3D Bot')}</SortableColumnHeader>}
            </TableColumn>
            <TableColumn id="load" allowsSorting>
              {({ sortDirection }) => <SortableColumnHeader sortDirection={sortDirection}>{t('成员与平均负荷')}</SortableColumnHeader>}
            </TableColumn>
            <TableColumn id="workflow" allowsSorting>
              {({ sortDirection }) => <SortableColumnHeader sortDirection={sortDirection}>{t('默认编排流与就绪态')}</SortableColumnHeader>}
            </TableColumn>
          </TableHeader>
          <TableBody>
            {sorted.map(view => {
              const { avg, breakdown } = computeSquadAvgLoad(view.humans, workloads)
              const cov = view.workflow ? workflowCoverage(view.workflow, view.squad, allActors.length ? allActors : view.bots) : undefined
              return (
                <TableRow key={view.squad.id} id={String(view.squad.id)}>
                  <TableCell>
                    <div className={styles.cellStack}>
                      <div className={styles.cellTitleRow}>
                        <span className={styles.prefixPill}>{view.squad.issuePrefix}</span>
                        <span className={styles.cellTitle} title={view.squad.name}>{view.squad.name}</span>
                      </div>
                      <span className={styles.cellSub} title={view.squad.description || undefined}>{view.squad.description || t('未填写职责说明')}</span>
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center gap-2">
                      <span className={styles.avatarStack}>
                        {view.bots.slice(0, 4).map(bot => (
                          <BotCharacterAvatar key={bot.id} avatar={bot.botConfig?.avatar}
                            seed={{ id: bot.id, name: bot.displayName, role: bot.botRole, slotKey: bot.botConfig?.slotKey }}
                            size={24} disabled={!bot.enabled} />
                        ))}
                      </span>
                      <span className="text-xs tabular-nums text-muted">{view.bots.length}</span>
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className={styles.loadCell} title={breakdown || undefined}>
                      <span className="shrink-0 text-xs tabular-nums text-muted">{view.humans.length}{t('人')}</span>
                      <span className={styles.loadTrack} aria-hidden>
                        <span className={styles.loadFill} data-over={avg > 100 || undefined} data-zero={avg === 0 || undefined}
                          style={{ width: `${Math.min(100, avg)}%` }} />
                      </span>
                      <span className={styles.loadNum} data-over={avg > 100 || undefined}>{avg}%</span>
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="min-w-0 truncate text-xs text-foreground" title={view.workflow?.name ?? t('未绑默认流')}>
                        {view.workflow?.name ?? t('未绑默认流')}
                      </span>
                      {cov ? (
                        <span className={styles.statusPill} data-tone={cov.missingBotIds.length === 0 ? 'ok' : 'warn'}>
                          {cov.missingBotIds.length === 0
                            ? <><CheckCircle2 className="size-3" aria-hidden />{cov.coveredCount}/{cov.requiredBotIds.length}</>
                            : <><TriangleAlert className="size-3" aria-hidden />{t('缺 {0} Bot', cov.missingBotIds.length)}</>}
                        </span>
                      ) : null}
                    </div>
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </TableContent>
      </TableScrollContainer>
    </Table>
  )

  return (
    <FloatingIslandSplit
      toolbar={toolbar}
      table={table}
      inspector={<SquadIslandInspector selected={selected} workloads={workloads} actions={actions} />}
      inspectorWidth={368}
    />
  )
}
