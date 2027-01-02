import { t } from '@/lib/i18n'
import { AlertTriangle, User } from 'lucide-react'
import { useTeamStore } from '@/lib/cloud/team-store'
import type { Requirement } from '@/lib/mygo'
import { cn } from '@/lib/utils'
import { Badge } from '@/components/ui/badge'
import { Tip } from '@/components/ui/tip'
import { BotEngineIcon } from '../team/bot-engine-avatar'
import { actorInitials } from '../team/squad-actor-picker'
import { SubIssueProgress } from './subissue-progress'

export function RequirementMetaBadges({
  subIssues,
  labels,
  assignee, assigneeActorId,
  issueCount,
  compact = false,
}: {
  subIssues: Requirement[]
  labels: string[]
  assignee?: string
  assigneeActorId?: number
  issueCount: number
  compact?: boolean
}) {
  const actors = useTeamStore(state => state.actors)
  const matches = actors.filter(a => a.displayName === assignee)
  const matchedActor = assigneeActorId ? actors.find(a => a.id === assigneeActorId) : matches.length === 1 ? matches[0] : undefined
  const isBot = matchedActor?.kind === 'bot'

  return (
    <>
      <SubIssueProgress subIssues={subIssues} />
      {labels.slice(0, 2).map(label => (
        <Badge key={label} variant="outline" className="h-[18px] rounded-full border-border-subtle bg-transparent px-2 text-[10.5px] leading-none font-normal text-muted">{label}</Badge>
      ))}
      {assignee && (
        <Tip content={t('负责人：{0}', assignee)}>
          <span className={compact ? 'inline-flex items-center gap-1 text-muted' : 'hidden max-w-28 items-center gap-1.5 truncate text-xs text-muted @min-[30rem]:inline-flex @min-[50rem]:max-w-40 @min-[72rem]:max-w-52'}>
            {isBot ? (
              <BotEngineIcon engine={matchedActor?.botEngine} className="size-3.5 shrink-0" />
            ) : matchedActor ? (
              <span
                aria-hidden="true"
                className={cn(
                  'inline-flex size-4 shrink-0 items-center justify-center rounded-full text-[9.5px] font-semibold leading-none',
                  matchedActor.userId ? 'bg-accent-soft text-accent-soft-foreground' : 'bg-default text-foreground',
                )}
              >
                {actorInitials(matchedActor.displayName)}
              </span>
            ) : (
              <User aria-hidden="true" className="size-3 shrink-0" />
            )}
            <span className="truncate">{assignee}{matchedActor && matches.length > 1 ? ' #' + matchedActor.id : !matchedActor ? t(' · 待核对') : ''}</span>
          </span>
        </Tip>
      )}
      {issueCount > 0 && (
        <Tip content={t('{0} 个异常项目', issueCount)}>
          <span className="inline-flex items-center gap-0.5 text-xs tabular-nums text-danger">
            <AlertTriangle aria-hidden="true" className="size-3" />
            {issueCount}
            <span className="sr-only"> {t('个异常项目')}</span>
          </span>
        </Tip>
      )}
    </>
  )
}
