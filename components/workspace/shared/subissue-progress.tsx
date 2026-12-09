import { ListChecks } from 'lucide-react'
import type { Requirement } from '../../../lib/mygo'

export function SubIssueProgress({ subIssues }: { subIssues: Requirement[] }) {
  if (!subIssues.length) return null
  const done = subIssues.filter(item => item.state === 'done').length
  return (
    <span className="inline-flex shrink-0 items-center gap-1 rounded bg-default/50 px-1.5 py-0.5 text-xs tabular-nums text-muted"
      title={`子任务完成 ${done} / ${subIssues.length}`}>
      <ListChecks aria-hidden="true" className="size-3" />
      {done}/{subIssues.length}
    </span>
  )
}
