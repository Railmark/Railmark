'use client'

import { t } from '../../../lib/i18n'
import { Checkbox } from '@heroui/react/checkbox'
import { useState } from 'react'
import { useTeamStore } from '../../../lib/cloud/team-store'
import type { Version, Workspace } from '../../../lib/mygo'
import { overloads } from '../../../lib/planning/capacity'
import { ReloadPlanning } from '../direction/reload-planning'
import { Button } from '../../ui/button'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../ui/dialog'
import { ErrorLine } from '../../ui/form-parts'
import { Input } from '../../ui/input'
import { describeAssignment, isOpenTask, memberLabel, pendingAssignment } from './staffing-data'
import { useStaffingWrite } from './use-staffing-write'

function toggle(ids: number[], id: number) {
  return ids.includes(id) ? ids.filter(x => x !== id) : [...ids, id]
}

export function StaffingImport({ version, data, onClose }: {
  version: Version, data: Workspace, onClose: () => void
}) {
  const { actors, squads } = useTeamStore()
  const [selected, setSelected] = useState<number[]>([])
  const [overrides, setOverrides] = useState<Record<number, boolean>>({})
  const [remove, setRemove] = useState<number[]>([])
  const [query, setQuery] = useState('')
  const people = actors.filter(a => a.kind === 'human' && a.enabled)
  const snapshot = JSON.stringify([squads.map(s => [s.id, s.actorIds]), people.map(a => [a.id, a.displayName])])
  const [roster, setRoster] = useState(snapshot)
  const { busy, save, changed, error, review } = useStaffingWrite(data.planning?.revision ?? 0, onClose)
  const schedules = data.planning?.assignments ?? []
  const existing = schedules.filter(a => a.versionId === version.id)
  const selectedSquads = squads.filter(s => selected.includes(s.id))
  const known = new Set(existing.map(a => a.actorId))
  const conflicts = overloads(schedules, data.versions)
  const candidates = people.map(person => {
    const sources = selectedSquads.filter(s => s.actorIds.includes(person.id))
    const included = overrides[person.id] ?? !!sources.length
    return { person, included, sources }
  })
  const additions = candidates
    .filter(({ person, included }) => included && !known.has(person.id))
    .map(({ person, sources }) => pendingAssignment(version.id, person.id, sources[0]?.id))
  const left = existing.filter(a => selected.includes(a.squadId) && !selectedSquads.some(s => s.actorIds.includes(a.actorId)))
  const removals = left.filter(a => remove.includes(a.id)).map(a => a.id)
  const stale = changed || roster !== snapshot
  const disabled = busy || stale || (!additions.length && !removals.length)
  const shown = candidates.filter(({ person }) => memberLabel(person).toLowerCase().includes(query.trim().toLowerCase()))

  return (
    <Dialog open onOpenChange={open => { if (!open && !busy) onClose() }}>
      <DialogContent scroll="inside" className="sm:max-w-xl" showCloseButton={false}>
        <DialogHeader>
          <DialogTitle className="wrap-anywhere">{t('带入成员 ·')} {version.name}</DialogTitle>
          <DialogDescription>{t('选择小队或单独勾选。新成员加入待排名单，原有安排不变。')}</DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {squads.map(s => (
              <Checkbox key={s.id} isSelected={selected.includes(s.id)} isDisabled={busy} onChange={() => {
                setSelected(ids => toggle(ids, s.id))
                setRemove([])
              }}>
                <Checkbox.Content className="gap-1.5">
                  <Checkbox.Control><Checkbox.Indicator /></Checkbox.Control><span className="text-xs">{s.name}</span>
                </Checkbox.Content>
              </Checkbox>
            ))}
          </div>
          <Input className="w-full" aria-label={t('筛选带入成员')} type="search" placeholder={t('按姓名或编号筛选')} value={query} onChange={e => setQuery(e.target.value)} />
          {left.length > 0 && (
            <section className="grid gap-2 text-xs">
              <h3 className="font-medium">{t('已离开所选小队 · 按段勾选移除，待办保留')}</h3>
              {left.map(a => {
                const person = actors.find(m => m.id === a.actorId)
                const tasks = data.requirements.filter(r => r.assigneeActorId === a.actorId && r.versionId === version.id && isOpenTask(r))
                return (
                  <Checkbox key={a.id} isSelected={remove.includes(a.id)} isDisabled={busy} onChange={() => setRemove(ids => toggle(ids, a.id))}>
                    <Checkbox.Content className="gap-2">
                      <Checkbox.Control><Checkbox.Indicator /></Checkbox.Control>
                      <span className="wrap-anywhere">
                        {person ? memberLabel(person) : t('待核对')} · {describeAssignment(a)} · {tasks.length} {t('待办')} {tasks.map(t => t.title).join('、')}
                      </span>
                    </Checkbox.Content>
                  </Checkbox>
                )
              })}
            </section>
          )}
          <div className="divide-y divide-border">
            {shown.map(({ person, included, sources }) => {
              const current = existing.filter(a => a.actorId === person.id)
              const issues = conflicts.filter(c => c.actorId === person.id)
              return (
                <div key={person.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs">
                  <Checkbox isSelected={current.length ? current.some(a => !removals.includes(a.id)) : included}
                    isDisabled={busy || !!current.length} onChange={value => setOverrides(prev => ({ ...prev, [person.id]: value }))}>
                    <Checkbox.Content className="gap-2">
                      <Checkbox.Control><Checkbox.Indicator /></Checkbox.Control>
                      <span className="text-xs wrap-anywhere">{memberLabel(person)}</span>
                    </Checkbox.Content>
                  </Checkbox>
                  <div className="text-muted">
                    {current.length ? current.map(a => (
                      <p key={a.id}>{removals.includes(a.id) ? t('移除') : t('保留')} · {describeAssignment(a)}</p>
                    )) : included ? <p>{t('新增 ·')} {sources.map(s => s.name).join('、') || t('单独选择')}</p> : null}
                    {issues.map(c => <p className="text-danger" key={c.startDate}>{t('超配 ·')} {c.startDate} {t('至')} {c.endDate} · {c.percent}%</p>)}
                  </div>
                </div>
              )
            })}
            {!shown.length && <p className="text-xs text-muted">{t('没有匹配的成员')}</p>}
          </div>
          {stale && <div className="text-xs" role="alert">
            {t('名单或安排已变更，请重新核对。')}
            <Button type="button" variant="outline" size="xs" onClick={() => { review(); setRoster(snapshot); setRemove([]) }}>
              {t('更新预览')}
            </Button>
          </div>}
          <ErrorLine message={error} />
          {error && !changed && <ReloadPlanning />}
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="outline" disabled={busy} onClick={onClose}>{t('取消')}</Button>
          <Button type="button" isPending={busy} disabled={disabled} onClick={() => {
            void save({ kind: 'assign', save: additions, remove: removals })
          }}>{t('确认新增')} {additions.length} {t('人')}{removals.length > 0 && t('，移除 {0} 段', removals.length)}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
