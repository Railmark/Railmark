'use client'

import { t } from '@/lib/i18n'
import { useWorkspace } from '@/lib/workspace-store'
import { ActorPicker } from '../workspace/shared/actor-picker'
import { availableOwner, impact } from '@/lib/planning/lifecycle'
import { Checkbox } from '@heroui/react/checkbox'
import { useState } from 'react'
import type { FormEvent } from 'react'
import type { Version } from '@/lib/mygo'
import { readableError } from '@/lib/utils'
import { WorkspaceAdapter } from '@/lib/workspace-adapter'
import { FieldGroup } from '../ui/field'
import { Field } from '../ui/form-parts'
import { Input } from '../ui/input'
import { OptionSelect } from '../ui/option-select'
import { Textarea } from '../ui/textarea'
import { ReleaseCheckDialog } from '../workspace/version/release-check-dialog'
import { EditorSheet } from './editor-sheet'
import { VersionDatePicker } from './version-date-picker'

const blankVersion: Version = { id: 0, name: '', state: 'open', startDate: '', releaseDate: '', description: '', sortOrder: 0, pinned: false, health: 'on_track' }
const fieldColumns = 'grid grid-cols-1 gap-3 @min-[18rem]:grid-cols-2'

export function VersionEditor({ version, onClose, onSaved, reopen }: {
  reopen?: boolean
  version?: Version
  onClose: () => void
  onSaved: (id: number) => void
}) {
  const [draft, setDraft] = useState(reopen && version ? { ...version, state: 'open' } : version ?? blankVersion)
  const opening = version?.state === 'released' && draft.state === 'open'
  const owner = availableOwner(draft.ownerId)
  const invalid = !!version?.ownerId && !availableOwner(version.ownerId)
  const [error, setError] = useState('')
  const [fieldError, setFieldError] = useState<{ name?: string, date?: string }>({})
  const [busy, setBusy] = useState(false)
  const [base] = useState(useWorkspace.getState().data)
  const [adjust, setAdjust] = useState('')
  const affected = base && version && (draft.startDate !== version.startDate || draft.releaseDate !== version.releaseDate)
    ? impact(base, draft) : undefined
  const dates = draft.startDate + '/' + draft.releaseDate
  const needsAdjust = !!affected && !!(affected.assignments.length || affected.issues.length)
  const [release, setRelease] = useState<(confirmed: boolean) => void>()

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const trimmedName = draft.name.trim()
    const nextFieldError: { name?: string, date?: string } = {}
    if (!trimmedName) nextFieldError.name = t('请填写版本名称')
    if (draft.startDate && draft.releaseDate && draft.releaseDate < draft.startDate) {
      nextFieldError.date = t('发布日期不能早于开始日期')
    }
    if (nextFieldError.name || nextFieldError.date) {
      setFieldError(nextFieldError)
      setError('')
      document.getElementById(nextFieldError.name ? 'version-name' : 'version-release')?.focus()
      return
    }
    setBusy(true)
    setError('')
    setFieldError({})
    try {
      if (version?.state === 'open' && draft.state === 'released') {
        const confirmed = await new Promise<boolean>(resolve => setRelease(() => resolve))
        setRelease(undefined)
        if (!confirmed) return
      }
      if (needsAdjust && adjust !== dates) throw new Error(t('请核对越界的需求和人员安排'))
      const payload = { ...draft, name: trimmedName }
      if (payload.id) {
        await WorkspaceAdapter.plan({
          kind: 'version',
          version: opening ? { ...payload, ownerId: owner?.id ?? 0 } : payload,
          adjust: adjust === dates,
        }, base?.planning?.revision ?? 0)
        return () => onSaved(payload.id)
      }
      const id = await WorkspaceAdapter.saveVersion(payload)
      return () => onSaved(id)
    } catch (problem) {
      setError(readableError(problem))
    } finally {
      setBusy(false)
    }
  }

  return (
    <EditorSheet title={version ? t('编辑版本') : t('新建版本')}
      submitLabel={version ? t('保存版本') : t('创建版本')} busy={busy}
      dirty={JSON.stringify(draft) !== JSON.stringify(version ?? blankVersion)}
      error={error} onClose={onClose} onSubmit={save}>
      <FieldGroup className={fieldColumns}>
        <Field id="version-name" label={t('版本名称')} required>
          <Input id="version-name" required aria-invalid={!!fieldError.name} placeholder={t('例如 v2.5.0')} value={draft.name}
            onChange={event => {
              setDraft({ ...draft, name: event.target.value })
              if (fieldError.name) setFieldError(prev => ({ ...prev, name: undefined }))
              if (error) setError('')
            }} />
          {fieldError.name && <p role="alert" className="mt-1 text-xs text-danger">{fieldError.name}</p>}
        </Field>
        <Field id="version-state" label={t('版本状态')}>
          <OptionSelect id="version-state" className="w-full" value={draft.state}
            options={[{ value: 'open', label: t('进行中') }, { value: 'released', label: t('已发布') }]}
            onChange={state => setDraft({ ...draft, state })} />
        </Field>
      </FieldGroup>
      {opening && <div className="space-y-2 text-sm">
        <div className="flex items-center gap-3">
          {t('版本负责人')}
          <ActorPicker humansOnly compact actorId={owner?.id ?? 0} value={owner?.displayName ?? ''}
            disabled={busy} onChange={(_, ownerId) => setDraft({ ...draft, ownerId })} />
        </div>
        {invalid && <p className="text-xs text-muted">{t('原负责人 #')}{version.ownerId} {t('已离队。可重新选择，留空保存后版本待指派。研发交接单独处理。')}</p>}
      </div>}
      {version && (
        <p className="-mt-1 text-xs leading-relaxed text-muted">
          {t('切换为「已发布」前会自动检查未完成需求与未合入分支。')}
        </p>
      )}
      <FieldGroup role="group" aria-labelledby="version-schedule" className="gap-2">
        <div className="flex items-baseline justify-between gap-2">
          <p id="version-schedule" className="text-sm font-medium">{t('迭代排期')}</p>
          <span className="text-[11px] font-normal text-muted">{t('选填')}</span>
        </div>
        <div className={fieldColumns}>
          <Field id="version-start" label={t('开始日期')}>
            <VersionDatePicker id="version-start" value={draft.startDate}
              onChange={startDate => {
                setDraft({ ...draft, startDate })
                if (fieldError.date) setFieldError(prev => ({ ...prev, date: undefined }))
                if (error) setError('')
              }} />
          </Field>
          <Field id="version-release" label={t('发布日期')}>
            <VersionDatePicker id="version-release" value={draft.releaseDate} min={draft.startDate || undefined}
              onChange={releaseDate => {
                setDraft({ ...draft, releaseDate })
                if (fieldError.date) setFieldError(prev => ({ ...prev, date: undefined }))
                if (error) setError('')
              }} />
          </Field>
        </div>
        {fieldError.date && <p role="alert" className="text-xs text-danger">{fieldError.date}</p>}
        {needsAdjust && (
          <div className="space-y-2 text-xs">
            <p className="font-medium">{t('超出新版本日期')}</p>
            {affected.issues.map(r => <p key={r.id}>{r.key} · {r.title} · {r.plannedDate}</p>)}
            {affected.assignments.map(a => <p key={a.id}>{t('成员 #')}{a.actorId} · {a.startDate} {t('至')} {a.endDate} · {a.percent}%</p>)}
            <Checkbox isSelected={adjust === dates} onChange={checked => setAdjust(checked ? dates : '')}>
              <Checkbox.Content className="gap-2">
                <Checkbox.Control><Checkbox.Indicator /></Checkbox.Control>
                <span>{t('将越界日期收至最近的版本边界，完全不相交的安排需先手动处理')}</span>
              </Checkbox.Content>
            </Checkbox>
          </div>
        )}
      </FieldGroup>
      <Field id="version-description" label={t('版本备注')} hint={t('选填')} description={t('展示在版本工作台和版本详情中。')}>
        <Textarea id="version-description" rows={4} className="resize-none" aria-describedby="version-description-description"
          placeholder={t('记录本次版本目标、上线窗口或注意事项')} value={draft.description}
          onChange={event => setDraft({ ...draft, description: event.target.value })} />
      </Field>
      {release && version && <ReleaseCheckDialog versionId={version.id} name={version.name} onDone={release} />}
    </EditorSheet>
  )
}
