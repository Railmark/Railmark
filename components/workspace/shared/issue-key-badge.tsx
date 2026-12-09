import { cn } from '../../../lib/utils'

export function IssueKeyBadge({ issueKey, className }: { issueKey?: string, className?: string }) {
  if (!issueKey) return null
  return (
    <span className={cn('shrink-0 font-mono text-xs tabular-nums text-muted', className)}>
      {issueKey}
    </span>
  )
}
