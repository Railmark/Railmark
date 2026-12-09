import type { GitChecksByDirectory } from '../../../lib/git-checks'
import type { Requirement } from '../../../lib/mygo'
import type { GitRequest } from '../../../lib/types'
import { cn } from '../../../lib/utils'
import { deliveryIssues, displayDate } from '../../../lib/workspace-data'
import { Button } from '../../ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../../ui/collapsible'
import { ArrowRight, ChevronRight } from 'lucide-react'
import { DeliveryGroups } from '../delivery/delivery-groups'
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
  onToggleOpen,
  onOpen,
  onProject,
  onGit,
}: {
  requirement: Requirement
  childrenItems: Requirement[]
  open: boolean
  checks: GitChecksByDirectory
  onToggleOpen: (open: boolean) => void
  onOpen: (requirement: Requirement) => void
  onProject: (id: number, triggerId: string) => void
  onGit: (request: GitRequest) => void
}) {
  const hasDetails = childrenItems.length > 0 || requirement.projects.length > 0
  const issueCount = new Set(requirement.projects
    .filter(project => deliveryIssues(project, checks[project.directoryId]?.status).length)
    .map(project => project.projectId)).size

  return (
    <Collapsible asChild open={open} onOpenChange={onToggleOpen}>
      <article id={`requirement-${requirement.id}`} aria-labelledby={`requirement-link-${requirement.id}`} className="@container">
        <div className={cn(styles.row, 'grid min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-1.5 rounded-md px-1.5 py-1.5')}>
          <div className="flex items-center gap-0.5">
            <CollapsibleTrigger asChild>
              <Button type="button" size="icon-sm" variant="ghost" disabled={!hasDetails}
                aria-label={`${open ? '收起' : '展开'} ${requirement.title} 的详情`}>
                <ChevronRight aria-hidden="true" className={cn(styles.chevron, 'size-3.5',
                  open && 'rotate-90', !hasDetails && 'opacity-25')} />
              </Button>
            </CollapsibleTrigger>
            <RequirementStatusPicker requirement={requirement} compact />
          </div>
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
            <IssueKeyBadge issueKey={requirement.key} />
            <Button id={`requirement-link-${requirement.id}`} type="button" variant="ghost"
              className={cn(styles.titleLink, '-ms-1 max-w-full justify-start px-1.5 text-start whitespace-normal')}
              onClick={() => onOpen(requirement)}>
              <span className="wrap-anywhere">{requirement.title}</span>
              <ArrowRight aria-hidden="true" className={cn(styles.arrow, 'size-3 text-muted')} />
            </Button>
            <RequirementMetaBadges
              subIssues={childrenItems}
              labels={requirement.labels}
              issueCount={0}
            />
            {requirement.category && <RequirementCategory category={requirement.category} />}
          </div>
          <div className="flex items-center gap-1.5">
            <RequirementMetaBadges
              subIssues={[]}
              labels={[]}
              assignee={requirement.assignee}
              issueCount={issueCount}
            />
            <PriorityPicker requirement={requirement} compact />
            <time dateTime={requirement.updatedAt} className="hidden w-10 shrink-0 text-right text-xs tabular-nums text-muted @min-[24rem]:block">
              {displayDate(requirement.updatedAt)}
            </time>
          </div>
          <RequirementBackground background={requirement.background} />
        </div>
        {hasDetails && (
          <CollapsibleContent className="space-y-2 px-1.5 pb-2.5 @min-[24rem]:ps-10 md:@min-[24rem]:ps-14">
            {childrenItems.length > 0 && (
              <ul aria-label={`${requirement.title} 的子任务`} className={cn(styles.subissueTray, 'divide-y divide-border/50')}>
                {childrenItems.map(child => (
                  <li key={child.id} className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-xs">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <RequirementStatusPicker requirement={child} compact />
                      <IssueKeyBadge issueKey={child.key} />
                      <button type="button" className={cn('min-w-0 truncate text-start hover:underline',
                        child.state === 'done' && 'line-through text-muted')}
                        onClick={() => onOpen(child)}>
                        {child.title}
                      </button>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {child.assignee && <span className="text-muted">{child.assignee}</span>}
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
