'use client'

import { Avatar } from '@heroui/react/avatar'
import { ChevronRight, UserCheck } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTeamStore } from '@/lib/cloud/team-store'
import type { TeamActor } from '@/lib/cloud/types'
import { ROLE_LABELS } from '@/lib/cloud/workflow-templates'
import { t } from '@/lib/i18n'
import type { Requirement, Workspace } from '@/lib/mygo'
import { eligibleRecipients } from '@/lib/planning/handoff-ownership'
import { handoffTasks } from '@/lib/planning/handoff-tasks'
import { Button } from '@/components/ui/button'
import { HandoffInbox } from '../requirement/handoff-inbox'
import { EmptyPanel } from '../shared/empty-panel'
import { useHasWorkspaceHeader, WorkspaceHeaderSlot } from '../shell/workspace-header-layout'
import { actorInitials, findCurrentUserActor } from './squad-actor-picker'
import { StaffingPanel } from './staffing-panel'
import styles from './my-work.module.scss'

type WorkFilter = 'all' | 'handoffs' | 'requirements' | 'staffing'

const FILTER_OPTIONS: { id: WorkFilter; getLabel: () => string }[] = [
  { id: 'all', getLabel: () => t('全部工作') },
  { id: 'handoffs', getLabel: () => t('待接交接') },
  { id: 'requirements', getLabel: () => t('我的需求') },
  { id: 'staffing', getLabel: () => t('版本排期') },
]

