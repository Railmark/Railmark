'use client'

import { t } from '@/lib/i18n'
import { ChevronDown, CircleCheck, Clock3 } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { useTeamStore } from '@/lib/cloud/team-store'
import type { Requirement } from '@/lib/mygo'
import { goToSource, useInbox } from '@/lib/discussion/inbox'
import { acknowledgeInboxSource } from '@/lib/inbox/navigation'
import { handoffOrigin } from '@/lib/inbox/model-review'
import { activeRound, handoffSnapshot, latestHandoff } from '@/lib/planning/handoff'
import { handoffTask } from '@/lib/planning/handoff-tasks'
import { displayDate } from '@/lib/workspace-data'
import { useWorkspace } from '@/lib/workspace-store'
import { Button } from '@/components/ui/button'
import { plan } from '@/lib/planning/actions'
import { RequirementSaveError } from '@/components/editors/requirement-conflict'
import { useAsyncAction } from '../shared/use-async-action'
import { HandoffHistory } from './handoff-history'
import styles from './handoff.module.scss'
import { HandoffDiff } from './handoff-diff'
import { HandoffSnapshot, HandoffTimeline, handoffRounds } from './handoff-timeline'
import { HandoffReview } from './handoff-review'
import { HandoffEditor } from './handoff-editor'

const labels = {
  get product() { return t('待产品确认') }, get returned() { return t('待研发补充') }, get confirmed() { return t('已确认，待研发继续') },
  get continued() { return t('研发已继续') }, get canceled() { return t('已取消') }, get transfer() { return t('待转交') },
}

