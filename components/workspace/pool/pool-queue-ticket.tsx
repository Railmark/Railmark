import { Bug, CodeXml, File, FileText, ListTree, LockKeyhole, Sparkles } from 'lucide-react'
import { useMemo } from 'react'
import { useTeamStore } from '@/lib/cloud/team-store'
import type { TeamActor } from '@/lib/cloud/types'
import { useCollabList } from '@/lib/collab/store'
import { priorityLabel, requirementStateLabel } from '@/lib/constants'
import { t } from '@/lib/i18n'
import type { Requirement, Version } from '@/lib/mygo'
import { requirementType, requirementTypeLabel } from '@/lib/requirement-type'
import { directionOf } from '../dashboard/dashboard-data'
import { PriorityGlyph } from '../shared/priority-picker'
import { StateGlyph } from '../shared/status'
import { BotCharacterAvatar } from '../team/bot-character-avatar'
import { OverflowTip, Tip } from '@/components/ui/tip'
import styles from './pool-queue.module.scss'

const icons = { business: FileText, fix: Bug, technical: CodeXml, experience: Sparkles, uncategorized: File }

// One lookup per requirement, independent of the number of sessions and visible tickets.
export function useQueueBots() {
  const sessions = useCollabList()
  const actors = useTeamStore(s => s.actors)
  return useMemo(() => {
    const bots = new Map(actors.filter(a => a.kind === 'bot').map(a => [a.id, a]))
    const current = new Map<number, TeamActor>()
    for (const session of sessions) {
      if (session.status === 'completed' || current.has(session.requirementId)) continue
      const stage = session.stages[session.stageIndex]
      const bot = bots.get(session.override?.actorId ?? stage?.actorId)
      if (bot) current.set(session.requirementId, bot)
    }
    return current
  }, [sessions, actors])
}

export function PoolTicket({ item, version, subIssues, bot }: {
  item: Requirement, version?: Version, subIssues?: Requirement[], bot?: TeamActor
}) {
  const type = requirementType(item)
  const Icon = icons[type]
  const date = item.plannedDate
  const locked = version?.state === 'released'
  const done = subIssues?.filter(child => child.state === 'done').length
  return <span className={styles.ticket}>
    <span>
      <Tip content={requirementStateLabel(item.state)}><span><StateGlyph state={item.state} /></span></Tip>
      <OverflowTip as="strong">{item.title}</OverflowTip>
      <Tip content={priorityLabel(item.priority)}><span className="ms-auto shrink-0"><PriorityGlyph priority={item.priority} /></span></Tip>
    </span>
    <span>
      <Tip content={requirementTypeLabel(type)}><span data-type={type}><Icon size={12} aria-hidden /></span></Tip>
      <Tip content={directionOf(item)}><span className="font-mono">{item.key}</span></Tip>
      <OverflowTip className="truncate" text={item.assignee}>{item.assignee || t('未指派')}</OverflowTip>
      {!!subIssues?.length && <Tip content={t('子任务完成 {0} / {1}', done, subIssues.length)}><span><ListTree size={12} aria-hidden />{done}/{subIssues.length}</span></Tip>}
      <Tip content={bot?.displayName} disabled={!bot}>
        <span className="ms-auto shrink-0">
          {bot && <BotCharacterAvatar size={17} avatar={bot.botConfig?.avatar}
            seed={{ id: bot.id, name: bot.displayName, role: bot.botRole }} />}
        </span>
      </Tip>
      <Tip content={version?.name} disabled={!version?.name}>
        <span className="shrink-0 tabular-nums">
          {locked ? <><LockKeyhole size={12} aria-hidden />{t('已发布')}</> : date ? date.slice(5).replace('-', '/') : t('未定日期')}
        </span>
      </Tip>
    </span>
  </span>
}
