'use client'

import { useState } from 'react'
import type { FormEvent } from 'react'
import type { Version } from '../../lib/mygo'
import { readableError } from '../../lib/utils'
import { WorkspaceAdapter } from '../../lib/workspace-adapter'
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

export function VersionEditor({ version, onClose, onSaved }: {
  version?: Version
  onClose: () => void
  onSaved: (id: number) => void
}) {
  const [draft, setDraft] = useState(version ?? blankVersion)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [release, setRelease] = useState<(confirmed: boolean) => void>()

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    try {
      if (version?.state === 'open' && draft.state === 'released') {
        const confirmed = await new Promise<boolean>(resolve => setRelease(() => resolve))
        setRelease(undefined)
        if (!confirmed) return
      }
      const id = await WorkspaceAdapter.saveVersion(draft)
      return () => onSaved(id)
    } catch (error) {
      setError(readableError(error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <EditorSheet title={version ? '编辑版本' : '新建版本'}
      submitLabel={version ? '保存版本' : '创建版本'} busy={busy} dirty={JSON.stringify(draft) !== JSON.stringify(version ?? blankVersion)} error={error} onClose={onClose} onSubmit={save}>
      <FieldGroup className={fieldColumns}>
        <Field id="version-name" label="版本名称" required>
          <Input id="version-name" required placeholder="例如 v2.5.0" value={draft.name}
            onChange={event => setDraft({ ...draft, name: event.target.value })} />
        </Field>
        <Field id="version-state" label="版本状态">
          <OptionSelect id="version-state" className="w-full" value={draft.state}
            options={[{ value: 'open', label: '进行中' }, { value: 'released', label: '已发布' }]}
            onChange={state => setDraft({ ...draft, state })} />
        </Field>
      </FieldGroup>
      {version && (
        <p className="-mt-1 text-xs leading-relaxed text-muted">
          切换为「已发布」前会自动检查未完成需求与未合入分支。
        </p>
      )}
      <FieldGroup role="group" aria-labelledby="version-schedule" className="gap-2">
        <div className="flex items-baseline justify-between gap-2">
          <p id="version-schedule" className="text-sm font-medium">迭代排期</p>
          <span className="text-[11px] font-normal text-muted">选填</span>
        </div>
        <div className={fieldColumns}>
          <Field id="version-start" label="开始日期">
            <VersionDatePicker id="version-start" value={draft.startDate}
              onChange={startDate => setDraft({ ...draft, startDate })} />
          </Field>
          <Field id="version-release" label="发布日期">
            <VersionDatePicker id="version-release" value={draft.releaseDate} min={draft.startDate || undefined}
              onChange={releaseDate => setDraft({ ...draft, releaseDate })} />
          </Field>
        </div>
      </FieldGroup>
      <Field id="version-description" label="版本备注" hint="选填" description="展示在版本工作台和版本详情中。">
        <Textarea id="version-description" rows={4} className="resize-none" aria-describedby="version-description-description"
          placeholder="记录本次版本目标、上线窗口或注意事项" value={draft.description}
          onChange={event => setDraft({ ...draft, description: event.target.value })} />
      </Field>
      {release && version && <ReleaseCheckDialog versionId={version.id} name={version.name} onDone={release} />}
    </EditorSheet>
  )
}
