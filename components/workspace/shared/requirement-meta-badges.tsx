import { AlertTriangle, Bot, User } from 'lucide-react'
import { useTeamStore } from '../../../lib/cloud/team-store'
import type { Requirement } from '../../../lib/mygo'
import { Badge } from '../../ui/badge'
import { SubIssueProgress } from './subissue-progress'

export function RequirementMetaBadges({
  subIssues,
  labels,
  assignee,
  issueCount,
  compact = false,
}: {
  subIssues: Requirement[]
  labels: string[]
  assignee?: string
  issueCount: number
  compact?: boolean
}) {
  const actors = useTeamStore(state => state.actors)
  const isBot = Boolean(assignee && actors.some(a => a.kind === 'bot' && a.displayName === assignee))

  return (
    <>
      <SubIssueProgress subIssues={subIssues} />
      {labels.slice(0, 2).map(label => (
        <Badge key={label} variant="outline" className="text-xs font-normal">{label}</Badge>
      ))}
      {assignee && (
        <span className={compact ? 'inline-flex items-center gap-1 text-muted' : 'hidden max-w-20 items-center gap-1 truncate text-xs text-muted @min-[30rem]:inline-flex'}
          title={`负责人：${assignee}`}>
          {isBot
            ? <Bot aria-hidden="true" className="size-3 shrink-0 text-accent" />
            : <User aria-hidden="true" className="size-3 shrink-0" />}
          <span className="truncate">{assignee}</span>
        </span>
      )}
      {issueCount > 0 && (
        <span className="inline-flex items-center gap-0.5 text-xs tabular-nums text-danger" title={`${issueCount} 个异常项目`}>
          <AlertTriangle aria-hidden="true" className="size-3" />
          {issueCount}
          <span className="sr-only"> 个异常项目</span>
        </span>
      )}
    </>
  )
}
