'use client'

import { ArrowLeft, ArrowUpRight, CheckCircle2, GitBranch, Inbox } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import type { TeamActor } from '@/lib/cloud/types'
import { openSession } from '@/lib/collab/store'
import type { CollabSession } from '@/lib/collab/types'
import { requirementStateLabel } from '@/lib/constants'
import { t } from '@/lib/i18n'
import type { Requirement, Workspace } from '@/lib/mygo'
import type { PageArchetype } from '@/lib/page-archetype'
import type { GitRequest } from '@/lib/types'
import { readableError } from '@/lib/utils'
import { useWorkspace } from '@/lib/workspace-store'
import { type ListPane, SeamlessPaneToggle } from '../shared/list-detail-split'
import { nextRequirementAction, type WorkItem } from './my-work-model'
import { MyWorkStageBody } from './my-work-stage-body'
import listStyles from './my-work.module.scss'
import styles from './my-work-stage.module.scss'

const BASE_STATES = [
  { id: 'todo', label: () => t('待办') },
  { id: 'in_progress', label: () => t('开发中') },
  { id: 'in_review', label: () => t('待评审') },
  { id: 'testing', label: () => t('测试中') },
  { id: 'done', label: () => t('已完成') },
] as const

export function MyWorkStage({
  pane,
  archetype = 'studio',
  mobileDetail,
  item,
  data,
  actors,
  latestSessionByReqId,
  onBackToList,
  onOpenRequirement,
  onOpenVersion,
  onOpenProject,
  onGit,
}: {
  pane: ListPane
  archetype?: PageArchetype
  mobileDetail: boolean
  item?: WorkItem
  data: Workspace
  actors: TeamActor[]
  latestSessionByReqId: Map<number, CollabSession>
  onBackToList: () => void
  onOpenRequirement: (req: Requirement) => void
  onOpenVersion: (id: number) => void
  onOpenProject?: (id: number) => void
  onGit?: (request?: GitRequest) => void
}) {
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState('')
  const [toast, setToast] = useState('')
  const toastTimer = useRef<number | null>(null)

  useEffect(() => { setActionError('') }, [item?.id])
  useEffect(() => () => { if (toastTimer.current) window.clearTimeout(toastTimer.current) }, [])

  function showToast(msg: string) {
    setToast(msg)
    if (toastTimer.current) window.clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setToast(''), 2600)
  }

  async function handleStateChange(req: Requirement, nextState: string) {
    if (busy || req.state === nextState) return
    setBusy(true)
    setActionError('')
    try {
      await useWorkspace.getState().updateRequirementState(req.id, nextState, req.revision)
      showToast(t('状态已更新：{0} → {1}', req.key, requirementStateLabel(nextState)))
    } catch (err) {
      setActionError(readableError(err))
    } finally {
      setBusy(false)
    }
  }

  async function handleAcceptHandoff(req: Requirement, expectedRound: number) {
    if (busy || !data.planning) return
    setBusy(true)
    setActionError('')
    try {
      await useWorkspace.getState().plan(
        { kind: 'handoff', action: 'continue', requirementId: req.id, expectedRound },
        data.planning.revision,
      )
      showToast(t('已确认接手：{0}', req.key))
    } catch (err) {
      setActionError(readableError(err))
    } finally {
      setBusy(false)
    }
  }

  if (!item) {
    return (
      <div className={styles.stageShell} data-archetype={archetype}>
        <div className={styles.stageInner}>
          {pane.collapsed ? (
            <div className={styles.stageHeader}>
              <SeamlessPaneToggle pane={pane} />
            </div>
          ) : null}
          <div className={styles.emptyStage}>
            <Inbox className="size-5 text-muted" aria-hidden="true" />
            <div className={styles.emptyTitle}>{t('准备就绪，等待首项工作')}</div>
            <p className={styles.emptyBody}>{t('写下第一条需求或导入项目后，这里会汇总待你确认与推进的工作。')}</p>
            <Button type="button" size="xs" variant="secondary" className="rounded-full px-3" onClick={() => onOpenVersion(0)}>
              <span>{t('前往需求池')}</span>
              <ArrowUpRight className="size-3" aria-hidden="true" />
            </Button>
          </div>
        </div>
      </div>
    )
  }

  const linkedReq = item.requirement
  const linkedSession = item.kind === 'collab_gate'
    ? item.session
    : (linkedReq ? latestSessionByReqId.get(linkedReq.id) : undefined)
  const showStateSwitcher = Boolean(linkedReq && (item.kind === 'requirement' || item.kind === 'handoff'))
  const stateOptions = linkedReq?.state === 'backlog'
    ? [{ id: 'backlog', label: () => t('待规划') }, ...BASE_STATES]
    : BASE_STATES
  const advanceAction = item.kind === 'requirement' ? nextRequirementAction(item.requirement.state) : null

  return (
    <div className={styles.stageShell} data-archetype={archetype}>
      <div className={styles.stageInner}>
        <header className={styles.stageHeader}>
          <div className={styles.headerLead}>
            {pane.collapsed ? <SeamlessPaneToggle pane={pane} /> : null}
            {!pane.desktop && mobileDetail ? (
              <button type="button" className={styles.mobileBackBtn} onClick={onBackToList}>
                <ArrowLeft className="size-3" aria-hidden="true" />
                <span>{t('返回列表')}</span>
              </button>
            ) : null}
            <div className={styles.headerMetaWrap}>
              <div className={styles.headerMetaRow}>
                <span className={listStyles.workBadge} data-tone={item.badgeTone}>{item.badge}</span>
                <span className={listStyles.workKey}>{item.key}</span>
                {item.secondaryTag ? <span className={styles.followTag}>{item.secondaryTag}</span> : null}
                {item.version ? (
                  <button type="button" className={styles.versionPill} onClick={() => onOpenVersion(item.version!.id)}>
                    <span>{item.version.name}</span>
                    <ArrowUpRight className="size-3" aria-hidden="true" />
                  </button>
                ) : null}
              </div>
              <h2 className={styles.stageTitle}>{item.title}</h2>
            </div>
          </div>

          {showStateSwitcher && linkedReq ? (
            <div className={styles.stateSwitcher} role="group" aria-label={t('状态')}>
              {stateOptions.map(opt => (
                <button
                  key={opt.id}
                  type="button"
                  disabled={busy}
                  aria-pressed={linkedReq.state === opt.id}
                  className={styles.stateSegBtn}
                  onClick={() => void handleStateChange(linkedReq, opt.id)}
                >
                  {opt.label()}
                </button>
              ))}
            </div>
          ) : null}
        </header>

        {actionError ? <div role="alert" className={styles.errorBanner}>{actionError}</div> : null}

        <ScrollArea className="min-h-0 flex-1" scrollbarSize="thin" viewportProps={{ className: styles.bodyScroll }}>
          <MyWorkStageBody
            item={item}
            data={data}
            actors={actors}
            linkedSession={linkedSession}
            onOpenProject={onOpenProject}
            onGit={onGit}
          />
        </ScrollArea>

        <footer className={styles.actionBar}>
          <div>
            {linkedReq ? (
              <Button type="button" size="xs" variant="ghost" className="h-7 rounded-full px-2.5 text-xs text-muted"
                onClick={() => onOpenRequirement(linkedReq)}>
                <span>{t('打开需求详情')}</span>
                <ArrowUpRight className="size-3" aria-hidden="true" />
              </Button>
            ) : null}
          </div>
          <div className={styles.actionRight}>
            {item.kind === 'collab_gate' ? (
              <Button type="button" size="xs" className="h-7 rounded-full px-3 text-xs"
                onClick={() => openSession(item.session.id, undefined, item.session.gate?.id)}>
                <span>{t('前往协作处理')}</span>
              </Button>
            ) : item.kind === 'handoff' ? (
              item.task.state === 'confirmed' && data.planning ? (
                <>
                  <Button type="button" size="xs" variant="secondary" className="h-7 rounded-full px-3 text-xs"
                    onClick={() => onOpenRequirement(item.requirement)}>
                    <span>{t('查看交接详情')}</span>
                  </Button>
                  <Button type="button" size="xs" disabled={busy} isPending={busy} className="h-7 rounded-full px-3 text-xs"
                    onClick={() => void handleAcceptHandoff(item.requirement, item.task.round.revision)}>
                    <span>{t('确认接手并继续')}</span>
                  </Button>
                </>
              ) : (
                <Button type="button" size="xs" className="h-7 rounded-full px-3 text-xs"
                  onClick={() => onOpenRequirement(item.requirement)}>
                  <span>{t('前往处理交接')}</span>
                </Button>
              )
            ) : advanceAction ? (
              <Button type="button" size="xs" disabled={busy} isPending={busy} className="h-7 rounded-full px-3 text-xs"
                onClick={() => void handleStateChange(item.requirement, advanceAction.nextState)}>
                <GitBranch className="size-3" aria-hidden="true" />
                <span>{advanceAction.label}</span>
              </Button>
            ) : null}
          </div>
        </footer>

        {toast ? (
          <div role="status" aria-live="polite" className={styles.floatingToast}>
            <CheckCircle2 className="size-3.5 shrink-0 text-[var(--success)]" aria-hidden="true" />
            <span>{toast}</span>
          </div>
        ) : null}
      </div>
    </div>
  )
}
