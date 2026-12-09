import type { GitChecksByDirectory } from '../../../lib/git-checks'
import type { Requirement } from '../../../lib/mygo'
import { cn } from '../../../lib/utils'
import { deliveryIssues } from '../../../lib/workspace-data'
import { RequirementStatusPicker } from '../shared/inline-status'
import { IssueKeyBadge } from '../shared/issue-key-badge'
import { PriorityPicker } from '../shared/priority-picker'
import { RequirementMetaBadges } from '../shared/requirement-meta-badges'
import styles from './requirement-board.module.scss'

export function RequirementBoardCard({
  requirement,
  subIssues,
  checks,
  dragging,
  onDragStart,
  onDragEnd,
  onOpen,
}: {
  requirement: Requirement
  subIssues: Requirement[]
  checks: GitChecksByDirectory
  dragging: boolean
  onDragStart: (id: number, dataTransfer: DataTransfer) => void
  onDragEnd: () => void
  onOpen: (requirement: Requirement) => void
}) {
  const issueCount = new Set(requirement.projects
    .filter(p => deliveryIssues(p, checks[p.directoryId]?.status).length)
    .map(p => p.projectId)).size

  return (
    <article
      draggable
      onDragStart={event => onDragStart(requirement.id, event.dataTransfer)}
      onDragEnd={onDragEnd}
      className={cn(styles.card, 'text-xs', dragging && styles.cardDragging)}>
      <div className="flex items-center justify-between gap-1.5">
        <IssueKeyBadge issueKey={requirement.key} />
        <div className="flex items-center gap-0.5">
          <PriorityPicker requirement={requirement} compact />
          <RequirementStatusPicker requirement={requirement} compact />
        </div>
      </div>
      <button type="button" className={styles.cardTitle} onClick={() => onOpen(requirement)}>
        {requirement.title}
      </button>
      {(subIssues.length > 0 || requirement.labels.length > 0 || requirement.assignee || issueCount > 0) && (
        <div className="flex flex-wrap items-center gap-1.5">
          <RequirementMetaBadges
            subIssues={subIssues}
            labels={requirement.labels}
            assignee={requirement.assignee}
            issueCount={issueCount}
            compact
          />
        </div>
      )}
    </article>
  )
}
