'use client'

import { ArrowUpRight } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { getBotSkillNames } from '@/lib/cloud/bot-templates'
import type { TeamActor, TeamWorkflow } from '@/lib/cloud/types'
import { BOT_ENGINE_LABELS } from '@/lib/cloud/workflow-templates'
import { t } from '@/lib/i18n'
import { OverflowTip, Tip } from '@/components/ui/tip'
import { useWorkspace } from '@/lib/workspace-store'
import { Button } from '@/components/ui/button'
import { BotCharacterAvatar } from './bot-character-avatar'
import { SquadActorInspectPopover } from './squad-actor-inspect-popover'
import { actorInitials } from './squad-actor-picker'
import { matchNodeBot } from './squad-workflow-rail'
import { computeActorWorkloads, computeSquadAvgLoad } from './workload-utils'
import styles from './squad-views.module.scss'

export function SquadRoster({
  squadId,
  issuePrefix,
  humans,
  bots,
  workflow,
  actors = [],
  myActorId,
  highlightedBotId,
  highlightHumans = false,
  onHoverBot,
  onSelectBot,
  onOpenBots,
  onOpenMember,
}: {
  squadId: number
  issuePrefix?: string
  humans: TeamActor[]
  bots: TeamActor[]
  workflow?: TeamWorkflow
  actors?: TeamActor[]
  myActorId?: number
  highlightedBotId?: number
  highlightHumans?: boolean
  onHoverBot?: (botId?: number) => void
  onSelectBot?: (botId: number) => void
  onOpenBots?: (triggerId: string, botId?: number) => void
  onOpenMember?: (memberId: number) => void
}) {
  const data = useWorkspace(s => s.data)
  const workloads = useMemo(() => computeActorWorkloads(data), [data])
  const squadLoad = useMemo(() => computeSquadAvgLoad(humans, workloads), [humans, workloads])
  const [inspectActorId, setInspectActorId] = useState<number>()
  const inspectAnchorRef = useRef<HTMLElement | null>(null)

  const stepsByBotId = useMemo(() => {
    const map = new Map<number, string[]>()
    if (!workflow) return map
    workflow.nodes.forEach((node, index) => {
      const matched = matchNodeBot(node, actors.length ? actors : bots)
      if (!matched) return
      const step = String(index + 1).padStart(2, '0')
      const list = map.get(matched.id) ?? []
      list.push(step)
      map.set(matched.id, list)
    })
    return map
  }, [workflow, actors, bots])

  const inspectActor = useMemo(() => {
    if (inspectActorId === undefined) return null
    return bots.find(b => b.id === inspectActorId) ?? humans.find(h => h.id === inspectActorId) ?? null
  }, [inspectActorId, bots, humans])

  const inspectStepBadge = useMemo(() => {
    if (!inspectActor || inspectActor.kind !== 'bot') return undefined
    const steps = stepsByBotId.get(inspectActor.id)
    return !inspectActor.enabled ? t('已停用') : steps?.length ? `#${steps[0]}` : t('按需')
  }, [inspectActor, stepsByBotId])

  function toggleInspect(actor: TeamActor, trigger: HTMLElement) {
    inspectAnchorRef.current = trigger
    setInspectActorId(prev => (prev === actor.id ? undefined : actor.id))
  }

  return (
    <div className={styles.rosterStack}>
      <section className="min-w-0" aria-label={t('Bot 机器')}>
        <div className={styles.sectionHead}>
          <h3>{t('协同 Bot 编队')} <span className="tabular-nums">{bots.length}</span></h3>
          {onOpenBots && (
            <Button id={`squad-${squadId}-bots`} type="button" size="xs" variant="ghost"
              className="h-6 shrink-0 whitespace-nowrap rounded-full text-accent-soft-foreground"
              onClick={event => onOpenBots(event.currentTarget.id)}>
              <span>{t('管理 Bot')}</span>
              <ArrowUpRight aria-hidden className="size-3 shrink-0" />
            </Button>
          )}
        </div>

        {!bots.length ? <p className={styles.empty}>{t('暂未编入 Bot')}</p> : (
          <ul className={styles.botGrid}>
            {bots.map(bot => {
              const firstSkill = getBotSkillNames(bot.botConfig)[0]
              const meta = [firstSkill, bot.botEngine && BOT_ENGINE_LABELS[bot.botEngine]].filter(Boolean).join(' · ')
              const steps = stepsByBotId.get(bot.id)
              const badge = !bot.enabled ? t('已停用') : steps?.length ? `#${steps[0]}` : t('按需')
              const lit = highlightedBotId === bot.id
              const expanded = inspectActorId === bot.id
              return (
                <li key={bot.id} className="min-w-0">
                  <button
                    id={`squad-${squadId}-bot-${bot.id}`}
                    type="button"
                    className={styles.botCard}
                    aria-haspopup="dialog"
                    aria-expanded={expanded}
                    data-highlighted={lit || expanded || undefined}
                    onMouseEnter={() => onHoverBot?.(bot.id)}
                    onMouseLeave={() => onHoverBot?.(undefined)}
                    onClick={e => { onSelectBot?.(bot.id); toggleInspect(bot, e.currentTarget) }}
                  >
                    <BotCharacterAvatar
                      avatar={bot.botConfig?.avatar}
                      seed={{ id: bot.id, name: bot.displayName, role: bot.botRole, slotKey: bot.botConfig?.slotKey }}
                      size={22}
                      disabled={!bot.enabled}
                    />
                    <span className={styles.botCardBody}>
                      <OverflowTip as="strong" className={styles.botCardName}>{bot.displayName}</OverflowTip>
                      {meta && <OverflowTip className={styles.botCardMeta}>{meta}</OverflowTip>}
                    </span>
                    <span className={styles.botStepTag} data-highlighted={lit || expanded || undefined}>{badge}</span>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      <section className="min-w-0" aria-label={t('编组成员')}>
        <div className={styles.sectionHead}>
          <div className="flex min-w-0 items-center gap-2">
            <h3>{t('编组成员')} <span className="tabular-nums">{humans.length}</span></h3>
            {humans.length > 0 && (
              <Tip content={squadLoad.breakdown || undefined} disabled={!squadLoad.breakdown}><span className={styles.avgLoadTag}
                data-over={squadLoad.avg > 100 || undefined}>
                {t('均载 {0}%', squadLoad.avg)}
              </span></Tip>
            )}
          </div>
          {issuePrefix && <span className={styles.prefixCaption}>{t('编号前缀')} {issuePrefix}</span>}
        </div>
        {!humans.length ? <p className={styles.empty}>{t('暂未编入成员')}</p> : (
          <div className={styles.humanPills} role="list">
            {humans.map(member => {
              const jobs = (member as TeamActor & { jobs?: string[] }).jobs
              const wl = workloads.get(member.id)
              const load = wl?.percent ?? 0
              const expanded = inspectActorId === member.id
              return (
                <button
                  key={member.id}
                  id={`squad-${squadId}-member-${member.id}`}
                  type="button"
                  role="listitem"
                  aria-haspopup="dialog"
                  aria-expanded={expanded}
                  className={styles.humanPill}
                  data-highlighted={highlightHumans || expanded || undefined}
                  onClick={e => toggleInspect(member, e.currentTarget)}
                >
                  <span className={styles.humanAva} data-bound={Boolean(member.userId) || undefined}>
                    {actorInitials(member.displayName)}
                  </span>
                  <strong className={styles.humanName}>{member.displayName}</strong>
                  {myActorId === member.id && !member.displayName.startsWith(t('我')) && (
                    <span className={styles.self}>{t('我')}</span>
                  )}
                  {!!jobs?.length && <span className={styles.humanJob}>{jobs[0]}</span>}
                  <Tip content={wl?.breakdown || undefined} disabled={!wl?.breakdown}><span className={styles.humanLoadWrap}>
                    <span className={styles.humanLoadBar} aria-hidden>
                      <span className={styles.humanLoadFill} data-over={load > 100 || undefined} data-zero={load === 0 || undefined}
                        style={{ width: `${Math.min(100, load)}%` }} />
                    </span>
                    <span className={styles.humanLoad} data-over={load > 100 || undefined}>{load}%</span>
                  </span></Tip>
                </button>
              )
            })}
          </div>
        )}
      </section>

      <SquadActorInspectPopover
        open={Boolean(inspectActor)}
        anchor={inspectAnchorRef}
        actor={inspectActor}
        squadId={squadId}
        stepBadge={inspectStepBadge}
        workload={inspectActor ? workloads.get(inspectActor.id) : undefined}
        isSelf={Boolean(inspectActor && myActorId === inspectActor.id)}
        triggerId={inspectActor ? `squad-${squadId}-${inspectActor.kind === 'bot' ? 'bot' : 'member'}-${inspectActor.id}` : `squad-${squadId}-bots`}
        onOpenBots={onOpenBots}
        onOpenMember={onOpenMember}
        onClose={() => setInspectActorId(undefined)}
      />
    </div>
  )
}
