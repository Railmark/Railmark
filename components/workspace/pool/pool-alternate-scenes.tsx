'use client'

import { Checkbox } from '@heroui/react/checkbox'
import { Activity } from 'react'
import { RequirementBoard } from '../requirement/requirement-board'
import { RequirementCalendar } from '../requirement/requirement-calendar'
import type { VersionFilters } from '../version/version-list-state'
import { t } from '@/lib/i18n'
import type { Requirement, Version, Workspace } from '@/lib/mygo'
import type { useRows } from './use-pool-rows'
import type { View } from './pool-toolbar'
import styles from './pool.module.scss'

const CLOSED_STATES: Readonly<Record<string, true>> = { done: true, canceled: true }

export function PoolAlternateScenes({
  data,
  view,
  source,
  draftFrom,
  filters,
  rows,
  childrenByParent,
  checks,
  versions,
  versionNames,
  calendar,
  readOnly,
  onActiveDay,
  onFilter,
  onStart,
  onReview,
}: {
  data: Workspace
  view: View
  source?: View
  draftFrom?: View
  filters: VersionFilters
  rows: Requirement[]
  childrenByParent: Map<number, Requirement[]>
  checks: ReturnType<typeof useRows>['checks']
  versions: Map<number, Version>
  versionNames: Map<number, string>
  calendar: Requirement[]
  readOnly: boolean
  onActiveDay: (day?: string) => void
  onFilter: (patch: Partial<VersionFilters>) => void
  onStart: (lane?: string, plannedDate?: string) => void
  onReview: (item: Requirement) => void
}) {
  return (
    <>
      {(view === 'board' || source === 'board') && (
        <Activity mode={view === 'board' ? 'visible' : 'hidden'}>
          <section className={styles.frameScene} aria-label={t('状态看板')}>
            <div className="mb-3 flex flex-wrap items-center gap-3 text-xs text-muted">
              <strong className="text-sm font-semibold text-foreground">
                {filters.state === 'open' ? t('未完成') : t('主需求')} {rows.length}
              </strong>
              <span className="border-s border-separator ps-3 tabular-nums">{t('未入版')} {rows.filter(r => !r.versionId).length}</span>
              <span className="tabular-nums">{t('已入版')} {rows.filter(r => !!r.versionId).length}</span>
              {['open', 'all'].includes(filters.state) && (
                <div className="ms-auto">
                  <Checkbox isSelected={filters.state === 'all'} onChange={v => onFilter({ state: v ? 'all' : 'open' })}>
                    <Checkbox.Content>
                      <Checkbox.Control><Checkbox.Indicator /></Checkbox.Control>
                      <span className="text-xs text-muted">{t('显示已完成和已取消')}</span>
                    </Checkbox.Content>
                  </Checkbox>
                </div>
              )}
            </div>
            <RequirementBoard
              versionId={filters.targetVersionId > 0 ? filters.targetVersionId : 0}
              requirements={rows}
              subIssuesByParent={childrenByParent}
              checks={checks}
              showAllColumns
              hideStates={filters.state === 'open' ? CLOSED_STATES : undefined}
              readOnly={readOnly}
              versionNamesById={versionNames}
              onQuickCreate={onStart}
              onOpen={onReview}
            />
          </section>
        </Activity>
      )}
      {(view === 'calendar' || source === 'calendar' || draftFrom === 'calendar') && (
        <Activity mode={view === 'calendar' ? 'visible' : 'hidden'}>
          <div className={styles.frameScene}>
            <RequirementCalendar
              onActiveDay={onActiveDay}
              autoCollapseDock
              version={versions.get(filters.targetVersionId)}
              versions={data.versions}
              requirements={calendar}
              checks={checks}
              readOnly={readOnly}
              initialMode="month"
              onCreate={readOnly ? undefined : date => onStart(undefined, date)}
              onOpen={onReview}
            />
          </div>
        </Activity>
      )}
    </>
  )
}
