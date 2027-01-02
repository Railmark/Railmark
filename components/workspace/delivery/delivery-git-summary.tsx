import { t } from '@/lib/i18n'
import { findDeliveryGit, notGitRepository, useDeliveryGit } from '@/lib/delivery-git'
import type { Delivery } from '@/lib/mygo'
import type { GitStatus } from '@/lib/types'
import { cn } from '@/lib/utils'
import { deliveryIssues, localBranchName } from '@/lib/workspace-data'
import { Tip } from '@/components/ui/tip'

// 需求详情项目行的 Git 摘要：当前分支（与绑定不一致时）、未合并、未推送。数字只来自本地已有记录。
export function DeliveryGitSummary({ requirementId, versionId, delivery, status }: {
  requirementId: number
  versionId: number
  delivery: Delivery
  status?: GitStatus
}) {
  const value = useDeliveryGit(state => findDeliveryGit(state.versions[versionId], requirementId, delivery))
  const fetchError = useDeliveryGit(state => state.fetchErrors[delivery.directoryId])
  const reloadError = useDeliveryGit(state => state.reloadErrors[versionId])
  if (!status) return null
  if (status.issue === notGitRepository) return <p className="px-1 text-xs text-muted-foreground">{t('目录不是 Git 仓库')}</p>
  if (status.issue) return <p className="px-1 text-xs text-danger wrap-anywhere">{status.issue}</p>

  const bound = localBranchName(delivery.branch)
  const current = status.branch || t('分离 HEAD')
  const facts: { key: string, text: string, tone?: 'warning' | 'danger' }[] = []
  const missing: string[] = []
  // 没绑定开发分支时只保留「当前检出」，不堆未设置的配置和 0 值。
  if (bound) {
    if (!delivery.baseBranch) missing.push(t('目标合入分支'))
    else if (value?.unmergedBase) {
      if (value.unmergedCount > 0) facts.push({ key: 'unmerged', text: t('{0} 未合并', value.unmergedCount), tone: 'warning' })
    } else if (value?.issue) facts.push({ key: 'unmerged', text: value.issue, tone: 'danger' })
    if (!status.upstream) missing.push(t('上游'))
    else if (!status.trackingKnown) facts.push({ key: 'ahead', text: t('上游分支已不存在'), tone: 'warning' })
    else if (status.ahead > 0) facts.push({ key: 'ahead', text: t('↑{0} 未推送', status.ahead) })
  }
  const issues = deliveryIssues(delivery, status)
  const unmergedShown = facts.some(fact => fact.key === 'unmerged' && fact.tone === 'warning')
  const local = unmergedShown && !!value?.unmergedBase && !value.unmergedBase.startsWith('origin/')

  return (
    <div className="space-y-0.5 px-1 text-xs text-muted-foreground">
      {bound !== status.branch && (
        <Tip content={t('当前检出 {0}', current)}>
          <p className="font-mono wrap-anywhere text-warning-soft-foreground">
            {bound ? <><span className="font-sans">{t('当前')} </span>{current}</> : <><span className="font-sans">{t('当前检出')} </span>{current}</>}
          </p>
        </Tip>
      )}
      {issues.map(issue => (
        <p key={issue} className="font-medium text-danger wrap-anywhere">{issue}</p>
      ))}
      {facts.length > 0 && (
        <p className="flex flex-wrap items-center gap-x-2 tabular-nums">
          {facts.map(fact => (
            <span key={fact.key} className={cn(
              fact.tone === 'warning' && 'font-medium text-warning-soft-foreground',
              fact.tone === 'danger' && 'font-medium text-danger',
            )}>{fact.text}</span>
          ))}
        </p>
      )}
      {missing.length > 0 && <p>{t('未设置{0}', missing.join(t('和')))}</p>}
      {local && <p>{t('按本地目标分支计算')}</p>}
      {fetchError && <p className="text-danger wrap-anywhere">{fetchError}</p>}
      {reloadError && <p className="text-danger wrap-anywhere">{t('未合并统计刷新失败：')}{reloadError}</p>}
    </div>
  )
}
