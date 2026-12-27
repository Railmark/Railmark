'use client'

import { t } from '@/lib/i18n'
import { GitBranch, RotateCcw, SlidersHorizontal } from 'lucide-react'
import { UNASSIGNED_DIRECTION } from '@/lib/business-lines'
import type { TeamActor } from '@/lib/cloud/types'
import { PRIORITIES, REQUIREMENT_CATEGORIES, REQUIREMENT_STATES } from '@/lib/constants'
import { memberLabel } from '../team/staffing-data'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { OptionSelect } from '@/components/ui/option-select'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Toggle } from '@/components/ui/toggle'
import type { VersionControlBarProps } from './version-filters'
import { emptyVersionFilters, poolFilters, type VersionGroupBy } from './version-list-state'

export const dateOptions = [
  { value: 'all', get label() { return t('全部日期') } },
  { value: 'missing', get label() { return t('未定日期') } },
  { value: 'outside', get label() { return t('超出版本窗口') } },
  { value: 'staffing', get label() { return t('人员缺排或超期') } },
]

interface VersionExtraFiltersProps extends Pick<VersionControlBarProps, 'directions' | 'hasUnassignedDirection' | 'squads' | 'projects'
  | 'onFilter' | 'attentionCount' | 'hasGitErrors' | 'filters'> {
  pool?: boolean
  iconOnly?: boolean
  queue?: {
    versions: { id: number; name: string }[]
    lines: { key: string; name: string }[]
    anchor: React.RefObject<HTMLDivElement | null>
    open: boolean
    setOpen: (open: boolean) => void
  }
  activeSummary?: string
  actors: TeamActor[]
  activeExtrasCount: number
  mobileExtraCount: number
}

