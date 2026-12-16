import type { GitChecksByDirectory } from '../../../lib/git-checks'
import type { Requirement } from '../../../lib/mygo'
import type { GitRequest } from '../../../lib/types'
import { cn } from '../../../lib/utils'
import { deliveryIssues, displayDate } from '../../../lib/workspace-data'
import { Button } from '../../ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../../ui/collapsible'
import { ChevronRight } from 'lucide-react'
import { DeliveryGroups } from '../delivery/delivery-groups'
import { DirectionBadge } from '../shared/direction-badge'
import { RequirementStatusPicker } from '../shared/inline-status'
import { IssueKeyBadge } from '../shared/issue-key-badge'
import { PriorityPicker } from '../shared/priority-picker'
import { RequirementMetaBadges } from '../shared/requirement-meta-badges'
import { RequirementCategory } from '../shared/status'
import { RequirementBackground } from './requirement-background'
import styles from './requirement-list.module.scss'

export function RequirementListRow({
  requirement,
  childrenItems,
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
  const hasDetails = childrenItems.length > 0 || requirement.projects.length > 0
  const issueCount = new Set(requirement.projects
    .filter(project => deliveryIssues(project, checks[project.directoryId]?.status).length)
    .map(project => project.projectId)).size

  return (
    <Collapsible asChild open={open} onOpenChange={onToggleOpen}>
      <article id={`requirement-${requirement.id}`} aria-labelledby={`requirement-link-${requirement.id}`} className="@container">
        <div className={cn(styles.row, 'grid min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-x-2 px-2.5 py-2 @min-[36rem]:items-center')}>
          <div className="flex items-center gap-0.5 pt-0.5 @min-[36rem]:pt-0">
            {hasDetails ? (
              <CollapsibleTrigger asChild>
                <Button type="button" size="icon-sm" variant="ghost" className="text-muted hover:text-foreground"
                  aria-label={`${open ? '收起' : '展开'} ${requirement.title} 的详情`}>
                  <ChevronRight aria-hidden="true" className={cn(styles.chevron, 'size-3.5', open && 'rotate-90')} />
                </Button>
              </CollapsibleTrigger>
            ) : (
              <span aria-hidden="true" className="inline-block size-9 shrink-0 md:size-8" />
            )}
            <RequirementStatusPicker requirement={requirement} compact />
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
                direction={requirement.direction}
                onClick={onDirection ? () => onDirection(requirement.direction) : undefined}
              />
            )}
            {versionName && (
              <span className="shrink-0 rounded-full border border-border/70 bg-default/40 px-2 py-0.5 font-mono text-[10.5px] leading-none text-muted">
                {versionName}
              </span>
            )}
            {requirement.category && <RequirementCategory category={requirement.category} />}
            <RequirementMetaBadges
              subIssues={childrenItems}
              labels={requirement.labels}
              issueCount={0}
            />
          </div>
          <div className="flex shrink-0 items-center gap-2">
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
              assignee={requirement.assignee}
              issueCount={issueCount}
            />
            <PriorityPicker requirement={requirement} pill />
            <time dateTime={requirement.updatedAt} className="hidden w-11 shrink-0 text-right font-mono text-xs tabular-nums text-muted @min-[24rem]:block">
              {displayDate(requirement.updatedAt)}
            </time>
          </div>
          <RequirementBackground background={requirement.background} />
        </div>
        {hasDetails && (
          <CollapsibleContent className="space-y-2 px-3 pb-3 pt-0.5 @min-[24rem]:ps-11">
            {childrenItems.length > 0 && (
              <ul aria-label={`${requirement.title} 的子任务`} className={cn(styles.subissueTray, 'divide-y divide-border-subtle/70')}>
                {childrenItems.map(child => (
                  <li key={child.id} className="flex items-center justify-between gap-2 px-1 py-1.5 text-xs">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <RequirementStatusPicker requirement={child} compact />
                      <IssueKeyBadge issueKey={child.key} />
                      <button type="button" className={cn('min-w-0 truncate text-start hover:underline',
                        child.state === 'done' && 'text-foreground/65 line-through decoration-muted/60')}
                        onClick={() => onOpen(child)}>
                        {child.title}
                      </button>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <RequirementMetaBadges subIssues={[]} labels={[]} assignee={child.assignee} issueCount={0} compact />
                      <PriorityPicker requirement={child} compact />
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <DeliveryGroups scope="version" requirementId={requirement.id} deliveries={requirement.projects}
              onProject={onProject} onGit={onGit} />
          </CollapsibleContent>
        )}
      </article>
    </Collapsible>
  )
}
