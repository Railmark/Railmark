'use client'

import { t } from '@/lib/i18n'
import { Checkbox } from '@heroui/react/checkbox'
import { overloads } from '@/lib/planning/capacity'
import { useState } from 'react'
import { useTeamStore } from '@/lib/cloud/team-store'
import type { Workspace } from '@/lib/mygo'
import type { Assignment } from '@/lib/planning/types'
import { ReloadPlanning } from '../direction/reload-planning'
import { Button } from '@/components/ui/button'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { ErrorLine, Field } from '@/components/ui/form-parts'
import { Input } from '@/components/ui/input'
import { OptionSelect } from '@/components/ui/option-select'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { describeAssignment, memberLabel, scheduledDates } from './staffing-data'
import { useStaffingWrite } from './use-staffing-write'

export function AssignmentEditor({ initial, data, onClose }: {
  initial: Assignment, data: Workspace, onClose: () => void
}) {
  const actors = useTeamStore(state => state.actors)
  const members = actors.filter(a => a.kind === 'human' && a.enabled)
  const [draft, setDraft] = useState(initial)
  const [scheduled, setScheduled] = useState(initial.percent > 0)
  const [confirmed, setConfirmed] = useState(false)
  const [removing, setRemoving] = useState(false)
  const { busy, save, error, changed, review } = useStaffingWrite(data.planning?.revision ?? 0, onClose)
  const entries = data.planning?.assignments ?? []
  const version = data.versions.find(v => v.id === draft.versionId)
  const actor = members.find(a => a.id === draft.actorId)
  const original = entries.find(a => a.id === draft.id)
  const options = members.map(a => ({ value: String(a.id), label: memberLabel(a) }))
  const item = {
    ...draft, role: draft.role.trim(),
    ...(!scheduled && { startDate: '', endDate: '', percent: 0 }),
  }
  const sameMember = entries.filter(a => a.id !== draft.id && a.actorId === draft.actorId && a.versionId === draft.versionId)
  const conflict = sameMember.find(a => scheduled
    ? a.percent && a.startDate <= draft.endDate && a.endDate >= draft.startDate
    : !a.percent)
  const excess = scheduled && !conflict && item.startDate && item.endDate && item.startDate <= item.endDate
    ? overloads([...entries.filter(a => a.actorId === draft.actorId && a.id !== draft.id), item], data.versions)
      .filter(c => c.ids.includes(item.id)) : []
  const confirm = !!excess.length && !changed
  const related = data.requirements.filter(r => r.assigneeActorId === draft.actorId && r.versionId === draft.versionId &&
    r.state !== 'done' && r.state !== 'canceled')
  const blocked = !version || version.state !== 'open' || !actor || (!!draft.id && !original)

  function edit(patch: Partial<Assignment>) {
    setDraft(old => ({ ...old, ...patch }))
    setRemoving(false)
    setConfirmed(false)
  }

  return (
    <Dialog open onOpenChange={open => { if (!open && !busy) onClose() }}>
      <DialogContent scroll="inside" className="sm:max-w-xl" showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>{draft.id ? t('编辑安排') : t('添加安排')}</DialogTitle>
          <DialogDescription>{t('参与版本不影响成员的小队归属和需求分工。')}</DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-3">
          <form data-workspace-dirty={draft !== initial || scheduled !== (initial.percent > 0)} id="staffing-editor" onSubmit={event => {
            event.preventDefault()
            if (blocked || changed || removing || conflict || (confirm && !confirmed)) return
            void save({ kind: 'assign', save: [item], remove: [], ...(confirm && { confirmOverload: true }) })
          }}>
            <fieldset disabled={busy || removing} className="min-w-0 space-y-3">
              <div className="grid min-w-0 gap-3 sm:grid-cols-2">
                <Field id="staffing-member" label={t('成员')}>
                  <OptionSelect id="staffing-member" aria-label={t('选择成员')} value={String(draft.actorId)}
                    disabled={!!initial.actorId} options={[{ value: '0', label: t('选择成员') }, ...options]}
                    onChange={id => edit({ actorId: Number(id) })} />
                </Field>
                <Field id="staffing-version" label={t('版本')}>
                  <OptionSelect id="staffing-version" value={String(draft.versionId)} disabled={!!initial.versionId}
                    options={[{ value: '0', label: t('选择版本') },
                      ...data.versions.filter(v => v.state === 'open').map(v => ({ value: String(v.id), label: v.name }))]}
                    onChange={id => edit({ versionId: Number(id), ...scheduledDates(data.versions.find(v => v.id === Number(id))) })} />
                </Field>
              </div>
              <Field id="staffing-role" label={t('版本职责')}>
                <Input id="staffing-role" placeholder={t('填写本期负责的工作')} value={draft.role}
                  onChange={e => edit({ role: e.target.value })} list="staffing-roles" />
                <datalist id="staffing-roles">{actor?.jobs?.map(job => <option key={job} value={job} />)}</datalist>
              </Field>
              <Tabs value={scheduled ? 'planned' : 'pending'} onValueChange={value => {
                setConfirmed(false)
                setScheduled(value === 'planned')
                if (value === 'planned' && !draft.percent) edit(scheduledDates(version))
              }}>
                <TabsList aria-label={t('安排方式')}>
                  <TabsTrigger value="planned">{t('排定投入')}</TabsTrigger>
                  <TabsTrigger value="pending">{t('待排时间')}</TabsTrigger>
                </TabsList>
              </Tabs>
              {scheduled ? (
                <div className="grid min-w-0 gap-3 sm:grid-cols-[1fr_1fr_7rem]">
                  <Field id="staffing-start" label={t('开始日')}>
                    <Input id="staffing-start" type="date" required value={draft.startDate}
                      min={version?.startDate || undefined} max={version?.releaseDate || undefined}
                      onChange={e => edit({ startDate: e.target.value })} />
                  </Field>
                  <Field id="staffing-end" label={t('结束日')}>
                    <Input id="staffing-end" type="date" required value={draft.endDate}
                      min={draft.startDate || version?.startDate || undefined} max={version?.releaseDate || undefined}
                      onChange={e => edit({ endDate: e.target.value })} />
                  </Field>
                  <Field id="staffing-percent" label={t('投入 (%)')}>
                    <Input id="staffing-percent" type="number" required min="1" max="100" step="1" value={draft.percent || ''}
                      onChange={e => edit({ percent: Number(e.target.value) })} />
                  </Field>
                </div>
              ) : <p className="text-xs text-muted">{t('只加入名单，暂不计入容量。')}</p>}
            </fieldset>
          </form>
          {conflict && !removing && <ErrorLine message={scheduled
            ? t('与本版已有安排重叠，请调整日期或编辑原安排（{0}）。', describeAssignment(conflict))
            : t('已有待排记录，请编辑原安排。')} />}
          {!removing && confirm && <div className="grid gap-2 text-xs">
            {excess.map(c => (
              <p key={c.startDate} className="text-danger">
                {c.startDate} {t('至')} {c.endDate} {t('共投入')} {c.percent}% · {c.ids.map(id => {
                  const a = id === item.id ? item : entries.find(e => e.id === id)
                  return a ? `${data.versions.find(v => v.id === a.versionId)?.name} ${a.percent}%` : ''
                }).join('、')}
              </p>
            ))}
            <Checkbox isSelected={confirmed} onChange={setConfirmed} isDisabled={busy}>
              <Checkbox.Content className="gap-2">
                <Checkbox.Control><Checkbox.Indicator /></Checkbox.Control>
                <span>{t('确认超配，保留本次安排')}</span>
              </Checkbox.Content>
            </Checkbox>
          </div>}
          {changed && <div role="status" className="space-y-2 text-xs">
            <p>{t('规划已更新。')}{draft.id && (original ? t('最新安排为 {0} · {1}', original.role, describeAssignment(original)) : t('该安排已移除。'))}</p>
            <Button type="button" size="xs" variant="outline" disabled={!!draft.id && !original}
              onClick={() => { edit({ revision: original?.revision ?? 0 }); review() }}>{t('核对并重新预览')}</Button>
          </div>}
          {removing && <p role="alert" className="text-sm">{t('仅移除此段投入，保留其他安排与')} {related.length} {t('项待办。')}
            {related.map(r => r.title).join('、')}</p>}
          <ErrorLine message={error} />
          {error && !changed && <ReloadPlanning />}
        </DialogBody>
        <DialogFooter className="flex-wrap">
          {draft.id > 0 && <Button type="button" variant="ghost" disabled={busy || changed} className="me-auto text-danger"
            onClick={() => setRemoving(!removing)}>{removing ? t('保留安排') : t('移除此段')}</Button>}
          <Button type="button" variant="outline" disabled={busy} onClick={onClose}>{t('取消')}</Button>
          {removing ? (
            <Button type="button" variant="destructive" disabled={blocked || changed || busy} isPending={busy}
              onClick={() => void save({ kind: 'assign', save: [], remove: [draft.id] })}>{t('确认移除')}</Button>
          ) : (
            <Button type="submit" form="staffing-editor" disabled={busy || blocked || changed || !!conflict || (confirm && !confirmed)} isPending={busy}>{t('保存安排')}</Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
