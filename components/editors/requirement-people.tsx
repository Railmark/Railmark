'use client'

import { t } from '../../lib/i18n'
import { useTeamStore } from '../../lib/cloud/team-store'
import { activeRound } from '../../lib/planning/handoff'
import { useWorkspace } from '../../lib/workspace-store'
import { Field } from '../ui/form-parts'
import { Input } from '../ui/input'
import { OptionSelect } from '../ui/option-select'
import { ActorPicker } from '../workspace/shared/actor-picker'
import { SquadPicker } from '../workspace/shared/squad-picker'
import type { RequirementFieldsDraft } from './use-requirement-draft'

export function HumanField({ id, label, value = 0, fallback = t('未指定'), preferred, versionId, onChange, disabled, claimed }: {
  id: string
  label: string
  value?: number
  fallback?: string
  preferred?: number
  versionId: number
  onChange: (actorId: number) => void
  disabled?: boolean
  claimed?: boolean
}) {
  const actors = useTeamStore(s => s.actors)
  const teamId = useTeamStore(s => s.activeTeamId)
  const assignments = useWorkspace(s => s.data?.planning?.assignments)
  const keyword = label === t('产品确认人') ? ['产品', 'Product'] : ['研发', 'Engineering']
  const roles = new Map(assignments?.filter(a => a.versionId === versionId).map(a => [a.actorId, a.role]))
  const people = actors.filter(a => a.teamId === teamId && a.kind === 'human' && a.enabled && (!claimed || a.userId))
    .map(a => {
      const jobs = [...new Set([roles.get(a.id), ...(a.jobs ?? [])].filter(Boolean))]
      const score = a.id === preferred ? 3 : keyword.some(job => jobs.includes(job)) ? 2 : roles.has(a.id) ? 1 : 0
      const suffix = [...jobs, !a.userId && t('占位')].filter(Boolean).join(' · ')
      return { value: String(a.id), label: a.displayName + ' #' + a.id + (suffix ? ' · ' + suffix : ''), score }
    }).sort((a, b) => b.score - a.score)
  const missing = value && !people.some(person => person.value === String(value))
  return (
    <Field id={id} label={label}>
      <OptionSelect id={id} value={missing ? '0' : String(value)} disabled={disabled} className="w-full" aria-label={label}
        options={[{ value: '0', label: missing ? t('待核对 #') + value : fallback }, ...people]}
        onChange={id => onChange(Number(id))} />
    </Field>
  )
}

export function RequirementPeople({ draft, onChange }: {
  draft: RequirementFieldsDraft
  onChange: (changes: Partial<RequirementFieldsDraft>) => void
}) {
  const hasSquads = useTeamStore(s => s.squads.length > 0)
  const awaiting = useWorkspace(s => !!(draft.id && s.data?.planning && activeRound(s.data.planning, draft.id)))
  const owner = useWorkspace(s => s.data?.planning?.lines.find(l => l.id === draft.businessLineId)?.ownerId)
  const assigned = useTeamStore(s => s.actors.find(a => a.id === draft.assigneeActorId && a.kind === 'human' && a.enabled))
  return (
    <div className="grid min-w-0 grid-cols-1 gap-3 @min-[18rem]:grid-cols-2 @min-[29rem]:grid-cols-3">
      {hasSquads && (
        <div role="group" aria-label={t('归属小队')} className="min-w-0 space-y-1.5">
          <span className="block text-xs font-medium">{t('归属小队')}</span>
          <SquadPicker value={draft.squadId} onChange={squadId => onChange({ squadId })} />
        </div>
      )}
      <div role="group" aria-label={t('负责人')} className="min-w-0 space-y-1.5">
        <span className="block text-xs font-medium">{t('负责人')}</span>
        <ActorPicker value={draft.assignee} actorId={draft.assigneeActorId} squadId={draft.squadId}
          onChange={(assignee, assigneeActorId) => onChange({ assignee, assigneeActorId })} />
      </div>
      <Field id="request-date" label={t('计划日')}>
        <Input id="request-date" type="date" value={draft.plannedDate ?? ''} className="w-full min-w-0"
          onChange={event => onChange({ plannedDate: event.target.value })} />
      </Field>
      {!draft.parentId && <>
        <HumanField id="request-product" disabled={awaiting} label={t('产品确认人')} value={draft.productActorId} preferred={owner}
          versionId={draft.versionId} onChange={productActorId => onChange({ productActorId })} />
        <HumanField id="request-engineer" disabled={awaiting} label={t('研发接收人')} value={draft.engineerId} preferred={assigned?.id}
          versionId={draft.versionId} fallback={assigned ? t('沿用负责人') : t('未指定')} onChange={engineerId => onChange({ engineerId })} />
        {awaiting && <p className="col-span-full text-xs text-muted">{t('本轮已发出，如需更换接收人，请在“待确认事项”中转交。')}</p>}
      </>}
    </div>
  )
}
