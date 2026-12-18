'use client'

import { useState } from 'react'
import type { TeamActor } from '../../../lib/cloud/types'
import { useTeamStore } from '../../../lib/cloud/team-store'
import type { Requirement, Workspace } from '../../../lib/mygo'
import { plan } from '../../../lib/planning/actions'
import { resolveDate, type Batch } from '../pool/planning'
import { outside } from '../../../lib/planning/workspace'
import { useWorkspace } from '../../../lib/workspace-store'
import { Button } from '../../ui/button'
import { ErrorLine } from '../../ui/form-parts'
import { OptionSelect } from '../../ui/option-select'
import { Tabs, TabsList, TabsTrigger } from '../../ui/tabs'
import { Toggle } from '../../ui/toggle'
import { useAsyncAction } from '../shared/use-async-action'
import { memberLabel } from '../team/staffing-data'
import { staffingStatus } from './requirement-filters'

export const fields = { versionId: '版本', assigneeActorId: '负责人', businessLineId: '业务线', squadId: '小队' }
type Field = keyof typeof fields
const choices = { keep: '保留并标记', clear: '清空越界日期', clamp: '移到最近边界' } as const

function preview(data: Workspace, actors: TeamActor[], ids: number[], field: Field, value: number, dates: Batch['dates']) {
  const moving = field === 'versionId' || field === 'businessLineId'
  const selected = new Set(ids)
  const versions = new Map(data.versions.map(v => [v.id, v]))
  const target = field === 'versionId' ? versions.get(value) : undefined
  const items = data.requirements.filter(item => selected.has(item.id))
  const roots = items.filter(r => !r.parentId)
  const rows = moving ? data.requirements.filter(r => selected.has(r.id) || selected.has(r.parentId)) : items
  const staffing = staffingStatus(data, actors)
  const command: Batch = { kind: 'batch', ids: (moving ? roots : items).map(r => r.id), [field]: value }
  const details = rows.map(req => {
    const version = versions.get(req.versionId)
    const invalidDate = !!target && outside(req.plannedDate ?? '', target)
    const prior = req.plannedDate ?? ''
    const plannedDate = resolveDate(prior, target, dates)
    if (invalidDate && dates) command.dates = dates
    const changed = (req[field] ?? 0) !== value || prior !== plannedDate ||
      (field === 'assigneeActorId' && value === 0 && !!req.assignee)
    const block = req.versionId && version?.state !== 'open' ? '版本已发布或不存在'
      : moving && req.parentId && !selected.has(req.parentId) ? '请同时勾选主需求' : ''
    const gap = target ? staffing({ ...req, plannedDate }, target) : ''
    return { req, invalidDate, plannedDate, changed, block, gap }
  })
  return { command, details, roots: roots.length, missing: selected.size !== items.length }
}

interface BatchProps {
  data: Workspace
  ids: number[]
  initialVersionId?: number
  onClose: (gapVersionId: number | undefined, command: Batch) => void
}

export function useBatchPlan({ data, ids, initialVersionId = -1, onClose }: BatchProps) {
  const [base, setBase] = useState(data)
  const [field, setField] = useState<Field>('versionId')
  const [value, setValue] = useState(initialVersionId)
  const [dateChoice, setDateChoice] = useState<{ ids: string, method: Batch['dates'] }>()
  const scope = ids.join(',')
  const dates = dateChoice?.ids === scope ? dateChoice.method : undefined
  const setDates = (method: Batch['dates']) => setDateChoice({ ids: scope, method })
  const { busy, error, run } = useAsyncAction()
  const actors = useTeamStore(state => state.actors)
  const squads = useTeamStore(state => state.squads)
  const options = {
    versionId: [ { value: '0', label: '退回待排期' },
      ...data.versions.filter(v => v.state === 'open').map(v => ({ value: String(v.id), label: v.name })) ],
    assigneeActorId: [ { value: '0', label: '清空负责人' }, ...actors.filter(a => a.kind === 'human' && a.enabled)
      .map(a => ({ value: String(a.id), label: memberLabel(a) })) ],
    businessLineId: [ { value: '0', label: '未归属' }, ...(data.planning?.lines ?? []).filter(l => !l.archivedAt)
      .map(l => ({ value: String(l.id), label: l.name })) ],
    squadId: [ { value: '0', label: '未归属小队' }, ...squads.map(s => ({ value: String(s.id), label: s.name })) ],
  }[field]
  const target = options.find(o => o.value === String(value))
  const { command, details, roots, missing } = preview(data, actors, ids, field, value, dates)
  const changed = details.filter(d => d.changed).length
  const outsideCount = details.filter(d => d.invalidDate).length
  const stale = base.planning?.revision !== data.planning?.revision
  const original = new Map(base.requirements.map(r => [r.id, r]))
  const blocked = !target || !changed || !!(outsideCount && !dates) || stale || missing || details.some(d => d.block)

  function source(req: Requirement) {
    if (field === 'versionId') return data.versions.find(v => v.id === req.versionId)?.name ?? '待排期'
    if (field === 'businessLineId') return req.direction || '未归属'
    if (field === 'assigneeActorId') return req.assignee ? `${req.assignee} ${req.assigneeActorId ? '#' + req.assigneeActorId : ''}` : '未指派'
    return squads.find(s => s.id === req.squadId)?.name ?? (req.squadId ? '待核对' : '未归属')
  }

  function changeValue(id: number) {
    setValue(id)
    setDates(undefined)
  }
  function changeField(next: string) {
    setField(next as Field)
    changeValue(-1)
  }
  function refresh() {
    void run(async () => {
      if (!stale) await useWorkspace.getState().reload()
      setBase(useWorkspace.getState().data ?? data)
      setDates(undefined)
    })
  }
  function submit() {
    if (blocked || busy) return
    void run(() => plan(command, base.planning?.revision)).then(saved => {
      if (saved) onClose(details.some(row => row.gap) ? command.versionId : undefined, command)
    })
  }
  return { field, value, dates, setDates, busy, error, options, target, details, roots, missing, changed,
    outsideCount, stale, original, blocked, source, changeValue, changeField, refresh, submit, command }
}

