import { t } from '@/lib/i18n'
import { Table } from '@heroui/react/table'
import { AlertTriangle, FolderGit2, GitBranch, GitCompareArrows, Info } from 'lucide-react'
import { bindingLabels } from '@/lib/cloud/git-resolution'
import { GROUPS } from '@/lib/constants'
import { notGitRepository } from '@/lib/delivery-git'
import { useGitChecks } from '@/lib/git-checks'
import type { Delivery } from '@/lib/mygo'
import { deliveryDirectoryLabels } from '@/lib/project-directory-groups'
import type { GitRequest } from '@/lib/types'
import { cn } from '@/lib/utils'
import { deliveryIssues, deliveryNotices, pushTargetNeedsReview } from '@/lib/workspace-data'
import { useWorkspace } from '@/lib/workspace-store'
import { Button } from '@/components/ui/button'
import { ScrollViewport } from '@/components/ui/scroll-area'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { InlineStatus } from '../shared/inline-status'
import { ProjectIconAction } from '../shared/project-icon-action'
import { StateLabel } from '../shared/status'
import { DeliveryBranchEditor } from './delivery-branch-editor'
import { DeliveryGitSummary } from './delivery-git-summary'
import styles from './delivery-groups.module.scss'

interface DeliveryGroupProps {
  scope: 'version' | 'requirement'
  requirementId: number
  requirementRevision?: number
  deliveries: Delivery[]
  onProject?: (id: number, triggerId: string) => void
  onGit?: (request: GitRequest) => void
  editable?: boolean
  versionId?: number
}

export function DeliveryGroups({ scope, requirementId, requirementRevision, deliveries, onProject, onGit, editable = true, versionId }: DeliveryGroupProps) {
  const groups = GROUPS.map(group => ({
    ...group,
    projects: deliveries.filter(delivery => delivery.group === group.id),
  })).filter(group => group.projects.length > 0)
  if (!groups.length) return null
  const grouped = groups.length > 1
  if (scope === 'requirement') return (
    <div className="@container/deliveries min-w-0" role="group" aria-label={t('关联项目')}>
      {groups.map(group => {
        const labels = deliveryDirectoryLabels(group.projects)
        return (
          <div key={group.id}>
            {grouped && <p className="px-2 py-1 text-xs text-muted">{group.label}</p>}
            {group.projects.map(delivery => (
              <DeliveryRow key={`${delivery.group}-${delivery.projectId}-${delivery.directoryId}`} scope={scope}
                requirementId={requirementId} requirementRevision={requirementRevision} delivery={delivery} editable={editable}
                directoryLabel={labels.get(delivery.directoryId)} onProject={onProject} onGit={onGit} versionId={versionId} />
            ))}
          </div>
        )
      })}
    </div>
  )

  const tableNode = (
    <Table variant="secondary" className={cn('@container/deliveries min-w-0', styles.reqTable, styles.versionTable)}>
      <Table.ScrollContainer render={props => <ScrollViewport {...props} orientation="horizontal" />}>
        <Table.Content aria-label={t('关联项目')} className="min-w-[30rem] table-fixed">
          <Table.Header>
            <Table.Column isRowHeader className="w-44 @min-[36rem]/deliveries:w-52">{t('项目')}</Table.Column>
            <Table.Column className="w-28 @min-[36rem]/deliveries:w-32">{t('交付状态')}</Table.Column>
            <Table.Column>{t('开发分支')}</Table.Column>
            {onGit && <Table.Column className="w-14 text-end">Git</Table.Column>}
          </Table.Header>
          <Table.Body>
            {groups.flatMap(group => {
              const directoryLabels = deliveryDirectoryLabels(group.projects)
              return [
                grouped && <Table.Row id={`group-${group.id}`} key={`group-${group.id}`} className={styles.groupRow}>
                  <Table.Cell colSpan={onGit ? 4 : 3} className="text-xs font-medium text-muted-foreground">
                    <span className="ps-1">{group.label}</span>
                  </Table.Cell>
                </Table.Row>,
                ...group.projects.map(delivery => (
                  <DeliveryRow key={`${delivery.group}-${delivery.projectId}-${delivery.directoryId}`} scope={scope}
                    requirementId={requirementId} requirementRevision={requirementRevision} delivery={delivery} editable={editable}
                    directoryLabel={directoryLabels.get(delivery.directoryId)} onProject={onProject} onGit={onGit} versionId={versionId} />
                )),
              ]
            })}
          </Table.Body>
        </Table.Content>
      </Table.ScrollContainer>
    </Table>
  )

  return (
    <div className="@container/deliveries min-w-0">
      <div className="hidden @min-[34rem]/deliveries:block">{tableNode}</div>
      <div className={`divide-y divide-border-subtle overflow-hidden rounded-lg border border-border @min-[34rem]/deliveries:hidden ${styles.mobileList}`}>
        {groups.flatMap(group => {
          const directoryLabels = deliveryDirectoryLabels(group.projects)
          return [
            grouped && (
              <div key={`m-group-${group.id}`} className="bg-[var(--surface-secondary)] px-3 py-1 text-[11px] font-medium text-muted">
                {group.label}
              </div>
            ),
            ...group.projects.map(delivery => (
              <DeliveryMobileRow key={`m-${delivery.group}-${delivery.projectId}-${delivery.directoryId}`} scope={scope}
                requirementId={requirementId} requirementRevision={requirementRevision} delivery={delivery} editable={editable}
                directoryLabel={directoryLabels.get(delivery.directoryId)} onProject={onProject} onGit={onGit} />
            )),
          ]
        })}
      </div>
    </div>
  )
}

