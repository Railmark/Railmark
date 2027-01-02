import { t } from '@/lib/i18n'
import { FolderGit2, GitBranch } from 'lucide-react'
import { bindingLabels } from '@/lib/cloud/git-resolution'
import { findDeliveryGit, notGitRepository, useDeliveryGit } from '@/lib/delivery-git'
import type { Delivery } from '@/lib/mygo'
import { cn } from '@/lib/utils'
import { localBranchName } from '@/lib/workspace-data'
import { Button } from '@/components/ui/button'
import { Tip } from '@/components/ui/tip'
import { InlineStatus } from '../shared/inline-status'
import { StateLabel } from '../shared/status'
import { DeliveryBranchEditor } from './delivery-branch-editor'
import { DeliveryGitButton, useDeliveryRowMeta, type DeliveryGroupProps } from './delivery-shared'

export function DeliveryRequirementCard({ requirementId, requirementRevision, delivery, directoryLabel, onProject, onGit, editable = true, versionId }: Omit<DeliveryGroupProps, 'deliveries' | 'scope'> & {
  delivery: Delivery
  directoryLabel?: string
}) {
  const meta = useDeliveryRowMeta({ scope: 'requirement', requirementId, delivery, directoryLabel, onGit })
  const gitValue = useDeliveryGit(state => versionId !== undefined ? findDeliveryGit(state.versions[versionId], requirementId, delivery) : undefined)
  const fetchError = useDeliveryGit(state => state.fetchErrors[delivery.directoryId])
  const reloadError = useDeliveryGit(state => versionId !== undefined ? state.reloadErrors[versionId] : undefined)

  const status = meta.status
  const bound = localBranchName(delivery.branch)
  const current = status ? (status.branch || t('分离 HEAD')) : ''
  const mismatched = !!status && !status.issue && bound !== status.branch
  const facts: { key: string, text: string, tone?: 'warning' | 'danger' | 'muted' }[] = []

  if (status?.issue === notGitRepository) facts.push({ key: 'not-git', text: t('目录不是 Git 仓库'), tone: 'muted' })
  else if (status?.issue) facts.push({ key: 'issue', text: status.issue, tone: 'danger' })
  else if (status && bound) {
    if (!delivery.baseBranch) facts.push({ key: 'no-base', text: t('未设置{0}', t('目标合入分支')), tone: 'muted' })
    else if (gitValue?.unmergedBase && gitValue.unmergedCount > 0) facts.push({ key: 'unmerged', text: t('{0} 未合并', gitValue.unmergedCount), tone: 'warning' })
    else if (!gitValue?.unmergedBase && gitValue?.issue) facts.push({ key: 'unmerged-err', text: gitValue.issue, tone: 'danger' })
    if (!status.upstream) facts.push({ key: 'no-up', text: t('未设置{0}', t('上游')), tone: 'muted' })
    else if (!status.trackingKnown) facts.push({ key: 'gone-up', text: t('上游分支已不存在'), tone: 'warning' })
    else if (status.ahead > 0) facts.push({ key: 'ahead', text: t('↑{0} 未推送', status.ahead), tone: 'muted' })
    if (gitValue?.unmergedBase && gitValue.unmergedCount > 0 && !gitValue.unmergedBase.startsWith('origin/')) {
      facts.push({ key: 'local-base', text: t('按本地目标分支计算'), tone: 'muted' })
    }
  }
  if (delivery.bindingState) facts.push({ key: 'binding', text: bindingLabels[delivery.bindingState], tone: 'muted' })
  if (meta.unresolvedPush) facts.push({ key: 'push', text: t('推送目标待确认'), tone: 'danger' })
  for (const issue of meta.issues) facts.push({ key: `i:${issue}`, text: issue, tone: 'danger' })
  if (fetchError) facts.push({ key: 'fetch', text: fetchError, tone: 'danger' })
  if (reloadError) facts.push({ key: 'reload', text: `${t('未合并统计刷新失败：')}${reloadError}`, tone: 'danger' })

  return (
    <div className="min-w-0 rounded-2xl border border-separator bg-surface px-3 py-2">
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5">
        <div className="flex min-w-0 shrink items-center gap-1.5">
          {onProject ? (
            <Button id={meta.projectLinkId} type="button" variant="ghost" size="xs"
              aria-label={t('打开项目 {0}{1}', delivery.projectName, meta.directoryHint)}
              className="-ms-1.5 h-7 min-w-0 justify-start rounded-full px-2 text-start text-[13px] font-medium hover:text-accent-soft-foreground"
              onClick={() => onProject(delivery.projectId, meta.projectLinkId)}>
              <FolderGit2 aria-hidden="true" className="size-3.5 shrink-0 text-muted" />
              <span className="truncate">{delivery.projectName}</span>
            </Button>
          ) : (
            <span className="inline-flex min-w-0 items-center gap-1.5 text-[13px] font-medium">
              <FolderGit2 aria-hidden="true" className="size-3.5 shrink-0 text-muted" />
              <span className="truncate">{delivery.projectName}</span>
            </span>
          )}
          {directoryLabel && (
            <Tip content={delivery.path}>
              <span className="max-w-28 truncate text-xs text-muted">{directoryLabel}</span>
            </Tip>
          )}
        </div>

        <div className="inline-flex max-w-full min-w-0 items-center overflow-hidden rounded-full border border-separator bg-[var(--surface-lane)]">
          <div className="min-w-0 [&_button]:h-[26px] [&_button]:rounded-none [&_button]:rounded-s-full [&_button]:border-0 [&_button]:bg-transparent [&_button]:px-2.5 [&_button]:py-0">
            {editable ? (
              <DeliveryBranchEditor requirementId={requirementId} requirementRevision={requirementRevision} delivery={delivery}
                currentBranch={status?.branch} directoryHint={meta.directoryHint} />
            ) : (
              <Tip content={delivery.branch} disabled={!delivery.branch}>
                <span className="inline-flex h-[26px] max-w-44 items-center gap-1.5 px-2.5 text-xs text-muted">
                  <GitBranch aria-hidden="true" className="size-3 shrink-0" />
                  <span className="truncate font-mono">{delivery.branch || t('分支待绑定')}</span>
                </span>
              </Tip>
            )}
          </div>
          {status && !status.issue && (
            <Tip content={t('当前检出 {0}', current)}>
              <span className={cn(
                'inline-flex h-[26px] max-w-36 shrink-0 items-center gap-1 border-s border-separator px-2.5 text-xs',
                mismatched ? 'bg-warning-soft/55 text-warning-soft-foreground' : 'text-muted',
              )}>
                <span className="shrink-0 font-sans text-[11px] opacity-80">{t('当前')}</span>
                <span className="truncate font-mono text-[11px]">{current}</span>
              </span>
            </Tip>
          )}
        </div>

        <div className="ms-auto inline-flex shrink-0 items-center overflow-hidden rounded-full border border-separator bg-surface">
          {editable ? (
            <InlineStatus plain label={t('修改 {0} 的交付状态{1}', delivery.projectName, meta.directoryHint)} state={delivery.state}
              className="h-[26px] rounded-none rounded-s-full px-2.5"
              onSave={value => meta.update(requirementId, delivery, 'state', value, requirementRevision)} />
          ) : (
            <span className="inline-flex h-[26px] items-center px-2.5 text-xs"><StateLabel plain state={delivery.state} /></span>
          )}
          {onGit && (
            <>
              <span aria-hidden="true" className="h-3.5 w-px bg-separator" />
              <DeliveryGitButton delivery={delivery} scope="requirement" statusIssues={status?.issue}
                issues={meta.issues} notices={meta.notices} directoryHint={meta.directoryHint}
                directoryLabel={directoryLabel} openGit={meta.openGit} joined />
            </>
          )}
        </div>
      </div>

      {facts.length > 0 && (
        <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 border-t border-separator/60 pt-1.5 text-xs">
          {facts.map(fact => (
            <span key={fact.key} className={cn(
              'tabular-nums wrap-anywhere',
              fact.tone === 'danger' ? 'font-medium text-danger'
                : fact.tone === 'warning' ? 'font-medium text-warning-soft-foreground'
                : 'text-muted',
            )}>{fact.text}</span>
          ))}
        </div>
      )}
    </div>
  )
}