export function MyWorkPage({
  data,
  onOpenRequirement,
  onOpenSquad,
  onOpenTeam,
}: {
  data: Workspace
  onOpenRequirement: (item: Requirement) => void
  onOpenSquad: (id: number) => void
  onOpenTeam: () => void
}) {
  const hasHeader = useHasWorkspaceHeader()
  const { user, teams, activeTeamId, actors, squads } = useTeamStore()
  const [filter, setFilter] = useState<WorkFilter>('all')
  const cloud = teams.find(team => team.id === activeTeamId)?.source === 'cloud'

  const myActor = useMemo(() => (
    findCurrentUserActor(actors, cloud ? user?.id : 'local-owner')
      ?? (!cloud ? actors.find(actor => actor.kind === 'human' && actor.enabled) : undefined)
  ), [actors, user?.id, cloud])

  const openReqs = useMemo(() => {
    if (!myActor) return []
    return data.requirements.filter(r => (
      !r.parentId && r.state !== 'done' && r.state !== 'canceled'
      && (r.assigneeActorId === myActor.id || (!r.assigneeActorId && r.assignee === myActor.displayName))
    ))
  }, [data.requirements, myActor])

  const pendingHandoffCount = useMemo(() => {
    if (!myActor || !data.planning) return 0
    return handoffTasks(data, eligibleRecipients(actors))
      .filter(task => !task.frozen && task.ownerId === myActor.id).length
  }, [data, actors, myActor])

  const openVersions = useMemo(
    () => data.versions.filter(v => v.state === 'open'),
    [data.versions],
  )

  const versionAllocs = useMemo(() => {
    if (!myActor) return []
    const assignments = data.planning?.assignments ?? []
    return openVersions.map(v => ({
      version: v,
      percent: assignments
        .filter(a => a.actorId === myActor.id && a.versionId === v.id)
        .reduce((sum, a) => sum + (a.percent || 0), 0),
    })).filter(entry => entry.percent > 0)
  }, [data.planning?.assignments, openVersions, myActor])

  const totalPercent = versionAllocs.reduce((sum, entry) => sum + entry.percent, 0)
  const joinedSquads = useMemo(
    () => myActor ? squads.filter(sq => sq.actorIds.includes(myActor.id)) : [],
    [squads, myActor],
  )
  const versionNameById = useMemo(
    () => new Map(data.versions.map(v => [v.id, v.name])),
    [data.versions],
  )

  if (!myActor) {
    return (
      <section className={styles.page} aria-label={t('我的工作')}>
        <h1 className="sr-only">{t('我的工作')}</h1>
        <div className={styles.emptyWrap}>
          <EmptyPanel
            icon={<UserCheck className="size-4" />}
            title={t('当前账号尚未绑定团队成员席位')}
            body={t('前往「团队与成员」认领占位成员或加入小团队后，即可在此集中处理交接、需求与版本排期。')}
            action={
              <Button type="button" size="sm" className="rounded-full" onClick={onOpenTeam}>
                {t('前往团队与成员')}
              </Button>
            }
          />
        </div>
      </section>
    )
  }

  const jobs = (myActor as TeamActor & { jobs?: string[] }).jobs
  const profileSub = [ROLE_LABELS[myActor.role ?? 'member'], ...(jobs ?? [])].filter(Boolean).join(' · ')
  const filterTabs = (
    <div className={styles.filterRow} role="group" aria-label={t('我的工作')}>
      {FILTER_OPTIONS.map(opt => (
        <button key={opt.id} type="button" className={styles.filterPill}
          aria-pressed={filter === opt.id} onClick={() => setFilter(opt.id)}>
          {opt.getLabel()}
        </button>
      ))}
    </div>
  )
  const capBadge = (
    <span className={styles.capPill} data-over={totalPercent > 100 || undefined}>
      {t('当前总负荷 {0}%', totalPercent)}
    </span>
  )

  return (
    <section className={styles.page} aria-label={t('我的工作')}>
      <h1 className="sr-only">{t('我的工作')}</h1>
      {hasHeader ? (
        <WorkspaceHeaderSlot tabs={filterTabs} actions={capBadge} />
      ) : (
        <div className={styles.standaloneBar}>
          {filterTabs}
          {capBadge}
        </div>
      )}

      <div className={styles.container}>
        <div className={styles.mainCol}>
          {(filter === 'all' || filter === 'handoffs') && (
            <div className={styles.sectionCard}>
              <div className={styles.sectionHead}>
                <h2>{t('待接交接')}</h2>
                <span>{pendingHandoffCount}</span>
              </div>
              <HandoffInbox actorId={myActor.id} />
            </div>
          )}

          {(filter === 'all' || filter === 'requirements') && (
            <div className={styles.sectionCard}>
              <div className={styles.sectionHead}>
                <h2>{t('我负责的未完成需求')}</h2>
                <span>{openReqs.length}</span>
              </div>
              {openReqs.length === 0 ? (
                <p className={styles.emptyNote}>{t('当前没有指派给你的未完成需求')}</p>
              ) : (
                <ul className={styles.reqList}>
                  {openReqs.map(item => (
                    <li key={item.id}>
                      <button type="button" className={styles.reqRow} onClick={() => onOpenRequirement(item)}>
                        <span className={styles.reqMain}>
                          <span className={styles.reqKey}>{item.key}</span>
                          <span className={styles.reqTitle} title={item.title}>{item.title}</span>
                        </span>
                        <span className={styles.reqMeta}>
                          <span>{versionNameById.get(item.versionId) ?? ''}</span>
                          <ChevronRight size={13} aria-hidden className="shrink-0" />
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {(filter === 'all' || filter === 'staffing') && (
            <div className={styles.sectionCard}>
              <div className={styles.sectionHead}>
                <h2>{t('版本排期')}</h2>
                <span>{openVersions.length}</span>
              </div>
              <StaffingPanel actorId={myActor.id} />
            </div>
          )}
        </div>

        <aside className={styles.island} aria-label={t('个人负荷与编组')}>
          <div className={styles.profileRow}>
            <Avatar size="md" variant="soft" color={myActor.userId ? 'accent' : 'default'} className="shrink-0">
              <Avatar.Fallback>{actorInitials(myActor.displayName)}</Avatar.Fallback>
            </Avatar>
            <div className={styles.profileInfo}>
              <div className={styles.profileName} title={myActor.displayName}>{myActor.displayName}</div>
              <div className={styles.profileMeta} title={profileSub}>{profileSub}</div>
            </div>
          </div>

          <div className={styles.kpiGrid}>
            <div className={styles.kpiTile}>
              <span className={styles.kpiVal} data-over={totalPercent > 100 || undefined}>{totalPercent}%</span>
              <span className={styles.kpiLabel}>{t('当前总负荷')}</span>
            </div>
            <div className={styles.kpiTile}>
              <span className={styles.kpiVal}>{openReqs.length}</span>
              <span className={styles.kpiLabel}>{t('进行中需求')}</span>
            </div>
            <div className={styles.kpiTile}>
              <span className={styles.kpiVal}>{pendingHandoffCount}</span>
              <span className={styles.kpiLabel}>{t('待处理交接')}</span>
            </div>
          </div>

          {versionAllocs.length > 0 && (
            <div className={styles.islandSec}>
              <span className={styles.islandSecTitle}>{t('版本排期')}</span>
              <div className={styles.allocList}>
                {versionAllocs.map(({ version, percent }) => (
                  <div key={version.id} className={styles.allocItem}>
                    <div className={styles.allocTop}>
                      <span className={styles.allocName} title={version.name}>{version.name}</span>
                      <span className={styles.allocPct}>{percent}%</span>
                    </div>
                    <div className={styles.sparkTrack}>
                      <div className={styles.sparkFill} data-over={percent > 100 || undefined}
                        style={{ width: `${Math.min(100, percent)}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {joinedSquads.length > 0 && (
            <div className={styles.islandSec}>
              <span className={styles.islandSecTitle}>{t('小团队')}</span>
              <div className={styles.squadPills}>
                {joinedSquads.map(sq => (
                  <button key={sq.id} type="button" className={styles.squadPill} onClick={() => onOpenSquad(sq.id)}>
                    <span className={styles.squadPrefix}>{sq.issuePrefix}</span>
                    <span>{sq.name}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </aside>
      </div>
    </section>
  )
}
