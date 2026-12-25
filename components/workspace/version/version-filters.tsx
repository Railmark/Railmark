'use client'

import { t } from '@/lib/i18n'
import { Check, ChevronsDownUp, ChevronsUpDown, CloudDownload, GitBranch, RefreshCw, Search, X } from 'lucide-react'
import { useRef, type ReactNode } from 'react'
import { UNASSIGNED_DIRECTION } from '@/lib/business-lines'
import { useTeamStore } from '@/lib/cloud/team-store'
import type { TeamSquad } from '@/lib/cloud/types'
import { priorityLabel, requirementCategoryLabel, requirementStateLabel } from '@/lib/constants'
import type { Project } from '@/lib/mygo'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group'
import { OptionSelect } from '@/components/ui/option-select'
import { Toggle } from '@/components/ui/toggle'
import { dateOptions, VersionExtraFilters } from './version-extra-filters'
import type { VersionFilters } from './version-list-state'
import styles from './version.module.scss'

export interface VersionControlBarProps {
  tabsNode?: ReactNode
  hideInlineGitToggle?: boolean
  allGroupsCollapsed?: boolean
  onToggleAllGroups?: () => void
  filters: VersionFilters
  onFilter: (value: Partial<VersionFilters>) => void
  directions: Array<{ key: string, name: string, count: number }>
  hasUnassignedDirection: boolean
  squads: TeamSquad[]
  projects: Project[]
  hasLocalGit: boolean
  secondaryBoardCount?: number
  attentionCount: number
  hasGitErrors: boolean
  checking: boolean
  fetchingRemote: boolean
  recentlyChecked: boolean
  onRefresh: () => void
  onFetchRemote: () => void
}