function FilterField({ label, className, children }: { label: string, className?: string, children: React.ReactNode }) {
  return (
    <div className={cn('min-w-0 space-y-1', className)}>
      <span className="block px-1 text-[11px] font-medium text-muted">{label}</span>
      {children}
    </div>
  )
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
  const canReset = mobileExtraCount > 0 || (!props.queue && Boolean(props.filters.query)) || props.filters.targetVersionId >= 0
  const showDirectionField = !props.iconOnly && (directions.length > 0 || direction !== 'all' || hasUnassignedDirection)
  const showGitToggle = attentionCount > 0 || showIssues

  return (
    <Popover open={props.queue?.open} onOpenChange={props.queue?.setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" size={props.iconOnly ? 'icon-xs' : 'xs'} variant={activeExtrasCount || mobileExtraCount ? 'secondary' : props.iconOnly ? 'ghost' : 'outline'}
          aria-label={t('更多筛选与分组')}
          title={props.activeSummary ? `${t('更多筛选与分组')} · ${props.activeSummary}` : t('更多筛选与分组')}
          className={cn('rounded-full text-xs', props.iconOnly ? 'relative size-7' : 'gap-1', !props.pool && !props.iconOnly && 'h-7 px-3')}>
          <SlidersHorizontal aria-hidden="true" className="size-3.5" />
          {!props.iconOnly && <span>{t('筛选')}</span>}
          {!props.iconOnly && activeExtrasCount > 0 && <span className="hidden font-mono tabular-nums sm:inline">({activeExtrasCount})</span>}
          {!props.iconOnly && mobileExtraCount > 0 && <span className="font-mono tabular-nums sm:hidden">({mobileExtraCount})</span>}
          {props.iconOnly && !props.queue && activeExtrasCount > 0 && (
            <span className="absolute -top-1 -right-1 grid min-w-4 h-4 place-items-center rounded-full bg-accent px-1 font-mono text-[10px] font-semibold leading-none text-accent-foreground tabular-nums" aria-hidden="true">
              {activeExtrasCount}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        {...(props.queue && { triggerRef: props.queue.anchor, sideOffset: 6 })}
        align={props.iconOnly ? 'start' : props.pool ? 'end' : 'start'}
        className="w-[min(22.5rem,calc(100vw-24px))] overflow-hidden rounded-[var(--rm-radius-xl)] border border-border/80 p-0 [&_[data-slot=popover-dialog]]:p-0"
        viewportClassName="max-h-[min(70dvh,var(--available-height,70dvh))]"
      >
        <div className="flex items-center justify-between border-b border-border/60 px-3.5 py-2.5">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-foreground">{t('筛选')}</span>
            {activeExtrasCount > 0 && (
              <span className="rounded-full bg-accent/15 px-1.5 py-0.5 font-mono text-[10.5px] font-medium tabular-nums text-accent-soft-foreground">
                {activeExtrasCount}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1">
            {canReset && (
              <Button type="button" size="xs" variant="ghost" className="h-6 px-2 text-[11px] text-muted"
                onClick={() => onFilter({ ...(props.pool ? poolFilters : emptyVersionFilters), viewMode, groupBy,
                  query: props.queue ? props.filters.query : '' })}>
                <RotateCcw aria-hidden="true" className="size-3" />{t('清除筛选')}
              </Button>
            )}
            {props.queue && <Button type="button" size="xs" variant="ghost" className="h-6 rounded-full px-2 text-xs text-accent-soft-foreground"
              onClick={() => props.queue?.setOpen(false)}>{t('完成')}</Button>}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 border-b border-border/50 bg-[var(--surface-lane)]/45 px-3.5 py-2.5">
          <Toggle size="sm" pressed={waiting} onPressedChange={waiting => onFilter({ waiting })}
            className="h-7 rounded-full border border-border/60 px-2.5 text-xs">
            {t('待产品确认')}
          </Toggle>
          {showGitToggle && (
            <Toggle size="sm" pressed={showIssues} onPressedChange={showIssues => onFilter({ showIssues })}
              className={cn(
                'h-7 gap-1.5 rounded-full border border-border/60 px-2.5 text-xs',
                !props.pool && 'sm:hidden',
                showIssues && hasGitErrors && 'text-danger',
              )}>
              <GitBranch aria-hidden="true" className="size-3" />
              <span>{hasGitErrors ? t('仅看 Git 异常') : t('仅看未合入分支')}</span>
              <span className="font-mono text-[11px] tabular-nums opacity-75">({attentionCount})</span>
            </Toggle>
          )}
        </div>

        <div className="grid grid-cols-2 gap-x-2.5 gap-y-3 p-3.5 [&_.select__trigger]:h-8 [&_.select__trigger]:min-h-8 [&_.select__trigger]:rounded-full [&_.select__trigger]:px-3 [&_.select__value]:text-xs">
          {props.queue && <>
            <FilterField label={t('版本')}>
              <OptionSelect label={t('按版本筛选')} value={String(props.filters.targetVersionId)}
                onChange={value => onFilter({ targetVersionId: Number(value) })}
                options={props.queue.versions.map(v => ({ value: String(v.id), label: v.name }))} />
            </FilterField>
            <FilterField label={t('业务线')}>
              <OptionSelect label={t('按业务线筛选')} value={direction} onChange={direction => onFilter({ direction })}
                options={props.queue.lines.map(line => ({ value: line.key, label: line.name }))} />
            </FilterField>
          </>}
          <FilterField label={t('状态')}>
            <OptionSelect label={t('按状态筛选')} value={state} onChange={state => onFilter({ state })}
              options={[...(props.pool ? [{ value: 'open', label: t('未完成') }] : []), { value: 'all', label: t('全部状态') }, ...REQUIREMENT_STATES.map(item => ({
                value: item.id, label: item.label,
              }))]} />
          </FilterField>
          <FilterField label={t('优先级')}>
            <OptionSelect label={t('按优先级筛选')} value={priority} onChange={priority => onFilter({ priority })}
              options={[{ value: 'all', label: t('全部优先级') }, ...PRIORITIES.map(item => ({
                value: item.id, label: item.label,
              }))]} />
          </FilterField>
          <FilterField label={t('负责人')}>
            <OptionSelect label={t('按负责人筛选')} value={String(actorId)} onChange={value => onFilter({ actorId: Number(value) })}
              options={[
                { value: '0', label: t('全部负责人') },
                { value: '-1', label: t('未指派') },
                { value: '-2', label: t('待认领关联') },
                ...actors.map(a => ({ value: String(a.id), label: a.kind === 'human' ? memberLabel(a) : `${a.displayName} · Bot #${a.id}` })),
              ]} />
          </FilterField>
          <FilterField label={t('计划日')}>
            <OptionSelect label={t('按计划日筛选')} value={dateStatus} options={dateOptions}
              onChange={dateStatus => onFilter({ dateStatus })} />
          </FilterField>
          {squads.length > 0 && (
            <FilterField label={t('小队')}>
              <OptionSelect label={t('按小队筛选')} value={String(squadId)} onChange={value => onFilter({ squadId: Number(value) })}
                options={[
                  { value: '0', label: t('全部小队') },
                  ...squads.map(squad => ({ value: String(squad.id), label: `${squad.issuePrefix} · ${squad.name}` })),
                  { value: '-1', label: t('未分配小队') },
                ]} />
            </FilterField>
          )}
          {projects.length > 0 && (
            <FilterField label={t('仓库')} className={!props.pool ? 'sm:hidden' : undefined}>
              <OptionSelect label={t('按仓库筛选')} value={String(projectId)} onChange={value => onFilter({ projectId: Number(value) })}
                options={[{ value: '0', label: t('全部仓库') }, ...projects.map(project => ({
                  value: String(project.id), label: project.name,
                }))]} />
            </FilterField>
          )}
          {showDirectionField && (
            <FilterField label={t('业务线')} className={!props.pool ? 'sm:hidden' : undefined}>
              <OptionSelect label={t('按业务线筛选')} value={direction} onChange={direction => onFilter({ direction })}
                options={[
                  { value: 'all', label: t('全部业务线') },
                  ...directions.map(item => ({ value: item.key, label: `${item.name} (${item.count})` })),
                  ...(hasUnassignedDirection ? [{ value: UNASSIGNED_DIRECTION, label: t('未设业务线') }] : []),
                ]} />
            </FilterField>
          )}
          {!props.pool && <FilterField label={t('类型')}>
            <OptionSelect label={t('按类型筛选')} value={category} onChange={category => onFilter({ category })}
              options={[{ value: 'all', label: t('全部类型') }, ...REQUIREMENT_CATEGORIES]} />
          </FilterField>}
          {viewMode === 'list' && (
            <FilterField label={t('分组方式')}>
              <OptionSelect label={t('分组方式')} value={groupBy} onChange={value => onFilter({ groupBy: value as VersionGroupBy })}
                options={groupOptions} />
            </FilterField>
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}
