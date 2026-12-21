'use client'

import { t } from '@/lib/i18n'
import { CircleCheck, History, MessagesSquare } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTeamStore } from '@/lib/cloud/team-store'
import type { Requirement } from '@/lib/mygo'
import { goToSource, useInbox } from '@/lib/discussion/inbox'
import { activeRound, handoffSnapshot, latestHandoff } from '@/lib/planning/handoff'
import { handoffTask } from '@/lib/planning/handoff-tasks'
import { displayDate } from '@/lib/workspace-data'
import { useWorkspace } from '@/lib/workspace-store'
import { Button } from '@/components/ui/button'
import { SectionHeader } from '../shared/section-header'
import { HandoffDiff } from './handoff-diff'
import { HandoffSnapshot, HandoffTimeline, handoffRounds } from './handoff-timeline'
import { HandoffReview } from './handoff-review'
import { HandoffEditor } from './handoff-editor'

const labels = {
  get product() { return t('待产品确认') }, get returned() { return t('待研发补充') }, get confirmed() { return t('已确认，待研发继续') },
  get continued() { return t('研发已继续') }, get canceled() { return t('已取消') }, get transfer() { return t('待转交') },
}

export function HandoffPanel({ requirement, readOnly, onDirty }: {
  requirement: Requirement
  readOnly?: boolean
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
  const target=useInbox(s=>s.target)
  useEffect(()=>{
    if (target?.requirementId!==requirement.id || !target.revision || editor) return
    setViewed(target.revision)
    const frame=requestAnimationFrame(()=>{
      const node=section.current
      if(!node || useInbox.getState().target!==target) return
      const question=Array.from(node.querySelectorAll<HTMLElement>('[data-question]'))
        .find(el=>el.dataset.question===target.questionId && el.getClientRects().length)
      const dest=question??node
      dest.focus({preventScroll:true})
      dest.scrollIntoView({block:'center'})
      goToSource(undefined)
    })
    return ()=>cancelAnimationFrame(frame)
  },[target,requirement.id,editor,viewed])
  const [dirtyRound, setDirtyRound] = useState(false)
  useEffect(() => { onDirty(!!editor || dirtyRound) }, [editor, dirtyRound, onDirty])
  if (!planning || requirement.parentId) return null
  const round = activeRound(planning, requirement.id)
  const snapshot = handoffSnapshot(requirement, data.requirements)
  const history = planning.handoffs.filter(h => h.requirementId === requirement.id)
  const rounds = handoffRounds(history)
  const previous = rounds.at(-2)
  const past = rounds.find(h => h.revision === viewed && h !== latest)
  const signature = history.findLast(h => h.revision === latest?.revision && h.action === 'confirm')
  const released = data.versions.some(v => v.id === requirement.versionId && v.state === 'released')
  const task = handoffTask(requirement, round, snapshot, released)
  // Completed decisions are never active tasks. Their signed source still has to match.
  const historical = latest?.status === 'continued' && (signature ?? latest).snapshot !== snapshot
  const stale = !!task?.stale || historical
  const canEdit = !released && !readOnly && requirement.state !== 'canceled'
  const canSubmit = canEdit && (!round || ((!cloud || me === round.engineerId) && task?.state !== 'transfer' && (stale || round.status === 'returned')))
  const canTransfer = canEdit && round && (!cloud || (!!me && (team?.role !== 'member' || me === round.engineerId || me === round.productActorId)))
  const canAnswer = canEdit && task?.state === 'product' && (!cloud || task.ownerId === me)
  const canContinue = canEdit && task?.state === 'confirmed' && (!cloud || task.ownerId === me)
  const signed = latest?.status === 'confirmed' || latest?.status === 'continued' || latest?.resumeStatus === 'confirmed'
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

  const actions = <>
    {canTransfer && <Button type="button" size="sm" variant="outline" onClick={() => setEditor('transfer')}>{t('转交')}</Button>}
    {canSubmit && <Button type="button" size="sm" variant="outline" onClick={() => setEditor('submit')}>
      {round ? t('补充并重新提交') : t('发给产品确认')}
    </Button>}
  </>
  const title = historical && !editor ? t('历史结论') : signed && !stale && !editor ? t('产品结论') : t('待确认事项')
  return (
    <section ref={section} tabIndex={-1} data-workspace-dirty={!!editor || dirtyRound} aria-label={title}
      className="@container min-w-0 scroll-mt-12 wrap-anywhere focus-visible:outline-focus">
      <SectionHeader title={latest && !editor ? t('交接时间线') : title}
        icon={latest ? <History aria-hidden="true" className="size-4 text-muted" /> : <MessagesSquare aria-hidden="true" className="size-4 text-muted" />}
        meta={latest?.local && <span className="ms-1 text-xs font-normal text-muted">{t('本地记录')}</span>}
        actions={!latest && !editor && actions} />
      {task?.frozen && <p role="status" className="my-2 text-sm text-muted">
        {t('版本已发布，交接已冻结。请由版本管理员重新打开版本后继续处理。')}
      </p>}
      {latest && !editor && <HandoffTimeline rounds={rounds} selected={past?.revision ?? latest.revision}
        stale={stale} engineer={person(latest.engineerId)}
        onSelect={r => setViewed(r === latest.revision ? undefined : r)} />}
      {past && latest && !editor && <HandoffSnapshot round={past} latest={latest.revision} onReturn={() => {
        setViewed(undefined)
        section.current?.querySelector<HTMLButtonElement>('[aria-current="step"]')?.focus({ preventScroll: true })
      }} />}
      {latest && (
        <div hidden={!!editor || !!past}>
          <HandoffReview round={latest} previous={previous} signature={signature} revision={planning.revision}
            canAnswer={canAnswer} stale={stale} canContinue={canContinue} onDirty={setDirtyRound} onSaved={revealResult}
            actions={canTransfer || canSubmit ? actions : null}
            heading={<div className="min-w-0 space-y-1">
              <p className="flex items-center gap-2 text-base font-semibold">
                {signed && !stale && task?.state !== 'transfer' && <CircleCheck aria-hidden="true" className="size-4.5 text-success" />}
                {historical ? t('历史结论 · 研发已继续') : task?.label ?? labels[latest.status]}
              </p>
              <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted">
                {signed && signature ? <>
                  <span>{t('产品 ·')} {signature.actorName} #{signature.actorId} {t('于')} {displayDate(signature.createdAt, 'time')} {t('最终确认')}</span>
                  {latest.status === 'continued' && <span>{t('研发 ·')} {latest.actorName} #{latest.actorId} {t('已接收')}</span>}
                </> : <>
                  <span>{t('产品')} {person(latest.productActorId)}</span>
                  <span>{t('研发')} {person(latest.engineerId)}</span>
                </>}
              </div>
            </div>}
            notice={historical
              ? <HandoffDiff round={signature ?? latest} snapshot={snapshot} stale={false} historical />
              : round && stale && <HandoffDiff round={round} snapshot={snapshot} stale />} />
        </div>
      )}
      {editor && (
        <div className="mt-3" hidden={!canEdit}>
          <HandoffEditor requirement={requirement} cloud={cloud} me={me} round={round} priorRevision={latest?.revision ?? 0}
            transfer={editor === 'transfer'} onClose={() => { setEditor(undefined); revealResult() }} />
        </div>
      )}
    </section>
  )
}