function useDeliveryRowMeta({ scope, requirementId, delivery, directoryLabel, onGit }: {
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

function DeliveryGitButton({ delivery, scope, statusIssues, issues, notices, directoryHint, directoryLabel, openGit }: {
  delivery: Delivery, scope: 'version' | 'requirement', statusIssues?: string, issues: string[], notices: string[]
  directoryHint: string, directoryLabel?: string, openGit: () => void
}) {
  return (
    <ProjectIconAction
      label={delivery.directoryId <= 0 ? t('云端仓库「{0}」尚未绑定本机目录', delivery.projectName) : t('核对 {0} 的 Git 状态{1}{2}', delivery.projectName, issues.length ? t('（{0} 项异常）', issues.length) : notices.length ? t('（提示：{0}）', notices.join('；')) : '', directoryHint)}
      size={scope === 'requirement' ? 'xs' : 'icon-sm'} disabled={delivery.directoryId <= 0 || (scope === 'requirement' && statusIssues === notGitRepository)}
      aria-description={[directoryLabel ? delivery.path : '', ...issues, ...notices].filter(Boolean).join('；') || undefined}
      className={cn(issues.length ? 'relative text-danger' : scope === 'requirement' ? 'text-accent' : 'text-muted',
        scope === 'requirement' && 'ps-2 pe-[9px]')}
      onClick={event => { event.currentTarget.focus({ preventScroll: true }); openGit() }}>
      {issues.length ? <><AlertTriangle aria-hidden="true" /><span className="absolute -end-0.5 -top-0.5 min-w-3.5 rounded-full bg-danger px-0.5 text-center text-[10px] font-medium leading-3.5 tabular-nums text-[var(--danger-foreground)]">{issues.length}</span></>
        : notices.length ? <Info aria-hidden="true" /> : scope === 'requirement' ? <GitBranch aria-hidden="true" /> : <GitCompareArrows aria-hidden="true" />}
      {scope === 'requirement' && <span>Git</span>}
    </ProjectIconAction>
  )
}

function DeliveryMobileRow({ scope, requirementId, requirementRevision, delivery, directoryLabel, onProject, onGit, editable }: Omit<DeliveryGroupProps, 'deliveries'> & {
  delivery: Delivery, directoryLabel?: string,
}) {
  const meta = useDeliveryRowMeta({ scope, requirementId, delivery, directoryLabel, onGit })
  return (
    <div className="space-y-1 px-2.5 py-2">
      <div className="flex min-w-0 items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          {onProject ? (
            <Button id={`${meta.projectLinkId}-m`} type="button" variant="ghost" size="xs"
              className="-ms-1.5 h-7 min-w-0 justify-start px-1.5 text-start"
              onClick={() => onProject(delivery.projectId, `${meta.projectLinkId}-m`)}>
              <FolderGit2 aria-hidden="true" className="mx-0 size-3.5 shrink-0 text-muted-foreground" />
              <span className="truncate font-medium">{delivery.projectName}</span>
            </Button>
          ) : (
            <span className="inline-flex min-w-0 items-center gap-1 text-xs font-medium">
              <FolderGit2 aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="truncate">{delivery.projectName}</span>
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {editable ? (
            <InlineStatus label={t('修改 {0} 的交付状态{1}', delivery.projectName, meta.directoryHint)} state={delivery.state}
              onSave={value => meta.update(requirementId, delivery, 'state', value, requirementRevision)} />
          ) : <StateLabel state={delivery.state} />}
          {onGit && (
            <DeliveryGitButton delivery={delivery} scope={scope} statusIssues={meta.status?.issue}
              issues={meta.issues} notices={meta.notices} directoryHint={meta.directoryHint}
              directoryLabel={directoryLabel} openGit={meta.openGit} />
          )}
        </div>
      </div>
      {delivery.bindingState && <p className="text-xs text-muted">{bindingLabels[delivery.bindingState]}</p>}
      <div className="ps-0.5">
        {editable ? (
          <DeliveryBranchEditor requirementId={requirementId} requirementRevision={requirementRevision} delivery={delivery}
            currentBranch={meta.status?.branch} directoryHint={meta.directoryHint} />
        ) : (
          <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
            <GitBranch aria-hidden="true" className="size-3 shrink-0" />
            <span className="truncate font-mono">{delivery.branch || t('分支待绑定')}</span>
          </span>
        )}
      </div>
    </div>
  )
}

function DeliveryRow({ scope, requirementId, requirementRevision, delivery, directoryLabel, onProject, onGit, editable, versionId }: Omit<DeliveryGroupProps, 'deliveries'> & {
  delivery: Delivery, directoryLabel?: string,
}) {
  const meta = useDeliveryRowMeta({ scope, requirementId, delivery, directoryLabel, onGit })
  const compact = scope === 'requirement'
  const Cell = compact ? 'div' : Table.Cell
  const projectLabel = (
    <>
      {!compact && <FolderGit2 aria-hidden="true" className="mx-0 size-3.5 shrink-0 text-muted-foreground" />}
      <span className={compact ? 'truncate text-[13px]' : 'min-w-0 wrap-anywhere'}>{delivery.projectName}</span>
    </>
  )
  const cells = (
    <>
      <Cell className={compact ? 'min-w-0' : undefined}>
        <div className="flex items-center gap-1">
          {onProject ? (
            <Button id={meta.projectLinkId} type="button" variant="ghost" size="xs"
              aria-label={t('打开项目 {0}{1}', delivery.projectName, meta.directoryHint)}
              aria-description={meta.showPath ? delivery.path : undefined}
              className={cn(styles.projectLink, 'h-auto min-h-7 min-w-0 justify-start px-2 py-1 text-start whitespace-normal', !compact && '-ms-1')}
              onClick={() => onProject(delivery.projectId, meta.projectLinkId)}>{projectLabel}</Button>
          ) : <span className="inline-flex min-h-6 items-center gap-1 px-1 text-xs font-medium">{projectLabel}</span>}
          {!onGit && meta.issues.length > 0 && (
            <span className="inline-flex shrink-0 items-center gap-0.5 text-xs text-danger">
              <AlertTriangle aria-hidden="true" className="size-3" />{meta.issues.length}<span className="sr-only"> {t('项异常')}</span>
            </span>
          )}
          {!onGit && !meta.issues.length && meta.notices.length > 0 && (
            <span title={meta.notices.join('；')} className="inline-flex shrink-0 items-center text-muted">
              <Info aria-hidden="true" className="size-3" /><span className="sr-only">{meta.notices.join('；')}</span>
            </span>
          )}
        </div>
        {delivery.bindingState && <p className="px-1 text-xs text-muted">{bindingLabels[delivery.bindingState]}</p>}
        {meta.unresolvedPush && <p className="px-1 text-xs text-danger">{t('推送目标待确认')}</p>}
        {meta.showPath && (!compact || directoryLabel) && (
          <Tooltip delayDuration={300}>
            <TooltipTrigger asChild>
              <p tabIndex={0} className="truncate rounded-sm px-1 text-xs text-muted-foreground focus-visible:outline-ring">
                {directoryLabel || delivery.path}
              </p>
            </TooltipTrigger>
            <TooltipContent className="max-w-80 wrap-anywhere">{delivery.path}</TooltipContent>
          </Tooltip>
        )}
      </Cell>
      <Cell className={compact ? 'min-w-0 text-muted' : '[&_[data-slot=button]]:px-1'}>
        {editable ? (
          <InlineStatus plain={compact} label={t('修改 {0} 的交付状态{1}', delivery.projectName, meta.directoryHint)} state={delivery.state}
            className={compact ? 'px-1' : undefined}
            onSave={value => meta.update(requirementId, delivery, 'state', value, requirementRevision)} />
        ) : <span className="px-1 text-xs"><StateLabel plain={compact} state={delivery.state} /></span>}
      </Cell>
      <Cell className={compact ? 'col-span-full min-w-0 @min-[29rem]/deliveries:col-span-1 @min-[29rem]/deliveries:col-start-2 @min-[29rem]/deliveries:row-start-1 @min-[29rem]/deliveries:text-end' : undefined}>
        {editable ? (
          <DeliveryBranchEditor requirementId={requirementId} requirementRevision={requirementRevision} delivery={delivery}
            currentBranch={meta.status?.branch} directoryHint={meta.directoryHint} />
        ) : (
          <span className="inline-flex items-center gap-1.5 px-1 text-xs text-muted-foreground" title={delivery.branch}>
            <GitBranch aria-hidden="true" className="size-3 shrink-0" />
            <span className="line-clamp-2 font-mono wrap-anywhere">{delivery.branch || t('分支待绑定')}</span>
          </span>
        )}
        {scope === 'requirement' && versionId !== undefined && (
          <DeliveryGitSummary requirementId={requirementId} versionId={versionId} delivery={delivery} status={meta.status} />
        )}
      </Cell>
      {onGit && (
        <Cell className={compact ? 'col-start-3 row-start-1 text-end @min-[29rem]/deliveries:col-start-4' : 'text-end'}>
          <DeliveryGitButton delivery={delivery} scope={scope} statusIssues={meta.status?.issue}
            issues={meta.issues} notices={meta.notices} directoryHint={meta.directoryHint}
            directoryLabel={directoryLabel} openGit={meta.openGit} />
        </Cell>
      )}
    </>
  )
  if (compact) return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-1 py-1.5 @min-[29rem]/deliveries:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto_auto]">
      {cells}
    </div>
  )
  return (
    <Table.Row id={`${delivery.group}-${delivery.projectId}-${delivery.directoryId}`} textValue={delivery.projectName}
      className={editable || onProject || onGit ? styles.actionRow : undefined}>
      {cells}
    </Table.Row>
  )
}
