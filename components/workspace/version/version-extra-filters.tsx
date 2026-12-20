'use client'

import { t } from '../../../lib/i18n'
import { GitBranch, SlidersHorizontal } from 'lucide-react'
import { UNASSIGNED_DIRECTION } from '../../../lib/business-lines'
import type { TeamActor } from '../../../lib/cloud/types'
import { PRIORITIES, REQUIREMENT_CATEGORIES, REQUIREMENT_STATES } from '../../../lib/constants'
import { memberLabel } from '../team/staffing-data'
import { cn } from '../../../lib/utils'
import { Button } from '../../ui/button'
import { OptionSelect } from '../../ui/option-select'
import { Popover, PopoverContent, PopoverTrigger } from '../../ui/popover'
import { Toggle } from '../../ui/toggle'
import type { VersionControlBarProps } from './version-filters'
import { emptyVersionFilters, poolFilters, type VersionGroupBy } from './version-list-state'

export const dateOptions = [
  { value: 'all', label: t('全部日期') },
  { value: 'missing', label: t('未定日期') },
  { value: 'outside', label: t('超出版本窗口') },
  { value: 'staffing', label: t('人员缺排或超期') },
]

interface VersionExtraFiltersProps extends Pick<VersionControlBarProps, 'directions' | 'hasUnassignedDirection' | 'squads' | 'projects'
  | 'onFilter' | 'attentionCount' | 'hasGitErrors' | 'filters'> {
  pool?: boolean
  actors: TeamActor[]
  activeExtrasCount: number
  mobileExtraCount: number
}

