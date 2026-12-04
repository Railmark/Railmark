import { findDeliveryGit, notGitRepository, useDeliveryGit } from '../../lib/delivery-git'
import type { Delivery } from '../../lib/mygo'
import type { GitStatus } from '../../lib/types'
import { cn } from '../../lib/utils'
import { localBranchName } from '../../lib/workspace-data'

// 需求详情项目行的 Git 摘要：当前分支（与绑定不一致时）、未合并、未推送。数字只来自本地已有记录。
export function DeliveryGitSummary({ requirementId, versionId, delivery, status }: {
  requirementId: number
  versionId: number
  delivery: Delivery
  status?: GitStatus
}) {
  const value = useDeliveryGit(state => findDeliveryGit(state.versions[versionId], requirementId, delivery))
  const fetchError = useDeliveryGit(state => state.fetchErrors[delivery.directoryId])
  if (!status) return null
  if (status.issue === notGitRepository) return <p className="px-1 text-xs text-muted-foreground">目录不是 Git 仓库</p>
  if (status.issue) return null

  const bound = localBranchName(delivery.branch)
  const current = status.branch || '分离 HEAD'
  const local = value?.unmergedBase && !value.unmergedBase.startsWith('origin/')
  const facts: { key: string, text: string, strong?: boolean }[] = []
  if (!delivery.baseBranch) facts.push({ key: 'base', text: '未设置目标合入分支' })
  else if (value?.unmergedBase) facts.push({ key: 'unmerged', text: `${value.unmergedCount} 未合并`, strong: value.unmergedCount > 0 })
  else if (value?.issue) facts.push({ key: 'unmerged', text: value.issue })
  facts.push(status.upstream
    ? { key: 'ahead', text: status.trackingKnown ? `↑${status.ahead} 未推送` : '上游分支已不存在' }
    : { key: 'ahead', text: '未设置上游' })

  return (
    <div className="space-y-0.5 px-1 text-xs text-muted-foreground">
      {bound !== status.branch && (
        <p className="font-mono wrap-anywhere" title={`当前检出 ${current}`}>
          {bound ? <><span className="font-sans">当前 </span>{current}</> : <><span className="font-sans">当前检出 </span>{current}</>}
        </p>
      )}
      <p className="flex flex-wrap items-center gap-x-2 tabular-nums">
        {facts.map(fact => (
          <span key={fact.key} className={cn(fact.strong && 'font-medium text-warning')}>{fact.text}</span>
        ))}
      </p>
      {local && <p>按本地目标分支计算</p>}
      {fetchError && <p>{fetchError}</p>}
    </div>
  )
}
