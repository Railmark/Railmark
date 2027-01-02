import { t } from '@/lib/i18n'
import { Table } from '@heroui/react/table'
import { AlertTriangle, FolderGit2, GitBranch, Info } from 'lucide-react'
import { bindingLabels } from '@/lib/cloud/git-resolution'
import { GROUPS } from '@/lib/constants'
import type { Delivery } from '@/lib/mygo'
import { deliveryDirectoryLabels } from '@/lib/project-directory-groups'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Tip } from '@/components/ui/tip'
import { ScrollViewport } from '@/components/ui/scroll-area'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { InlineStatus } from '../shared/inline-status'
import { StateLabel } from '../shared/status'
import { DeliveryBranchEditor } from './delivery-branch-editor'
import { DeliveryRequirementCard } from './delivery-requirement-card'
import { DeliveryGitButton, useDeliveryRowMeta, type DeliveryGroupProps } from './delivery-shared'
import styles from './delivery-groups.module.scss'

export function DeliveryGroups({ scope, requirementId, requirementRevision, deliveries, onProject, onGit, editable = true, versionId }: DeliveryGroupProps) {
  const groups = GROUPS.map(group => ({
    ...group,
    projects: deliveries.filter(delivery => delivery.group === group.id),
  })).filter(group => group.projects.length > 0)
  if (!groups.length) return null
  const grouped = groups.length > 1

  if (scope === 'requirement') return (
    <div className="@container/deliveries min-w-0 space-y-2" role="group" aria-label={t('关联项目')}>
      {groups.map(group => {
        const labels = deliveryDirectoryLabels(group.projects)
        return (
          <div key={group.id} className="space-y-1.5">
            {grouped && <p className="px-1 text-xs font-medium text-muted">{group.label}</p>}
            {group.projects.map(delivery => (
              <DeliveryRequirementCard
                key={`${delivery.group}-${delivery.projectId}-${delivery.directoryId}`}
                requirementId={requirementId}
                requirementRevision={requirementRevision}
                delivery={delivery}
                editable={editable}
                directoryLabel={labels.get(delivery.directoryId)}
                onProject={onProject}
                onGit={onGit}
                versionId={versionId}
              />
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
                  <VersionDeliveryRow key={`${delivery.group}-${delivery.projectId}-${delivery.directoryId}`}
                    requirementId={requirementId} requirementRevision={requirementRevision} delivery={delivery} editable={editable}
                    directoryLabel={directoryLabels.get(delivery.directoryId)} onProject={onProject} onGit={onGit} />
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
              <VersionMobileRow key={`m-${delivery.group}-${delivery.projectId}-${delivery.directoryId}`}
                requirementId={requirementId} requirementRevision={requirementRevision} delivery={delivery} editable={editable}
                directoryLabel={directoryLabels.get(delivery.directoryId)} onProject={onProject} onGit={onGit} />
            )),
          ]
        })}
      </div>
    </div>
  )
}

function VersionMobileRow({ requirementId, requirementRevision, delivery, directoryLabel, onProject, onGit, editable }: Omit<DeliveryGroupProps, 'deliveries' | 'scope'> & {
  delivery: Delivery, directoryLabel?: string,
}) {
  const meta = useDeliveryRowMeta({ scope: 'version', requirementId, delivery, directoryLabel, onGit })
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
            <DeliveryGitButton delivery={delivery} scope="version" statusIssues={meta.status?.issue}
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

function VersionDeliveryRow({ requirementId, requirementRevision, delivery, directoryLabel, onProject, onGit, editable }: Omit<DeliveryGroupProps, 'deliveries' | 'scope'> & {
  delivery: Delivery, directoryLabel?: string,
}) {
  const meta = useDeliveryRowMeta({ scope: 'version', requirementId, delivery, directoryLabel, onGit })
  const projectLabel = (
    <>
      <FolderGit2 aria-hidden="true" className="mx-0 size-3.5 shrink-0 text-muted-foreground" />
      <span className="min-w-0 wrap-anywhere">{delivery.projectName}</span>
    </>
  )
  return (
    <Table.Row id={`${delivery.group}-${delivery.projectId}-${delivery.directoryId}`} textValue={delivery.projectName}
      className={editable || onProject || onGit ? styles.actionRow : undefined}>
      <Table.Cell>
        <div className="flex items-center gap-1">
          {onProject ? (
            <Button id={meta.projectLinkId} type="button" variant="ghost" size="xs"
              aria-label={t('打开项目 {0}{1}', delivery.projectName, meta.directoryHint)}
              aria-description={meta.showPath ? delivery.path : undefined}
              className={cn(styles.projectLink, '-ms-1 h-auto min-h-7 min-w-0 justify-start px-2 py-1 text-start whitespace-normal')}
              onClick={() => onProject(delivery.projectId, meta.projectLinkId)}>{projectLabel}</Button>
          ) : <span className="inline-flex min-h-6 items-center gap-1 px-1 text-xs font-medium">{projectLabel}</span>}
          {!onGit && meta.issues.length > 0 && (
            <span className="inline-flex shrink-0 items-center gap-0.5 text-xs text-danger">
              <AlertTriangle aria-hidden="true" className="size-3" />{meta.issues.length}<span className="sr-only"> {t('项异常')}</span>
            </span>
          )}
          {!onGit && !meta.issues.length && meta.notices.length > 0 && (
            <Tip content={meta.notices.join('；')}>
              <span className="inline-flex shrink-0 items-center text-muted">
                <Info aria-hidden="true" className="size-3" /><span className="sr-only">{meta.notices.join('；')}</span>
              </span>
            </Tip>
          )}
        </div>
        {delivery.bindingState && <p className="px-1 text-xs text-muted">{bindingLabels[delivery.bindingState]}</p>}
        {meta.unresolvedPush && <p className="px-1 text-xs text-danger">{t('推送目标待确认')}</p>}
        {meta.showPath && (
          <Tooltip delayDuration={300}>
            <TooltipTrigger asChild>
              <p tabIndex={0} className="truncate rounded-sm px-1 text-xs text-muted-foreground focus-visible:outline-ring">
                {directoryLabel || delivery.path}
              </p>
            </TooltipTrigger>
            <TooltipContent className="max-w-80 wrap-anywhere">{delivery.path}</TooltipContent>
          </Tooltip>
        )}
      </Table.Cell>
      <Table.Cell className="[&_[data-slot=button]]:px-1">
        {editable ? (
          <InlineStatus label={t('修改 {0} 的交付状态{1}', delivery.projectName, meta.directoryHint)} state={delivery.state}
            onSave={value => meta.update(requirementId, delivery, 'state', value, requirementRevision)} />
        ) : <span className="px-1 text-xs"><StateLabel state={delivery.state} /></span>}
      </Table.Cell>
      <Table.Cell>
        {editable ? (
          <DeliveryBranchEditor requirementId={requirementId} requirementRevision={requirementRevision} delivery={delivery}
            currentBranch={meta.status?.branch} directoryHint={meta.directoryHint} />
        ) : (
          <Tip content={delivery.branch} disabled={!delivery.branch}>
            <span className="inline-flex items-center gap-1.5 px-1 text-xs text-muted-foreground">
              <GitBranch aria-hidden="true" className="size-3 shrink-0" />
              <span className="line-clamp-2 font-mono wrap-anywhere">{delivery.branch || t('分支待绑定')}</span>
            </span>
          </Tip>
        )}
      </Table.Cell>
      {onGit && (
        <Table.Cell className="text-end">
          <DeliveryGitButton delivery={delivery} scope="version" statusIssues={meta.status?.issue}
            issues={meta.issues} notices={meta.notices} directoryHint={meta.directoryHint}
            directoryLabel={directoryLabel} openGit={meta.openGit} />
        </Table.Cell>
      )}
    </Table.Row>
  )
}
