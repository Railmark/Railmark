import { t } from '@/lib/i18n'
import type { GitChecksByDirectory } from '@/lib/git-checks'
import type { Requirement } from '@/lib/mygo'
import type { GitRequest } from '@/lib/types'
import { cn } from '@/lib/utils'
import { normalizeDirectionName } from '@/lib/business-lines'
import { deliveryIssues } from '@/lib/workspace-data'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { ChevronRight } from 'lucide-react'
import { DeliveryGroups } from '../delivery/delivery-groups'
import { DirectionBadge } from '../shared/direction-badge'
import { RequirementStatusPicker } from '../shared/inline-status'
import { IssueKeyBadge } from '../shared/issue-key-badge'
import { PriorityLabel, PriorityPicker } from '../shared/priority-picker'
import { RequirementMetaBadges } from '../shared/requirement-meta-badges'
import { useWorkspace } from '@/lib/workspace-store'
import { RequirementCategory, StateGlyph } from '../shared/status'
import { RequirementBackground } from './requirement-background'
import { RequirementListDate } from './requirement-list-date'
import { RequirementSelection, type Selection } from './requirement-selection'
import styles from './requirement-list.module.scss'

export function RequirementListRow({
  requirement,
  childrenItems,
  selection,
  open,
  checks,
  versionName,
  showDirection = true,
  onToggleOpen,
  onOpen,
  onProject,
  onGit,
  onDirection,
}: {
  requirement: Requirement
  childrenItems: Requirement[]
  selection?: Selection
  open: boolean
  checks: GitChecksByDirectory
  versionName?: string
  showDirection?: boolean
  onToggleOpen: (open: boolean) => void
  onOpen: (requirement: Requirement) => void
  onProject: (id: number, triggerId: string) => void
  onGit: (request: GitRequest) => void
  onDirection?: (direction: string) => void
}) {
  const readOnly = useWorkspace(s => s.data?.versions.some(v => v.id === requirement.versionId && v.state === 'released'))
  const hasDetails = childrenItems.length > 0 || requirement.projects.length > 0
  const issueCount = new Set(requirement.projects
    .filter(project => deliveryIssues(project, checks[project.directoryId]?.status).length)
    .map(project => project.projectId)).size
  const cleanDirection = normalizeDirectionName(requirement.direction).toLowerCase()
  const uniqueLabels = requirement.labels.filter(label => {
    const trimmed = label.trim().toLowerCase()
    return trimmed && trimmed !== cleanDirection
  })

  return (
    <Collapsible asChild open={open} onOpenChange={onToggleOpen}>
      <article id={`requirement-${requirement.id}`} aria-labelledby={`requirement-link-${requirement.id}`} className="@container">
        <div
          className={cn(
            styles.row,
            'grid min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-x-2 gap-y-1 px-2.5 py-2.5 @min-[36rem]:items-center',
            hasDetails && 'cursor-pointer',
          )}
          onClick={hasDetails ? event => {
            if (event.target instanceof Element && event.target.closest('button, a, input, [role="button"], [role="checkbox"], [role="combobox"]')) return
            onToggleOpen(!open)
          } : undefined}
        >
          <div className="flex items-center gap-0.5 pt-0.5 @min-[36rem]:pt-0">
            {selection && <RequirementSelection selection={selection} item={requirement} />}
            {hasDetails ? (
              <CollapsibleTrigger asChild>
                <Button type="button" size="icon-sm" variant="ghost" className="text-muted hover:text-foreground"
                  aria-label={t('{0} {1} 的详情', open ? t('收起') : t('展开'), requirement.title)}>
                  <ChevronRight aria-hidden="true" className={cn(styles.chevron, 'size-3.5', open && 'rotate-90')} />
                </Button>
              </CollapsibleTrigger>
            ) : (
              <span aria-hidden="true" className="inline-block size-9 shrink-0 md:size-8" />
            )}
            {readOnly ? <StateGlyph state={requirement.state} /> : <RequirementStatusPicker requirement={requirement} compact />}
          </div>
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
            <IssueKeyBadge issueKey={requirement.key} className="w-14 shrink-0" />
            <Button id={`requirement-link-${requirement.id}`} type="button" variant="ghost"
              className={cn(styles.titleLink, '-ms-1 h-auto min-h-7 max-w-full justify-start px-1.5 py-0.5 text-start leading-snug font-medium whitespace-normal')}
              onClick={() => onOpen(requirement)}>
              <span className="wrap-anywhere">{requirement.title}</span>
            </Button>
            {showDirection && requirement.direction && (
              <DirectionBadge
                subtle
                direction={requirement.direction}
                onClick={onDirection ? () => onDirection(requirement.direction) : undefined}
              />
            )}
            {versionName && (
              <span className="max-w-full truncate rounded-full border border-border-subtle bg-transparent px-2 py-0.5 font-mono text-[10.5px] leading-none text-muted">
                {versionName}
              </span>
            )}
            {requirement.category && <RequirementCategory category={requirement.category} />}
            <RequirementMetaBadges
              subIssues={childrenItems}
              labels={uniqueLabels}
              issueCount={0}
            />
          </div>
          <div className="col-span-2 flex min-w-0 flex-wrap items-center justify-end gap-1 text-xs [&>span]:min-w-0 [&>span]:max-w-40 @min-[36rem]:col-span-1 @min-[36rem]:gap-2">
            {!open && requirement.projects[0] && (
              <span
                className="hidden max-w-48 truncate font-mono text-xs text-muted @min-[38rem]:inline @min-[50rem]:max-w-68 @min-[72rem]:max-w-96"
                title={`${requirement.projects[0].projectName}${requirement.projects[0].branch ? ` · ${requirement.projects[0].branch}` : ''}`}>
                {requirement.projects[0].projectName}{requirement.projects[0].branch ? ` · ${requirement.projects[0].branch}` : ''}
              </span>
            )}
            <RequirementMetaBadges
              subIssues={[]}
              labels={[]}
              compact
              assignee={requirement.assignee} assigneeActorId={requirement.assigneeActorId}
              issueCount={issueCount}
            />
            {readOnly ? <PriorityLabel priority={requirement.priority} /> : <PriorityPicker requirement={requirement} pill />}
            <RequirementListDate item={requirement} />
          </div>
          <RequirementBackground background={requirement.background} />
        </div>
        {hasDetails && (
          <CollapsibleContent className="space-y-2 px-3 pb-3 pt-2 @min-[24rem]:ps-11">
            {childrenItems.length > 0 && (
              <ul aria-label={t('{0} 的子任务', requirement.title)} className={cn(styles.subissueTray, 'divide-y divide-border-subtle/70')}>
                {childrenItems.map(child => (
                  <li key={child.id} className="flex flex-wrap items-center justify-between gap-2 px-1 py-1.5 text-xs">
                    <div className="flex min-w-0 items-center gap-1.5">
                      {selection && <RequirementSelection selection={selection} item={child} />}
                      {readOnly ? <StateGlyph state={child.state} /> : <RequirementStatusPicker requirement={child} compact />}
                      <IssueKeyBadge issueKey={child.key} />
                      <button type="button" className={cn('min-w-0 truncate text-start hover:underline',
                        child.state === 'done' && 'text-foreground/65 line-through decoration-muted/60')}
                        onClick={() => onOpen(child)}>
                        {child.title}
                      </button>
                    </div>
                    <div className="ms-auto flex min-w-0 flex-wrap items-center justify-end gap-1.5">
                      <RequirementMetaBadges subIssues={[]} labels={[]} assignee={child.assignee} assigneeActorId={child.assigneeActorId} issueCount={0} compact />
                      {readOnly ? <PriorityLabel priority={child.priority} /> : <PriorityPicker requirement={child} compact />}
                      <RequirementListDate item={child} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <DeliveryGroups scope="version" editable={!readOnly} requirementId={requirement.id} requirementRevision={requirement.revision} deliveries={requirement.projects}
              onProject={onProject} onGit={onGit} />
          </CollapsibleContent>
        )}
      </article>
    </Collapsible>
  )
}