export function BatchPlanning(props: Omit<BatchProps, 'onClose'> & { onClose: (gapVersionId?: number) => void }) {
  const { field, value, dates, setDates, busy, error, options, target, details, roots, missing, changed,
    outsideCount, stale, original, blocked, source, changeValue, changeField, refresh, submit } = useBatchPlan(props)
  return (
    <section aria-label="批量调整预览" className="mb-3 min-w-0 space-y-2 rounded-xl border border-border bg-surface p-3 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <Tabs value={field} onValueChange={changeField}>
          <TabsList aria-label="调整字段" className="[&_.tabs__tab]:h-8 [&_.tabs__tab]:text-xs">
            {Object.entries(fields).map(([key, text]) => <TabsTrigger key={key} value={key}>{text}</TabsTrigger>)}
          </TabsList>
        </Tabs>
        <OptionSelect label={`目标${fields[field]}`} value={String(value)}
          className="w-auto max-w-full [&_.select__trigger]:h-9 [&_.select__trigger]:text-xs"
          onChange={id => changeValue(Number(id))} disabled={busy}
          options={[{ value: '-1', label: `选择目标${fields[field]}` }, ...options]} />
        <span className="text-muted">{roots} 条主需求 · {details.length - roots} 条子任务</span>
      </div>
      {outsideCount > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-warning">{outsideCount} 条计划日超出版本窗口</span>
          {Object.entries(choices).map(([key, label]) => (
            <Toggle key={key} pressed={dates === key} size="sm" disabled={busy}
              onPressedChange={() => setDates(key as Batch['dates'])}>{label}</Toggle>
          ))}
        </div>
      )}
      <ul className="max-h-44 divide-y divide-separator overflow-y-auto" aria-label="调整明细">
        {details.map(({ req, block, gap, changed, invalidDate, plannedDate }) => {
          const old = original.get(req.id)
          return (
            <li key={req.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 py-1.5 wrap-anywhere">
              <span className="font-mono text-muted">{req.key}</span>
              <span className="min-w-0">{req.parentId ? '子任务 · ' : ''}{req.title}</span>
              {stale && old && <span className="text-muted">原值 {source(old)} · {old.plannedDate || '未定日期'}</span>}
              <span>{source(req)}{target && (changed ? ` → ${target.label}` : ' · 不变')}</span>
              {req.plannedDate && <span className={invalidDate ? 'text-warning' : 'text-muted'}>{req.plannedDate}
                {plannedDate !== req.plannedDate && ` → ${plannedDate || '未定日期'}`}</span>}
              {gap && <span className="text-warning">{req.assignee} · {gap}</span>}
              {block && <span className="text-danger">{block}</span>}
            </li>
          )
        })}
      </ul>
      {missing && <p role="alert" className="text-danger">选中项已被移除，请取消并重新选择。</p>}
      {stale && <p role="alert" className="text-danger">规划已更新，请核对当前值并重新预览。</p>}
      <ErrorLine message={error} />
      <div className="flex flex-wrap items-center justify-end gap-2">
        {target && <span className="me-auto text-muted">变更 {changed} 条 · 不变 {details.length - changed} 条</span>}
        <Button size="xs" type="button" variant="ghost" onClick={() => props.onClose()} disabled={busy}>取消</Button>
        {stale || error ? <Button size="xs" type="button" variant="outline" disabled={busy} onClick={refresh}>重新预览</Button> : null}
        <Button size="xs" type="button" isPending={busy} disabled={blocked || busy} onClick={submit}>确认调整</Button>
      </div>
    </section>
  )
}
