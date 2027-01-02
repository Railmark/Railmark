'use client'

import { CalendarClock, Check, FolderGit2, Sparkles } from 'lucide-react'
import { OverflowTip } from '@/components/ui/tip'
import type { TeamActor } from '@/lib/cloud/types'
import { openSession } from '@/lib/collab/store'
import type { CollabSession } from '@/lib/collab/types'
import { t } from '@/lib/i18n'
import type { Delivery, Requirement, Workspace } from '@/lib/mygo'
import type { GitRequest } from '@/lib/types'
import { MemberAvatar } from '../collab/group-avatar'
import {
  collabStatusMeta,
  formatWaitDuration,
  parseAcceptanceLines,
  shortDate,
  type WorkItem,
} from './my-work-model'
import listStyles from './my-work.module.scss'
import styles from './my-work-stage.module.scss'

export function MyWorkStageBody({
  item,
  data,
  actors,
  linkedSession,
  onOpenProject,
  onGit,
}: {
  item: WorkItem
  data: Workspace
  actors: TeamActor[]
  linkedSession?: CollabSession
  onOpenProject?: (id: number) => void
  onGit?: (request?: GitRequest) => void
}) {
  const linkedReq = item.requirement
  const deliveries = linkedReq?.projects ?? []
  const projectMap = new Map(data.projects.map(p => [p.id, p]))
  const activeStage = linkedSession?.stages?.[linkedSession.stageIndex]
  const activeStageTitle = activeStage?.title || ''
  const sessionActor = activeStage ? actors.find(a => a.id === activeStage.actorId) : undefined

  function actorName(id?: number, fallback?: string): string {
    if (id) {
      const found = actors.find(a => a.id === id)
      if (found) return found.displayName
    }
    return fallback || '—'
  }

  function handleDeliveryClick(delivery: Delivery, req?: Requirement) {
    if (onGit && delivery.directoryId) {
      onGit({
        projectId: delivery.projectId,
        directoryId: delivery.directoryId,
        name: delivery.projectName,
        path: delivery.path,
        requirementId: req?.id,
        delivery,
      })
      return
    }
    if (delivery.projectId) onOpenProject?.(delivery.projectId)
  }

  const latestCollabSummary = item.kind === 'collab_gate'
    ? ([...item.session.messages].reverse().find(m => !m.canceled && m.text.trim())?.text
      || [...item.session.docs].reverse().find(d => d.summary.trim())?.summary
      || '')
    : ''
  const acceptanceItems = item.kind === 'requirement' ? parseAcceptanceLines(item.requirement.acceptance) : []
  const reqDescription = item.kind === 'requirement'
    ? [item.requirement.background, item.requirement.implementation, item.requirement.scope]
      .map(s => s?.trim()).filter(Boolean).join('\n\n')
    : ''

  return (
    <div key={item.id} className={styles.bodyStack}>
      <div className={styles.contextWell}>
        {item.kind === 'collab_gate' ? (
          <>
            <div className={styles.wellSection}>
              <div className={styles.wellLead}>{item.session.name || item.badge}</div>
              <div className={styles.metaStrip}>
                {activeStageTitle ? <span className={styles.metaChip}><strong>{activeStageTitle}</strong></span> : null}
                <span className={styles.metaChip}>{formatWaitDuration(item.session.updatedAt)}</span>
              </div>
            </div>
            {item.session.gate?.reason ? (
              <div className={styles.wellSection}>
                <div className={styles.wellHeading}>{t('阻塞原因')}</div>
                <p className={styles.wellText}>{item.session.gate.reason}</p>
              </div>
            ) : null}
            {latestCollabSummary ? (
              <div className={styles.wellSection}>
                <div className={styles.wellHeading}>{t('最新协作摘要')}</div>
                <p className={styles.wellText}>{latestCollabSummary}</p>
              </div>
            ) : null}
          </>
        ) : item.kind === 'handoff' ? (
          <>
            <div className={styles.wellSection}>
              <div className={styles.wellLead}>
                {item.task.label} · {t('第 {0} 版', item.task.round.revision)}
              </div>
              <div className={styles.metaStrip}>
                <span className={styles.metaChip}>
                  {t('产品负责人')} <strong>{actorName(item.task.round.productActorId)}</strong>
                </span>
                <span className={styles.metaChip}>
                  {t('研发负责人')} <strong>{actorName(item.task.round.engineerId)}</strong>
                </span>
              </div>
            </div>
            {(item.task.round.reason || item.task.round.summary) ? (
              <div className={styles.wellSection}>
                <div className={styles.wellHeading}>{t('交接说明')}</div>
                <p className={styles.wellText}>{item.task.round.reason || item.task.round.summary}</p>
              </div>
            ) : null}
            {item.task.round.questions.length > 0 ? (
              <div className={styles.wellSection}>
                <div className={styles.wellHeading}>{t('待确认问题')}</div>
                <div className={styles.qaList}>
                  {item.task.round.questions.map(q => (
                    <div key={q.id} className={styles.qaRow}>
                      <div className={styles.qaHeader}>
                        <span className={styles.qaQ}>{q.question}</span>
                        {q.clause ? <span className={styles.qaClause}>{q.clause}</span> : null}
                      </div>
                      <p className={styles.qaAnswer} data-empty={!q.answer?.trim() || undefined}>
                        {q.answer?.trim() || t('待补充回复')}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </>
        ) : (
          <>
            <div className={styles.wellSection}>
              <div className={styles.wellHeading}>{t('背景与实现')}</div>
              {reqDescription
                ? <p className={styles.wellText}>{reqDescription}</p>
                : <p className={styles.wellMuted}>{t('暂无详细背景描述，可前往需求详情补充。')}</p>}
            </div>
            {acceptanceItems.length > 0 ? (
              <div className={styles.wellSection}>
                <div className={styles.wellHeading}>{t('验收条件')}</div>
                <ul className={styles.checkList}>
                  {acceptanceItems.map((entry, idx) => (
                    <li key={idx} className={styles.checkItem}>
                      <span className={styles.checkBox} data-checked={entry.checked || undefined} aria-hidden="true">
                        {entry.checked ? <Check className="size-2.5" /> : null}
                      </span>
                      <span>{entry.text}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {item.requirement.latestLog?.trim() ? (
              <div className={styles.logFoot}>
                <span className={styles.wellHeading}>{t('最新动态')}</span>
                <span className={styles.wellMuted}>{item.requirement.latestLog}</span>
              </div>
            ) : null}
          </>
        )}
      </div>

      {/* Flattened 1-layer Engineering Context (zero nested card borders) */}
      <aside className={styles.flatSection} aria-label={t('关联工程上下文')}>
        <div className={styles.flatSectionTitle}>{t('关联工程上下文')}</div>

        <div className={styles.flatRow}>
          <span className={styles.flatKey}>
            <FolderGit2 className="size-3.5" aria-hidden="true" />
            <span>{t('本地目录与分支')}</span>
          </span>
          <div className={styles.flatVal}>
            {deliveries.length === 0 ? (
              <span className={styles.tileEmpty}>{t('暂未关联本地目录')}</span>
            ) : (
              deliveries.map((d, idx) => {
                const fallbackBranch = projectMap.get(d.projectId)?.defaultBaseBranch || d.baseBranch
                const branchText = d.branch || fallbackBranch || 'main'
                return (
                  <button
                    key={`${d.projectId}-${d.directoryId}-${idx}`}
                    type="button"
                    className={styles.deliveryBtn}
                    onClick={() => handleDeliveryClick(d, linkedReq)}
                  >
                    <OverflowTip className={styles.deliveryName}>{d.projectName}</OverflowTip>
                    <OverflowTip className={styles.branchMono} text={branchText}>⎇ {branchText}</OverflowTip>
                  </button>
                )
              })
            )}
          </div>
        </div>

        <div className={styles.flatRow}>
          <span className={styles.flatKey}>
            <Sparkles className="size-3.5" aria-hidden="true" />
            <span>{t('协作编排进度')}</span>
          </span>
          <div className={styles.flatVal}>
            {!linkedSession ? (
              <span className={styles.tileEmpty}>{t('暂未启动协作会话')}</span>
            ) : (
              <button
                type="button"
                className={styles.collabBtn}
                onClick={() => openSession(linkedSession.id, undefined, linkedSession.gate?.id)}
              >
                <span className={listStyles.workBadge} data-tone={collabStatusMeta(linkedSession.status).tone}>
                  {collabStatusMeta(linkedSession.status).label}
                </span>
                <span className={styles.collabActorRow}>
                  {sessionActor ? <MemberAvatar actor={sessionActor} size={20} /> : null}
                  <OverflowTip className={styles.deliveryName}>{activeStageTitle || linkedSession.name}</OverflowTip>
                </span>
              </button>
            )}
          </div>
        </div>

        <div className={styles.flatRow}>
          <span className={styles.flatKey}>
            <CalendarClock className="size-3.5" aria-hidden="true" />
            <span>{t('排期与角色')}</span>
          </span>
          <div className={styles.kvGrid}>
            <div className={styles.kvRow}>
              <span className={styles.kvKey}>{t('所属版本')}</span>
              <span className={styles.kvVal}>{item.version?.name || '—'}</span>
            </div>
            <div className={styles.kvRow}>
              <span className={styles.kvKey}>{t('计划日期')}</span>
              <span className={styles.kvVal}>{shortDate(linkedReq?.plannedDate) || t('未排期')}</span>
            </div>
            <div className={styles.kvRow}>
              <span className={styles.kvKey}>{t('产品负责人')}</span>
              <span className={styles.kvVal}>
                {actorName(linkedReq?.productActorId ?? (item.kind === 'handoff' ? item.task.round.productActorId : undefined))}
              </span>
            </div>
            <div className={styles.kvRow}>
              <span className={styles.kvKey}>{t('研发负责人')}</span>
              <span className={styles.kvVal}>
                {actorName(
                  linkedReq?.engineerId ?? linkedReq?.assigneeActorId ?? (item.kind === 'handoff' ? item.task.round.engineerId : undefined),
                  linkedReq?.assignee,
                )}
              </span>
            </div>
          </div>
        </div>
      </aside>
    </div>
  )
}
