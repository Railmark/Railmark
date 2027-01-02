import { t } from '@/lib/i18n'
import { Chip } from '@heroui/react/chip'
import { FolderGit2 } from 'lucide-react'
import type { GitChecksByDirectory } from '@/lib/git-checks'
import { normalizeDirectionName } from '@/lib/business-lines'
import type { Delivery, Requirement } from '@/lib/mygo'
import { cn } from '@/lib/utils'
import { deliveryIssues } from '@/lib/workspace-data'
import { IssueKeyBadge } from '../shared/issue-key-badge'
import { DirectionBadge } from '../shared/direction-badge'
import { PriorityLabel, PriorityPicker } from '../shared/priority-picker'
import { RequirementMetaBadges } from '../shared/requirement-meta-badges'
import { OverflowTip, Tip } from '@/components/ui/tip'
import styles from './requirement-board.module.scss'

type GitBadgeColor = 'default' | 'accent' | 'warning' | 'success' | 'danger'

function deliveryStatusBadge(delivery: Delivery, issueCount: number): { label: string, color: GitBadgeColor } {
  if (issueCount > 0) return { label: t('Git 异常'), color: 'danger' }
  if (!delivery.branch) return { label: t('待绑分支'), color: 'warning' }
  if (delivery.state === 'done' || delivery.state === 'merged') return { label: t('已合入'), color: 'success' }
  if (delivery.state === 'testing' || delivery.state === 'in_review') return { label: t('分支待评审'), color: 'default' }
  return { label: t('分支进行中'), color: 'default' }
}

function formatCompactBranch(delivery: Delivery): string {
  if (!delivery.branch) return delivery.projectName
  const short = delivery.branch.length > 18 && delivery.branch.includes('/')
    ? delivery.branch.slice(delivery.branch.indexOf('/') + 1)
    : delivery.branch
  return `${delivery.projectName} · ${short}`
}

