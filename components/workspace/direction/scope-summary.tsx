import { t } from '../../../lib/i18n'
import type { Requirement } from '../../../lib/mygo'
import type { Goal } from '../../../lib/planning/types'

export function ScopeSummary({ items, goal, owner, waiting, issueOnly, unsaved }: {
  unsaved?: boolean
  issueOnly?: boolean
  items: Requirement[]
  goal?: Goal
  owner: string
  waiting: boolean
}) {
  const parents = items.filter(item => !item.parentId)
  const active = parents.filter(item => item.state !== 'canceled')
  const completed = active.filter(item => item.state === 'done').length
  const missing = active.filter(item => !item.assigneeActorId && item.state !== 'done').length
  const children = items.length - parents.length
  const summary = goal?.goal || (goal ? t('目标待定') : t('尚未规划'))
  return (
    <span className="min-w-0 space-y-1">
      <span className="flex min-w-0 flex-wrap items-center gap-x-2">
        <span className="truncate font-medium">{waiting || issueOnly ? t('{0} 条主需求', parents.length) : summary}</span>
        {unsaved && <span className="text-xs font-medium text-warning">{t('未保存')}</span>}
        {goal?.ownerId ? <span className="truncate text-muted">{owner} · #{goal.ownerId}</span> : null}
      </span>
      {(items.length > 0 || goal) && (
        <span className="flex flex-wrap gap-x-2 text-xs font-normal text-muted tabular-nums">
          {!waiting && <span>{active.length ? t('{0} / {1} 已完成', completed, active.length) : t('暂无有效需求')}</span>}
          {children > 0 && <span>{t('子任务')} {children}</span>}
          {missing > 0 && <span>{t('未指派')} {missing}</span>}
        </span>
      )}
    </span>
  )
}