export function VersionExtraFilters(props: VersionExtraFiltersProps) {
  const {
    directions, hasUnassignedDirection, squads, projects, actors, onFilter,
    attentionCount, hasGitErrors, activeExtrasCount, mobileExtraCount,
  } = props
  const { projectId, direction, squadId, state, priority, category, viewMode, groupBy,
    actorId, dateStatus, waiting, showIssues } = props.filters

  const groupOptions = [
    ...(props.pool ? [{ value: 'membership', label: t('按是否入版分组') }] : []),
    { value: 'state', label: t('按状态分组') },
    { value: 'priority', label: t('按优先级分组') },
    { value: 'direction', label: t('按业务线分组') },
    { value: 'squad', label: t('按小队分组') },
  ]

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button type="button" size="xs" variant={mobileExtraCount ? 'secondary' : 'outline'}
          aria-label={t('更多筛选与分组')} className={cn('gap-1 rounded-full text-xs', !props.pool && 'h-9 px-3')}>
          <SlidersHorizontal aria-hidden="true" className="size-3" />
          <span>{t('筛选')}</span>
          {activeExtrasCount > 0 && <span className="hidden font-mono tabular-nums sm:inline">({activeExtrasCount})</span>}
          {mobileExtraCount > 0 && <span className="font-mono tabular-nums sm:hidden">({mobileExtraCount})</span>}
        </Button>
      </PopoverTrigger>
      <PopoverContent align={props.pool ? 'end' : 'start'} className={cn(
        'rounded-xl p-3 [&_[data-slot=popover-dialog]]:max-h-[65dvh] [&_[data-slot=popover-dialog]]:overflow-y-auto [&_[data-slot=popover-dialog]]:p-0',
        props.pool ? 'w-[min(23rem,calc(100vw-32px))] [&_[data-slot=popover-dialog]]:grid [&_[data-slot=popover-dialog]]:grid-cols-2 [&_[data-slot=popover-dialog]]:items-end [&_[data-slot=popover-dialog]]:gap-2.5 [&_.select__trigger]:min-h-8 [&_.select__trigger]:py-1 [&_.select__value]:text-sm'
          : 'w-64 [&_[data-slot=popover-dialog]]:space-y-2')}>
        {(directions.length > 0 || direction !== 'all' || hasUnassignedDirection) && (
          <div className={cn('space-y-1', !props.pool && 'sm:hidden')}>
            <span className="block px-0.5 text-[11px] font-medium text-muted">{t('业务线')}</span>
            <OptionSelect label={t('按业务线筛选')} value={direction} onChange={direction => onFilter({ direction })}
              options={[
                { value: 'all', label: t('全部业务线') },
                ...directions.map(item => ({ value: item.key, label: `${item.name} (${item.count})` })),
                ...(hasUnassignedDirection ? [{ value: UNASSIGNED_DIRECTION, label: t('未设业务线') }] : []),
              ]} />
          </div>
        )}
        <div className="space-y-1">
          <span className="block px-0.5 text-[11px] font-medium text-muted">{t('负责人')}</span>
          <OptionSelect label={t('按负责人筛选')} value={String(actorId)} onChange={value => onFilter({ actorId: Number(value) })}
            options={[
              { value: '0', label: t('全部负责人') },
              { value: '-1', label: t('未指派') },
              { value: '-2', label: t('待认领关联') },
              ...actors.map(a => ({ value: String(a.id), label: a.kind === 'human' ? memberLabel(a) : `${a.displayName} · Bot #${a.id}` })),
            ]} />
        </div>
        <div className="space-y-1">
          <span className="block px-0.5 text-[11px] font-medium text-muted">{t('计划日')}</span>
          <OptionSelect label={t('按计划日筛选')} value={dateStatus} options={dateOptions}
            onChange={dateStatus => onFilter({ dateStatus })} />
        </div>
        <Toggle size="sm" pressed={waiting} onPressedChange={waiting => onFilter({ waiting })}>{t('待产品确认')}</Toggle>
        {squads.length > 0 && (
          <div className="space-y-1">
            <span className="block px-0.5 text-[11px] font-medium text-muted">{t('小队')}</span>
            <OptionSelect label={t('按小队筛选')} value={String(squadId)} onChange={value => onFilter({ squadId: Number(value) })}
              options={[
                { value: '0', label: t('全部小队') },
                ...squads.map(squad => ({ value: String(squad.id), label: `${squad.issuePrefix} · ${squad.name}` })),
                { value: '-1', label: t('未分配小队') },
              ]} />
          </div>
        )}
        {projects.length > 0 && (
          <div className={cn('space-y-1', !props.pool && 'sm:hidden')}>
            <span className="block px-0.5 text-[11px] font-medium text-muted">{t('仓库')}</span>
            <OptionSelect label={t('按仓库筛选')} value={String(projectId)} onChange={value => onFilter({ projectId: Number(value) })}
              options={[{ value: '0', label: t('全部仓库') }, ...projects.map(project => ({
                value: String(project.id), label: project.name,
              }))]} />
          </div>
        )}
        {(attentionCount > 0 || showIssues) && (
          <div className={props.pool ? undefined : "sm:hidden"}>
            <Toggle size="sm" pressed={showIssues} onPressedChange={showIssues => onFilter({ showIssues })}
              className={cn('h-8 w-full justify-start gap-1.5 rounded-lg px-2.5 text-xs', showIssues && hasGitErrors && 'text-danger')}>
              <GitBranch aria-hidden="true" className="size-3" />
              <span>{hasGitErrors ? t('仅看 Git 异常') : t('仅看未合入分支')}</span>
              <span className="ms-auto font-mono tabular-nums text-muted">({attentionCount})</span>
            </Toggle>
          </div>
        )}
        <div className="space-y-1">
          <span className="block px-0.5 text-[11px] font-medium text-muted">{t('状态')}</span>
          <OptionSelect label={t('按状态筛选')} value={state} onChange={state => onFilter({ state })}
            options={[...(props.pool ? [{ value: 'open', label: t('未完成') }] : []), { value: 'all', label: t('全部状态') }, ...REQUIREMENT_STATES.map(item => ({
              value: item.id, label: item.label,
            }))]} />
        </div>
        <div className="space-y-1">
          <span className="block px-0.5 text-[11px] font-medium text-muted">{t('优先级')}</span>
          <OptionSelect label={t('按优先级筛选')} value={priority} onChange={priority => onFilter({ priority })}
            options={[{ value: 'all', label: t('全部优先级') }, ...PRIORITIES.map(item => ({
              value: item.id, label: item.label,
            }))]} />
        </div>
        <div className="space-y-1">
          <span className="block px-0.5 text-[11px] font-medium text-muted">{t('类型')}</span>
          <OptionSelect label={t('按类型筛选')} value={category} onChange={category => onFilter({ category })}
            options={[{ value: 'all', label: t('全部类型') }, ...REQUIREMENT_CATEGORIES]} />
        </div>
        {viewMode === 'list' && (
          <div className="space-y-1">
            <span className="block px-0.5 text-[11px] font-medium text-muted">{t('分组方式')}</span>
            <OptionSelect label={t('分组方式')} value={groupBy} onChange={value => onFilter({ groupBy: value as VersionGroupBy })}
              options={groupOptions} />
          </div>
        )}
        {(mobileExtraCount > 0 || props.filters.query || props.filters.targetVersionId >= 0) && (
          <Button type="button" size="xs" variant="ghost" className="col-span-full w-full"
            onClick={() => onFilter({ ...(props.pool ? poolFilters : emptyVersionFilters), viewMode, groupBy })}>
            {t('清除筛选')}
          </Button>
        )}
      </PopoverContent>
    </Popover>
  )
}