export function RequirementBoardCard({
  requirement,
  subIssues,
  checks,
  versionName,
  pool,
  showDirection = true,
  readOnly,
  dragging,
  onDragStart,
  onDragEnd,
  onOpen,
}: {
  requirement: Requirement
  subIssues: Requirement[]
  checks: GitChecksByDirectory
  versionName?: string
  pool?: boolean
  showDirection?: boolean
  readOnly?: boolean
  dragging: boolean
  onDragStart: (id: number, dataTransfer: DataTransfer) => void
  onDragEnd: () => void
  onOpen: (requirement: Requirement) => void
}) {
  const issueCount = new Set(requirement.projects
    .filter(p => deliveryIssues(p, checks[p.directoryId]?.status).length)
    .map(p => p.projectId)).size
  const firstDelivery = requirement.projects[0]
  const branchText = firstDelivery ? `${firstDelivery.projectName}${firstDelivery.branch ? ` · ${firstDelivery.branch}` : ''}` : ''
  const compactBranchText = firstDelivery ? formatCompactBranch(firstDelivery) : ''
  const gitBadge = firstDelivery ? deliveryStatusBadge(firstDelivery, issueCount) : undefined
  const date = requirement.plannedDate
  const unprioritized = !requirement.priority || requirement.priority === 'none'
  const cleanDirection = normalizeDirectionName(requirement.direction).toLowerCase()
  const uniqueLabels = requirement.labels.filter(label => {
    const trimmed = label.trim().toLowerCase()
    return trimmed && trimmed !== cleanDirection
  })

  return (
    <article
      draggable={!readOnly}
      onDragStart={event => onDragStart(requirement.id, event.dataTransfer)}
      onDragEnd={onDragEnd}
      className={cn('group/card', styles.card, 'text-xs', dragging && styles.cardDragging)}>
      <div className="flex min-w-0 items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          <IssueKeyBadge issueKey={requirement.key} className="shrink-0" />
          {pool ? <Tip content={versionName} disabled={!versionName}>
            <span className="ms-auto truncate text-muted">{versionName?.split(' ')[0] || t('未入版')}</span>
          </Tip> : versionName && (
            <OverflowTip className="min-w-0 max-w-56 truncate rounded-full border border-border/70 bg-default/40 px-2 py-0.5 font-mono text-[11px] leading-none text-muted">
              {versionName}
            </OverflowTip>
          )}
        </div>
        {readOnly ? <PriorityLabel priority={requirement.priority} /> : <PriorityPicker
          requirement={requirement}
          pill={!pool} compact={pool}
          className={unprioritized ? styles.unprioritized : undefined}
        />}
      </div>
      <button type="button" className={styles.cardTitle} onClick={() => onOpen(requirement)}>
        <OverflowTip lines={3} className="line-clamp-3">{requirement.title}</OverflowTip>
      </button>
      {pool && <>
        <div className={styles.context}>
          <FolderGit2 aria-hidden size={13} />
          <Tip content={[requirement.direction, ...uniqueLabels].filter(Boolean).join(' · ')} disabled={![requirement.direction, ...uniqueLabels].filter(Boolean).length}>
            <span>{requirement.direction || t('未归属业务线')}</span>
          </Tip>
          <RequirementMetaBadges subIssues={subIssues} labels={[]} issueCount={0} compact />
        </div>
        <div className={styles.owner}>
          {requirement.assignee ? <RequirementMetaBadges assignee={requirement.assignee} assigneeActorId={requirement.assigneeActorId}
            labels={[]} subIssues={[]} issueCount={0} compact /> : <span>{t('未指派')}</span>}
          <Tip content={date} disabled={!date}>
            <span>{date ? date.slice(5).replace('-', '/') : t('未定日期')}</span>
          </Tip>
        </div>
        {firstDelivery && gitBadge && <Tip content={[...requirement.projects.map(p => [p.projectName, p.branch].filter(Boolean).join(' · ')), gitBadge.label].join('\n')}>
          <div className={styles.delivery}>
            <span>{firstDelivery.projectName}</span>
            {requirement.projects.length > 1 && <span>+{requirement.projects.length - 1}</span>}
            <span data-tone={gitBadge.color}>{gitBadge.label}</span>
          </div>
        </Tip>}
      </>}
      {!pool && ((showDirection && requirement.direction) || subIssues.length > 0 || uniqueLabels.length > 0 || requirement.assignee) && (
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          {showDirection && requirement.direction && (
            <DirectionBadge subtle direction={requirement.direction} className="max-w-36" />
          )}
          <RequirementMetaBadges
            subIssues={subIssues}
            labels={uniqueLabels}
            assignee={requirement.assignee} assigneeActorId={requirement.assigneeActorId}
            issueCount={0}
            compact
          />
        </div>
      )}
      {!pool && firstDelivery && gitBadge && (
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-1.5 pt-0.5">
          <div className="flex min-w-0 max-w-full flex-1 basis-36 items-center gap-1 overflow-hidden">
            <Tip content={branchText}>
              <Chip size="sm" variant="secondary" className="min-w-0 max-w-full shrink gap-1 overflow-hidden rounded-full">
                <FolderGit2 aria-hidden="true" className="size-3 shrink-0 text-muted" />
                <Chip.Label className="truncate font-mono text-[11px]">{compactBranchText}</Chip.Label>
              </Chip>
            </Tip>
            {requirement.projects.length > 1 && (
              <Tip content={requirement.projects.map(p => p.projectName).join('、')}>
                <span className="shrink-0 rounded-full bg-default/70 px-1.5 py-0.5 font-mono text-[11px] leading-none text-muted">
                  +{requirement.projects.length - 1}
                </span>
              </Tip>
            )}
          </div>
          <Chip size="sm" variant="soft" color={gitBadge.color} className="ms-auto shrink-0 rounded-full">
            <Chip.Label className="text-[11px]">{gitBadge.label}</Chip.Label>
          </Chip>
        </div>
      )}
    </article>
  )
}
