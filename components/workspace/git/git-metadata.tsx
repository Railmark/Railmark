import { ScrollArea } from '@/components/ui/scroll-area'
import { t } from '@/lib/i18n'
import { ArrowDown, ArrowUp, ChevronRight, GitBranch, GitMerge } from 'lucide-react'
import type { GitSnapshot } from '@/lib/mygo-git'
import type { GitRequest, GitStatus } from '@/lib/types'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { OverflowTip, Tip } from '@/components/ui/tip'

export function GitMetadata({ request, snapshot, status, mergeTarget, operationsDisabled }: {
  request: GitRequest
  snapshot: GitSnapshot
  status: GitStatus
  mergeTarget?: { label: string, onMerge: () => void }
  operationsDisabled: boolean
}) {
  const { delivery } = request
  const branch = status.branch || (status.head ? t('分离 HEAD') : t('未产生提交'))
  const changes = [
    { label: t('冲突'), count: status.conflicted },
    { label: t('已暂存'), count: status.staged },
    { label: t('未暂存'), count: status.unstaged },
    { label: t('未跟踪'), count: status.untracked },
  ].filter(item => item.count > 0)
  const rows = [
    [t('当前分支'), branch],
    ...(delivery ? [[t('预期开发分支'), delivery.branch || t('待绑定')], [t('目标合入分支'), delivery.baseBranch || t('未配置')]] : []),
    [t('本地跟踪上游'), status.upstream || t('未配置')],
    ...(delivery?.pushTarget ? [[t('预期推送目标'), delivery.pushTarget]] : []),
    [t('默认推送目标'), status.pushTarget || t('未解析')],
    [t('远程仓库'), snapshot.remote || t('未配置')],
  ]

  return (
    <Collapsible className="shrink-0 border-b px-2 py-0.5">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-2">
        <CollapsibleTrigger asChild>
          <Button type="button" variant="ghost" size="xs" className="group max-w-full min-w-0 justify-start">
            <GitBranch aria-hidden="true" className="text-muted-foreground" />
            <span className="shrink-0 text-muted-foreground">{t('本地检出')}</span>
            <OverflowTip className="min-w-0 truncate font-mono">{branch}</OverflowTip>
            <ChevronRight aria-hidden="true" className="size-3 text-muted-foreground group-aria-expanded:rotate-90 motion-safe:transition-transform" />
          </Button>
        </CollapsibleTrigger>
        <div role="group" aria-label={t('工作区状态与操作')} className="flex min-h-6 flex-wrap items-center gap-x-2 gap-y-0.5 px-1.5 text-xs text-muted">
          {changes.length === 0 && <span>{status.issue ? t('工作区未检查') : t('无未提交变更')}</span>}
          {changes.map(({ label, count }) => (
            <span key={label} className={label === t('冲突') ? 'text-danger' : undefined}>
              {label} <span className="font-medium tabular-nums">{count}</span>
            </span>
          ))}
          {status.trackingKnown && (
            <Tip content={t('相对 {0}', status.upstream)}>
              <span className="inline-flex items-center gap-0.5 tabular-nums">
                <ArrowUp aria-hidden="true" className="size-3" /><span className="sr-only">{t('领先')} </span>{status.ahead}
                <ArrowDown aria-hidden="true" className="ms-1 size-3" /><span className="sr-only">{t('落后')} </span>{status.behind}
              </span>
            </Tip>
          )}
          {mergeTarget && (
            <Button type="button" size="xs" variant="ghost" className="text-xs" disabled={operationsDisabled}
              onClick={mergeTarget.onMerge} aria-label={t('合并 {0} 到当前分支', mergeTarget.label)}>
              <GitMerge aria-hidden="true" />{t('合并')} {mergeTarget.label}
            </Button>
          )}
        </div>
      </div>
      <CollapsibleContent>
        <ScrollArea scrollbarSize="thin" viewportProps={{ size: 0, className: 'max-h-[min(6rem,14vh)]' }}>
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 gap-y-1 px-1.5 py-1 text-xs "
            tabIndex={0} aria-label={t('Git 工作区详情')}>
            {rows.map(([label, value]) => (
              <div key={label} className="contents">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="font-mono wrap-anywhere select-text">{value}</dd>
              </div>
            ))}
          </dl>
        </ScrollArea>
      </CollapsibleContent>
    </Collapsible>
  )
}
