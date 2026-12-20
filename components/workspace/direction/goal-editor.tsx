'use client'

import { t } from '../../../lib/i18n'
import { useState } from 'react'
import { useTeamStore } from '../../../lib/cloud/team-store'
import { plan } from '../../../lib/planning/actions'
import type { Goal } from '../../../lib/planning/types'
import { readableError } from '../../../lib/utils'
import { useWorkspace } from '../../../lib/workspace-store'
import { Button } from '../../ui/button'
import { ErrorLine, Field } from '../../ui/form-parts'
import { Textarea } from '../../ui/textarea'
import { ActorPicker } from '../shared/actor-picker'
import { ReloadPlanning } from './reload-planning'
import { sameGoal, type GoalDraft } from './use-goal-drafts'

export function GoalEditor({ current, empty, draft, onChange }: {
  current?: Goal
  empty: boolean
  draft: GoalDraft
  onChange: (next?: GoalDraft) => void
}) {
  const [removeAt, setRemoveAt] = useState<number>()
  const confirmRemove = removeAt !== undefined
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [feedback, setFeedback] = useState('')
  const latest = useWorkspace(state => state.data?.planning?.revision)
  const actors = useTeamStore(state => state.actors)
  const ownerName = (id: number) => actors.find(actor => actor.id === id)?.displayName ?? (id ? t('待核对') : '')
  const conflict = latest !== undefined && (confirmRemove ? latest !== removeAt
    : latest !== draft.revision && !sameGoal(current, draft.original))
  const dirty = draft.goal !== (current?.goal ?? '') || draft.ownerId !== (current?.ownerId ?? 0)

  function update(next?: GoalDraft) {
    setRemoveAt(undefined)
    setFeedback('')
    setError('')
    const unchanged = next && (current ? sameGoal(next, current) : !next.ownerId && !next.goal)
    onChange(unchanged ? undefined : next)
  }

  async function save(remove = false) {
    if (busy || conflict) return
    if (remove && !confirmRemove) {
      setRemoveAt(latest)
      return
    }
    setBusy(true)
    setError('')
    setFeedback('')
    try {
      const { revision, original: _, ...goal } = draft
      await plan({ kind: 'goal', goal: { ...goal, goal: goal.goal.trim() }, ...(remove ? { remove } : {}) }, latest ?? revision)
      update()
      setFeedback(remove ? t('已移除空计划') : t('目标已保存'))
    } catch (problem) {
      setError(readableError(problem))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="min-w-0 space-y-2">
      <Field id="goal-text" label={t('本期目标')}>
        <Textarea id="goal-text" rows={2} disabled={busy} className="w-full resize-y"
          placeholder={t('例如 支持退款重试')} value={draft.goal} onChange={event => update({ ...draft, goal: event.target.value })} />
      </Field>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-xs text-muted">{t('计划负责人')}</span>
        <ActorPicker humansOnly actorId={draft.ownerId} value={ownerName(draft.ownerId)}
          disabled={busy} onChange={(_, ownerId) => update({ ...draft, ownerId })} />
        {dirty && <span className="text-xs text-muted">{t('草稿仅在本标签页保留')}</span>}
        <div className="ms-auto flex flex-wrap gap-1">
          {current && empty && (
            <Button type="button" size="xs" variant={confirmRemove ? 'destructive' : 'ghost'}
              disabled={busy || conflict} onClick={() => void save(true)}>
              {confirmRemove ? t('确认移除') : t('移除空计划')}
            </Button>
          )}
          {(dirty || confirmRemove || conflict) && (
            <Button type="button" size="xs" variant="outline" disabled={busy} onClick={() => update()}>
              {conflict ? t('采用最新值') : t('取消')}
            </Button>
          )}
          {!confirmRemove && <Button type="button" size="xs" disabled={busy || conflict || (!!current && !dirty)}
            isPending={busy} onClick={() => void save()}>{t('保存目标')}</Button>}
        </div>
      </div>
      {conflict && (
        <div role="alert" className="space-y-1 text-xs wrap-anywhere">
          <p>{t('规划已更新。当前目标为「')}{current?.goal || t('未填写')}{t('」，负责人为')} {current?.ownerId ? `${ownerName(current.ownerId)} #${current.ownerId}` : t('未指定')}。</p>
          <Button type="button" size="xs" variant="outline" onClick={() => update({ ...draft, original: current, revision: latest })}>
            {t('保留草稿，重新核对')}
          </Button>
        </div>
      )}
      <ErrorLine message={error} />
      {error && !conflict && <ReloadPlanning />}
      {feedback && <p role="status" className="text-xs text-muted">{feedback}</p>}
    </div>
  )
}
