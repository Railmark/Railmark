import { t } from '@/lib/i18n'
import { AlertTriangle, GitBranch, GitCompareArrows, Info } from 'lucide-react'
import { notGitRepository } from '@/lib/delivery-git'
import { useGitChecks } from '@/lib/git-checks'
import type { Delivery } from '@/lib/mygo'
import type { GitRequest } from '@/lib/types'
import { cn } from '@/lib/utils'
import { deliveryIssues, deliveryNotices, pushTargetNeedsReview } from '@/lib/workspace-data'
import { useWorkspace } from '@/lib/workspace-store'
import { ProjectIconAction } from '../shared/project-icon-action'

export interface DeliveryGroupProps {
  scope: 'version' | 'requirement'
  requirementId: number
  requirementRevision?: number
  deliveries: Delivery[]
  onProject?: (id: number, triggerId: string) => void
  onGit?: (request: GitRequest) => void
  editable?: boolean
  versionId?: number
}

export function useDeliveryRowMeta({ scope, requirementId, delivery, directoryLabel, onGit }: {
  scope: 'version' | 'requirement'
  requirementId: number
  delivery: Delivery
  directoryLabel?: string
  onGit?: (request: GitRequest) => void
}) {
  const update = useWorkspace(state => state.updateDeliveryField)
  const status = useGitChecks(state => state.checks[delivery.directoryId]?.status)
  const issues = deliveryIssues(delivery, status)
  const notices = deliveryNotices(delivery, status)
  const unresolvedPush = pushTargetNeedsReview(delivery, status)
  const showPath = scope === 'requirement' || !!directoryLabel
  const directoryHint = directoryLabel ? `（${directoryLabel}）` : ''
  const projectLinkId = `${scope}-delivery-${requirementId}-${delivery.group}-${delivery.projectId}-${delivery.directoryId}`
  const openGit = () => onGit?.({
    directoryId: delivery.directoryId, name: delivery.projectName, path: delivery.path, requirementId, delivery,
  })
  return { update, status, issues, notices, unresolvedPush, showPath, directoryHint, projectLinkId, openGit }
}

export function DeliveryGitButton({ delivery, scope, statusIssues, issues, notices, directoryHint, directoryLabel, openGit, joined }: {
  delivery: Delivery
  scope: 'version' | 'requirement'
  statusIssues?: string
  issues: string[]
  notices: string[]
  directoryHint: string
  directoryLabel?: string
  openGit: () => void
  joined?: boolean
}) {
  const compact = scope === 'requirement'
  const disabled = delivery.directoryId <= 0 || (compact && statusIssues === notGitRepository)
  const label = delivery.directoryId <= 0
    ? t('云端仓库「{0}」尚未绑定本机目录', delivery.projectName)
    : t('核对 {0} 的 Git 状态{1}{2}', delivery.projectName, issues.length ? t('（{0} 项异常）', issues.length) : notices.length ? t('（提示：{0}）', notices.join('；')) : '', directoryHint)

  return (
    <ProjectIconAction
      label={label}
      size={compact ? 'xs' : 'icon-sm'}
      disabled={disabled}
      aria-description={[directoryLabel ? delivery.path : '', ...issues, ...notices].filter(Boolean).join('；') || undefined}
      className={cn(
        joined ? 'h-[26px] rounded-none rounded-e-full px-2.5 text-xs font-medium' : compact && 'ps-2 pe-[9px]',
        issues.length ? 'text-danger hover:bg-danger-soft/70' : compact ? 'text-foreground/85' : 'text-muted',
        !joined && issues.length > 0 && 'relative',
      )}
      onClick={event => { event.currentTarget.focus({ preventScroll: true }); openGit() }}>
      {issues.length ? (
        <>
          <AlertTriangle aria-hidden="true" className="size-3.5 shrink-0" />
          {compact ? (
            <span className="tabular-nums">Git · {issues.length}</span>
          ) : (
            <span className="absolute -end-0.5 -top-0.5 min-w-3.5 rounded-full bg-danger px-0.5 text-center text-[10px] font-medium leading-3.5 tabular-nums text-[var(--danger-foreground)]">
              {issues.length}
            </span>
          )}
        </>
      ) : notices.length ? (
        <>
          <Info aria-hidden="true" className="size-3.5 shrink-0" />
          {compact && <span>Git</span>}
        </>
      ) : (
        <>
          {compact ? <GitBranch aria-hidden="true" className="size-3.5 shrink-0" /> : <GitCompareArrows aria-hidden="true" />}
          {compact && <span>Git</span>}
        </>
      )}
    </ProjectIconAction>
  )
}