export function HandoffPanel({ requirement, readOnly, onDirty, island = false, compact }: {
  requirement: Requirement
  compact?: boolean
  readOnly?: boolean
  island?: boolean
  onDirty: (dirty: boolean) => void
}) {
  const data = useWorkspace(s => s.data)
  const teams = useTeamStore(s => s.teams)
  const activeTeamId = useTeamStore(s => s.activeTeamId)
  const user = useTeamStore(s => s.user)
  const actors = useTeamStore(s => s.actors)
  const [editor, setEditor] = useState<'submit' | 'transfer'>()
  const team = teams.find(t => t.id === activeTeamId)
  const cloud = team?.source === 'cloud'
  const me = actors.find(a => user && a.teamId === activeTeamId && a.kind === 'human' && a.enabled && a.userId === user.id)?.id
  const planning = data?.planning
  const latest = planning && latestHandoff(planning.handoffs, requirement.id)
  const section = useRef<HTMLElement>(null)
  const [viewed, setViewed] = useState<number>()
  const [historyTarget, setHistoryTarget] = useState<Parameters<typeof goToSource>[0]>()
  const [expanded, setExpanded] = useState(false)
  const [answering, setAnswering] = useState(false)
  const detailId = useId()
  const { busy, error, run, clearError } = useAsyncAction()
  const target = useInbox(s => s.target)
  useEffect(() => {
    if (target?.requirementId !== requirement.id || !target.revision || editor) return
    const event = handoffOrigin(target, planning?.handoffs ?? [])
    if (!event) return
    // An assignment can be transferred and transferred back within one revision.
    const recent = planning?.handoffs.findLast(h => h.requirementId === requirement.id && h.action !== 'draft')
    const pinned = target.eventOrdinal !== undefined || !!target.eventAt
    const historical = target.revision !== latest?.revision || (pinned && recent !== event)
    const selected = historical ? target.revision : undefined
    const snapshot = historical && pinned ? target : undefined
    setExpanded(true)
    if (!historical && latest?.status === 'product') setAnswering(true)
    setViewed(selected)
    setHistoryTarget(snapshot)
    if (!expanded || viewed !== selected || historyTarget !== snapshot) return
    const frame = requestAnimationFrame(() => {
      const node = section.current
      if (!node?.getClientRects().length || useInbox.getState().target !== target) return
      const question = Array.from(node.querySelectorAll<HTMLElement>('[data-question]'))
        .find(el => el.dataset.question === target.questionId && el.getClientRects().length)
      const dest = question ?? node
      dest.focus({ preventScroll: true })
      dest.scrollIntoView({ block: 'center' })
      if (document.activeElement === dest && !acknowledgeInboxSource(target)) goToSource(undefined)
    })
    return () => cancelAnimationFrame(frame)
  }, [target, requirement.id, editor, expanded, viewed, historyTarget, planning, latest])
  const [dirtyRound, setDirtyRound] = useState(false)
  useEffect(() => { onDirty(!!editor || dirtyRound) }, [editor, dirtyRound, onDirty])
  if (!planning || requirement.parentId || (compact && !latest && !editor)) return null
  const round = activeRound(planning, requirement.id)
  const snapshot = handoffSnapshot(requirement, data.requirements)
  const history = planning.handoffs.filter(h => h.requirementId === requirement.id)
  const rounds = handoffRounds(history)
  const previous = rounds.at(-2)
  const past = historyTarget ? handoffOrigin(historyTarget, history)
    : rounds.find(h => h.revision === viewed && h !== latest)
  const signature = history.findLast(h => h.revision === latest?.revision && h.action === 'confirm')
  const released = data.versions.some(v => v.id === requirement.versionId && v.state === 'released')
  const task = handoffTask(requirement, round, snapshot, released)
  // Completed decisions are never active tasks. Their signed source still has to match.
  const historical = latest?.status === 'continued' && (signature ?? latest).snapshot !== snapshot
  const stale = !!task?.stale || historical
  const canEdit = !released && !readOnly && requirement.state !== 'canceled'
  const canSubmit = canEdit && (!compact || !!round) && (!round || ((!cloud || me === round.engineerId) && task?.state !== 'transfer' && (stale || round.status === 'returned')))
  const canTransfer = canEdit && round && (!cloud || (!!me && (team?.role !== 'member' || me === round.engineerId || me === round.productActorId)))
  const canAnswer = canEdit && task?.state === 'product' && (!cloud || task.ownerId === me)
  const canContinue = canEdit && task?.state === 'confirmed' && (!cloud || task.ownerId === me)
  const signed = latest?.status === 'confirmed' || latest?.status === 'continued' || latest?.resumeStatus === 'confirmed'
  const valid = signed && !stale && task?.state !== 'transfer' && requirement.state !== 'canceled'
  const status = requirement.state === 'canceled' ? labels.canceled
    : historical ? t('历史结论 · 研发已继续')
    : task?.label ?? (latest ? labels[latest.status] : t('尚未发起确认'))
  const visible = island || expanded
  const review = canAnswer && answering
  function revealResult() {
    requestAnimationFrame(() => {
      const node = section.current
      if (!node) return
      node.focus({ preventScroll: true })
      const top = node.getBoundingClientRect().top
      if (top < 60 || top > window.innerHeight - 180) node.scrollIntoView({ block: 'start' })
    })
  }
  const person = (id: number) => id ? (actors.find(a => a.id === id)?.displayName || t('待核对')) + ' #' + id : t('待转交')

  async function continueWork() {
    if (!latest || !canContinue) return
    const saved = await run(() => plan({
      kind: 'handoff', action: 'continue', expectedRound: latest.revision,
      requirementId: latest.requirementId, questions: latest.questions,
    }, planning!.revision))
    setExpanded(true)
    if (saved) revealResult()
  }

  const title = historical && !editor ? t('历史结论') : valid && !editor ? t('产品结论') : t('待确认事项')
  const variant = island ? 'default' : 'ghost'
  const primary = canSubmit ? (
    <Button type="button" size="xs" variant={variant} onClick={() => setEditor('submit')}>
      {round ? t('补充并重新提交') : t('发给产品确认')}
    </Button>
  ) : canAnswer && !review ? (
    <Button type="button" size="xs" variant={variant} onClick={() => {
      setExpanded(true)
      setAnswering(true)
      requestAnimationFrame(() => section.current?.querySelector<HTMLTextAreaElement>('textarea')?.focus())
    }}>{t('产品确认')}</Button>
  ) : canContinue && !dirtyRound ? (
    <Button type="button" size="xs" variant={variant} isPending={busy} onClick={() => void continueWork()}>{t('继续研发')}</Button>
  ) : null
  const transfer = canTransfer && (
    <Button type="button" size="xs" variant="ghost" disabled={busy} onClick={() => setEditor('transfer')}>{t('转交')}</Button>
  )
  const quick = primary || (!visible && transfer)
  const StatusIcon = valid ? CircleCheck : Clock3

  return (
    <section ref={section} tabIndex={-1} data-workspace-dirty={!!editor || dirtyRound} aria-label={title}
      data-handoff-collapsed={!visible && !editor} data-island={island} className={styles.panel}>
      {!editor && !island && <div className={styles.strip}>
        <h2 aria-label={title}>
          <button type="button" aria-expanded={visible} aria-controls={detailId} onClick={() => setExpanded(!visible)}>
            <StatusIcon aria-hidden="true" className={valid ? 'size-4 shrink-0 text-success' : 'size-4 shrink-0 text-warning-soft-foreground'} />
            <span>{status}</span>
            {latest && <span className={styles.version}>{t('第 {0} 版', latest.revision)}
              {valid ? ' · ' + t('产品已确认') : stale ? ' · ' + t('依据已变更') : ''}
            </span>}
            <span className={styles.link}>{visible ? t('收起交接') : t('交接详情')}</span>
            <ChevronDown aria-hidden="true" className="size-3.5 shrink-0" />
          </button>
        </h2>
        {!past && quick && <div className={styles.quick}>{quick}</div>}
      </div>}
      {island && !editor && <div className="mb-2 flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-semibold">{status}</h2>
        {latest?.local && <span className="ms-auto text-xs text-muted">{t('本地记录')}</span>}
      </div>}
      <div id={detailId} hidden={!visible || !!editor} className={styles.details}>
        {released && <p role="status" className="text-xs text-muted">
          {t('版本已发布，交接已冻结。请由版本管理员重新打开版本后继续处理。')}
        </p>}
        {latest && rounds.length > 1 && <HandoffTimeline rounds={rounds} selected={past?.revision ?? latest.revision}
          stale={stale} onSelect={r => { setHistoryTarget(undefined); setViewed(r === latest.revision ? undefined : r) }} />}
        {past && latest && !editor && <HandoffSnapshot round={past} latest={latest.revision} onReturn={() => {
          setHistoryTarget(undefined)
          setViewed(undefined)
          section.current?.querySelector<HTMLButtonElement>('[aria-current="step"]')?.focus({ preventScroll: true })
        }} />}
        {latest && <div hidden={!!past}>
          <div className={styles.people}>
            {valid && <div className={styles.progress}>
              <CircleCheck aria-hidden="true" className="size-3.5 text-success" />
              {t('第 {0} 版已确认', latest.revision)}
              <span />
              {latest.status === 'continued' ? <CircleCheck aria-hidden="true" className="size-3.5 text-success" />
                : <Clock3 aria-hidden="true" className="size-3.5 text-muted" />}
              {latest.status === 'continued' ? t('研发已接收') : t('待研发继续')}
            </div>}
            {signed && signature ? <>
              <span>{t('产品 ·')} {signature.actorName} #{signature.actorId} {displayDate(signature.createdAt, 'time')}</span>
              {latest.status === 'continued' && <span>{t('研发 ·')} {latest.actorName} #{latest.actorId} {displayDate(latest.createdAt, 'time')}</span>}
            </> : <>
              <span>{t('产品')} {person(latest.productActorId)}</span>
              <span>{t('研发')} {person(latest.engineerId)}</span>
            </>}
          </div>
          <HandoffReview round={latest} previous={previous} signature={signature} revision={planning.revision}
            canAnswer={review} stale={stale} onDirty={setDirtyRound} onSaved={() => {
              setAnswering(false)
              revealResult()
            }}
            notice={historical
              ? <HandoffDiff round={signature ?? latest} snapshot={snapshot} stale={false} historical />
              : round && stale && <HandoffDiff round={round} snapshot={snapshot} stale />} />
        </div>}
        {visible && !past && (transfer || (island && primary)) && <div className={styles.actions}>
          {transfer}
          {island && primary}
        </div>}
        <RequirementSaveError message={error} onRefresh={clearError} />
        {island && <HandoffHistory history={history} />}
      </div>
      {editor && <div className="pt-2">
        <HandoffEditor requirement={requirement} cloud={cloud} me={me} round={round} priorRevision={latest?.revision ?? 0} readOnly={!canEdit}
          transfer={editor === 'transfer'} onClose={() => {
            setEditor(undefined)
            setExpanded(true)
            setAnswering(true)
            revealResult()
          }} />
      </div>}
    </section>
  )
}