export function VersionControlBar(props: VersionControlBarProps) {
  const {
    tabsNode, hideInlineGitToggle = false, allGroupsCollapsed, onToggleAllGroups,
    directions, hasUnassignedDirection, squads, projects, hasLocalGit, secondaryBoardCount = 0,
    attentionCount, hasGitErrors, checking, fetchingRemote, recentlyChecked, onRefresh, onFetchRemote,
    filters, onFilter,
  } = props
  const { query, projectId, direction, squadId, state, priority, category, viewMode, showIssues,
    showAllBoardColumns, waiting, actorId, dateStatus } = filters
  const actors = useTeamStore(state => state.actors)
  const person = actorId === -1 ? t('未指派') : actorId === -2 ? t('待认领关联')
    : `${actors.find(a => a.id === actorId)?.displayName ?? t('待核对')} #${actorId}`
  const planning = viewMode === 'scope' || viewMode === 'staffing'
  const searchRef = useRef<HTMLInputElement>(null)
  const squadName = squadId === -1 ? t('未分配小队') : squads.find(s => s.id === squadId)?.name ?? t('待核对 #{0}', squadId)
  const activeExtras = [
    waiting ? { id: 'waiting', label: t('待产品确认'), clear: () => onFilter({ waiting: false }) } : null,
    actorId ? { id: 'actor', label: person, clear: () => onFilter({ actorId: 0 }) } : null,
    dateStatus !== 'all' ? { id: 'date', label: dateOptions.find(opt => opt.value === dateStatus)?.label, clear: () => onFilter({ dateStatus: 'all' }) } : null,
    state !== 'all' ? { id: 'state', label: requirementStateLabel(state), clear: () => onFilter({ state: 'all' }) } : null,
    priority !== 'all' ? { id: 'priority', label: t('优先级·{0}', priorityLabel(priority)), clear: () => onFilter({ priority: 'all' }) } : null,
    category !== 'all' ? { id: 'category', label: requirementCategoryLabel(category), clear: () => onFilter({ category: 'all' }) } : null,
    squadId !== 0 && squadName ? { id: 'squad', label: t('小队·{0}', squadName), clear: () => onFilter({ squadId: 0 }) } : null,
    direction !== 'all' ? { id: 'direction', label: t('业务线·{0}', direction === UNASSIGNED_DIRECTION ? t('未归属') : directions.find(d => d.key === direction)?.name ?? direction), clear: () => onFilter({ direction: 'all' }) } : null,
  ].filter(Boolean) as Array<{ id: string, label: string, clear: () => void }>
  const mobileExtraCount = activeExtras.length + (projectId > 0 ? 1 : 0) + (showIssues ? 1 : 0)

  if (planning && !tabsNode) return null

  return (
    <div className={styles.controlBar}>
      <div className={styles.controlLeft}>
        {tabsNode}

        {!planning && <>
          <InputGroup variant="secondary" className="h-7 min-w-0 flex-1 rounded-full sm:w-52 sm:flex-initial">
            <InputGroupAddon><Search aria-hidden="true" className="size-3.5" /></InputGroupAddon>
            <InputGroupInput ref={searchRef} aria-label={t('搜索当前版本需求')} className="min-w-0 text-xs" placeholder={t('搜索编号、需求或分支')}
              value={query} onChange={event => onFilter({ query: event.target.value })} />
          </InputGroup>

          {projects.length > 0 && (
            <OptionSelect label={t('按项目筛选')} className="hidden w-auto min-w-24 max-w-36 sm:block [&_.select__trigger]:h-7 [&_.select__trigger]:min-h-7 [&_.select__trigger]:rounded-full [&_.select__trigger]:py-0 [&_.select__trigger]:text-xs" value={String(projectId)}
              onChange={value => onFilter({ projectId: Number(value) })}
              options={[{ value: '0', label: t('全部仓库') }, ...projects.map(project => ({
                value: String(project.id), label: project.name,
              }))]} />
          )}

          {(directions.length > 0 || direction !== 'all') && (
            <OptionSelect
              label={t('按业务线筛选')}
              className="hidden w-auto min-w-26 max-w-44 sm:block [&_.select__trigger]:h-7 [&_.select__trigger]:min-h-7 [&_.select__trigger]:rounded-full [&_.select__trigger]:py-0 [&_.select__trigger]:text-xs"
              value={direction}
              onChange={direction => onFilter({ direction })}
              options={[
                { value: 'all', label: t('全部业务线') },
                ...directions.map(item => ({ value: item.key, label: `${item.name} (${item.count})` })),
                ...(hasUnassignedDirection ? [{ value: UNASSIGNED_DIRECTION, label: t('未设业务线') }] : []),
              ]}
            />
          )}

          <VersionExtraFilters {...props} actors={actors}
            activeExtrasCount={activeExtras.length} mobileExtraCount={mobileExtraCount} />

          {viewMode === 'list' && onToggleAllGroups && (
            <Button type="button" size="xs" variant="outline" className="h-7 gap-1 rounded-full px-3"
              onClick={onToggleAllGroups}>
              {allGroupsCollapsed
                ? <ChevronsUpDown aria-hidden="true" className="size-3.5" />
                : <ChevronsDownUp aria-hidden="true" className="size-3.5" />}
              <span>{allGroupsCollapsed ? t('全部展开') : t('全部折叠')}</span>
            </Button>
          )}

          {viewMode === 'board' && (
            <Toggle size="sm" pressed={!!showAllBoardColumns} onPressedChange={showAllBoardColumns => onFilter({ showAllBoardColumns })}
              className="h-7 gap-1 rounded-full px-3 text-xs">
              <span>{t('全部状态列')}</span>
              {secondaryBoardCount > 0 && <span className="font-mono tabular-nums text-muted">({secondaryBoardCount})</span>}
            </Toggle>
          )}

          {!hideInlineGitToggle && (attentionCount > 0 || showIssues) && (
            <Toggle size="sm" pressed={showIssues} onPressedChange={showIssues => onFilter({ showIssues })}
              className={cn('hidden h-7 gap-1 rounded-full px-3 text-xs sm:inline-flex', showIssues && hasGitErrors && 'text-danger')}>
              <GitBranch aria-hidden="true" className="size-3" />
              <span>{hasGitErrors ? t('仅看 Git 异常') : t('仅看未合入分支')}</span>
              <span className="font-mono tabular-nums text-muted">({attentionCount})</span>
            </Toggle>
          )}

          {activeExtras.map(chip => (
            <Button key={chip.id} type="button" size="xs" variant="secondary" className="h-6 max-w-full gap-1 rounded-full px-2.5 text-[11px]"
              aria-label={t('清除{0}', chip.label)} title={chip.label} onClick={() => { chip.clear(); searchRef.current?.focus({ preventScroll: true }) }}>
              <span className="truncate">{chip.label}</span>
              <X aria-hidden="true" className="size-3" />
            </Button>
          ))}
        </>}
      </div>

      {!planning && hasLocalGit && (
        <div className={styles.controlRight}>
          <Button type="button" size="xs" variant="outline" className="h-7 rounded-full" onClick={onRefresh}
            disabled={checking || fetchingRemote} aria-busy={checking}>
            {recentlyChecked ? <Check aria-hidden="true" /> : (
              <RefreshCw aria-hidden="true" className={cn(checking && 'motion-safe:animate-spin')} />
            )}
            {t('核对 Git')}
          </Button>
          <Button type="button" size="xs" variant="outline" className="h-7 rounded-full"
            aria-label={fetchingRemote ? t('正在同步远端') : t('同步远端')} title={t('同步远端')}
            onClick={onFetchRemote} disabled={checking || fetchingRemote} aria-busy={fetchingRemote}>
            <CloudDownload aria-hidden="true" className="size-3.5" />
            <span className="hidden sm:inline">{t('同步远端')}</span>
          </Button>
          <span role="status" className="sr-only">
            {fetchingRemote ? t('正在同步远端') : checking ? t('正在核对 Git') : recentlyChecked ? t('Git 核对完成') : ''}
          </span>
        </div>
      )}
    </div>
  )
}
