'use client'

import { ArrowUpRight } from 'lucide-react'
import { useMemo } from 'react'
import { getBotSkillNames } from '@/lib/cloud/bot-templates'
import type { TeamActor, TeamWorkflow } from '@/lib/cloud/types'
import { BOT_ENGINE_LABELS } from '@/lib/cloud/workflow-templates'
import { t } from '@/lib/i18n'
import { useWorkspace } from '@/lib/workspace-store'
import { Button } from '@/components/ui/button'
import { BotCharacterAvatar } from './bot-character-avatar'
import { actorInitials } from './squad-actor-picker'
import { matchNodeBot } from './squad-workflow-rail'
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
  sideMode = false,
  onHoverBot,
  onSelectBot,
  onOpenBots,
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
  sideMode?: boolean
  onHoverBot?: (botId?: number) => void
  onSelectBot?: (botId: number) => void
  onOpenBots?: (triggerId: string) => void
}) {
  const data = useWorkspace(s => s.data)

  const loadByActor = useMemo(() => {
    const map = new Map<number, number>()
    if (!data?.planning?.assignments) return map
    const openVersions = new Set(data.versions.filter(v => v.state === 'open').map(v => v.id))
    for (const row of data.planning.assignments) {
      if (!openVersions.has(row.versionId)) continue
      map.set(row.actorId, (map.get(row.actorId) ?? 0) + row.percent)
    }
    return map
  }, [data])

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
          <ul className={sideMode ? styles.botGridSide : styles.botGridTop}>
            {bots.map(bot => {
              const firstSkill = getBotSkillNames(bot.botConfig)[0]
              const meta = [firstSkill, bot.botEngine && BOT_ENGINE_LABELS[bot.botEngine]].filter(Boolean).join(' · ')
              const steps = stepsByBotId.get(bot.id)
              const badge = !bot.enabled ? t('已停用') : steps?.length ? `#${steps[0]}` : t('按需')
              const lit = highlightedBotId === bot.id
              return (
                <li key={bot.id} className="min-w-0">
                  <button
                    type="button"
                    className={styles.botCard}
                    data-highlighted={lit || undefined}
                    onMouseEnter={() => onHoverBot?.(bot.id)}
                    onMouseLeave={() => onHoverBot?.(undefined)}
                    onClick={() => onSelectBot?.(bot.id)}
                  >
                    <BotCharacterAvatar
                      avatar={bot.botConfig?.avatar}
                      seed={{ id: bot.id, name: bot.displayName, role: bot.botRole, slotKey: bot.botConfig?.slotKey }}
                      size={22}
                      disabled={!bot.enabled}
                    />
                    <span className={styles.botCardBody}>
                      <strong className={styles.botCardName} title={bot.displayName}>{bot.displayName}</strong>
                      {meta && <span className={styles.botCardMeta} title={meta}>{meta}</span>}
                    </span>
                    <span className={styles.botStepTag} data-highlighted={lit || undefined}>{badge}</span>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      <section className="min-w-0" aria-label={t('编组成员')}>
        <div className={styles.sectionHead}>
          <h3>{t('编组成员')} <span className="tabular-nums">{humans.length}</span></h3>
          {issuePrefix && <span className={styles.prefixCaption}>{t('编号前缀')} {issuePrefix}</span>}
        </div>
        {!humans.length ? <p className={styles.empty}>{t('暂未编入成员')}</p> : (
          <div className={styles.humanPills} role="list">
            {humans.map(member => {
              const jobs = (member as TeamActor & { jobs?: string[] }).jobs
              const load = loadByActor.get(member.id) ?? 0
              return (
                <span key={member.id} role="listitem" className={styles.humanPill} data-highlighted={highlightHumans || undefined}>
                  <span className={styles.humanAva} data-bound={Boolean(member.userId) || undefined}>
                    {actorInitials(member.displayName)}
                  </span>
                  <strong className={styles.humanName}>{member.displayName}</strong>
                  {myActorId === member.id && !member.displayName.startsWith(t('我')) && (
                    <span className={styles.self}>{t('我')}</span>
                  )}
                  {!!jobs?.length && <span className={styles.humanJob}>{jobs[0]}</span>}
                  {load > 0 && (
                    <span className={styles.humanLoad} data-over={load > 100 || undefined}>{load}%</span>
                  )}
                </span>
              )
            })}
          </div>
        )}
      </section>
    </div>
  )
}
