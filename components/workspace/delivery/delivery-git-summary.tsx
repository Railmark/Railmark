import { findDeliveryGit, notGitRepository, useDeliveryGit } from '../../../lib/delivery-git'
import type { Delivery } from '../../../lib/mygo'
import type { GitStatus } from '../../../lib/types'
import { cn } from '../../../lib/utils'
import { localBranchName } from '../../../lib/workspace-data'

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
  if (status.issue === notGitRepository) return <p className="px-1 text-xs text-muted-foreground">目录不是 Git 仓库</p>
  if (status.issue) return null

  const bound = localBranchName(delivery.branch)
  const current = status.branch || '分离 HEAD'
  const facts: { key: string, text: string, strong?: boolean }[] = []
  const missing: string[] = []
  // 没绑定开发分支时只保留「当前检出」，不堆未设置的配置和 0 值。
  if (bound) {
    if (!delivery.baseBranch) missing.push('目标合入分支')
    else if (value?.unmergedBase) {
      if (value.unmergedCount > 0) facts.push({ key: 'unmerged', text: `${value.unmergedCount} 未合并`, strong: true })
    } else if (value?.issue) facts.push({ key: 'unmerged', text: value.issue })
    if (!status.upstream) missing.push('上游')
    else if (!status.trackingKnown) facts.push({ key: 'ahead', text: '上游分支已不存在' })
    else if (status.ahead > 0) facts.push({ key: 'ahead', text: `↑${status.ahead} 未推送` })
  }
  const unmergedShown = facts.some(fact => fact.key === 'unmerged' && fact.strong)
  const local = unmergedShown && !!value?.unmergedBase && !value.unmergedBase.startsWith('origin/')

  return (
    <div className="space-y-0.5 px-1 text-xs text-muted-foreground">
      {bound !== status.branch && (
        <p className="font-mono wrap-anywhere" title={`当前检出 ${current}`}>
          {bound ? <><span className="font-sans">当前 </span>{current}</> : <><span className="font-sans">当前检出 </span>{current}</>}
        </p>
      )}
      {facts.length > 0 && (
        <p className="flex flex-wrap items-center gap-x-2 tabular-nums">
          {facts.map(fact => (
            <span key={fact.key} className={cn(fact.strong && 'font-medium text-warning')}>{fact.text}</span>
          ))}
        </p>
      )}
      {missing.length > 0 && <p>未设置{missing.join('和')}</p>}
      {local && <p>按本地目标分支计算</p>}
      {fetchError && <p>{fetchError}</p>}
      {reloadError && <p>未合并统计刷新失败：{reloadError}</p>}
    </div>
  )
}
