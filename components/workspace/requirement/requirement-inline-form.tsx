import { t } from '../../../lib/i18n'
import { primaryKey, usePlatform } from '../../../lib/platform'
import { useLayoutEffect } from 'react'
import type { FormEvent } from 'react'
import type { Project, Requirement, Version } from '../../../lib/mygo'
import { useWorkspace } from '../../../lib/workspace-store'
import { ProjectFieldset } from '../../editors/project-fieldset'
import { RequirementConflict, RequirementSaveError } from '../../editors/requirement-conflict'
import { RequirementContentFields } from '../../editors/requirement-extra-fields'
import { RequirementFields } from '../../editors/requirement-fields'
import type { RequirementFieldsDraft, useRequirementDraft } from '../../editors/use-requirement-draft'
import { Button } from '../../ui/button'
import { FieldSet } from '../../ui/field'
import { Spinner } from '../../ui/spinner'

export type RequirementEditTarget = 'request-title' | 'request-background' | 'request-projects'

const editLabels = {
  'request-title': t('编辑需求属性'),
  'request-background': t('编辑需求内容'),
  'request-projects': t('编辑关联项目'),
}

export function RequirementInlineForm({ target, editor, projects, requirements, versions, onCancel, onSaved }: {
  target: RequirementEditTarget
  editor: ReturnType<typeof useRequirementDraft>
  projects: Project[]
  requirements: Requirement[]
  versions: Version[]
  onCancel: () => void
  onSaved: () => void
}) {
  const { draft, links, initial, update, setProjects, busy, dirty, error, save } = editor
  const commit = useWorkspace(state => state.saveRequirementEdit)
  const current = requirements.find(item => item.id === draft.id)
  const changes = Object.fromEntries(Object.entries(draft)
    .filter(([key, value]) => value !== initial.draft[key as keyof RequirementFieldsDraft]))
  const stale = current && current.revision !== initial.draft.revision
  const newVersion = versions.find(item => item.id === draft.versionId)
  const outside = draft.plannedDate && newVersion && ((newVersion.startDate && draft.plannedDate < newVersion.startDate)
    || (newVersion.releaseDate && draft.plannedDate > newVersion.releaseDate))

  function rebase() {
    if (!current) return
    editor.reset(current)
    update(changes)
    if (target === 'request-projects') setProjects(links)
  }

  const { submit: submitKeys } = usePlatform()
  useLayoutEffect(() => {
    document.getElementById(target)?.focus()
  }, [target])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!dirty || busy || stale) return
    const id = await save(input => commit(input.id, {
      ...changes,
      revision: initial.draft.revision,
      ...(target === 'request-projects' && { projects: input.projects }),
    }))
    if (id) onSaved()
  }

  return (
    <form data-workspace-dirty={dirty} aria-label={editLabels[target]} className="@container rm-enter space-y-4"
      onSubmit={submit}
      onKeyDown={event => {
        if (event.key === 'Escape' && !busy && !event.defaultPrevented && !event.nativeEvent.isComposing
          && !(event.target instanceof Element && event.target.closest('[role="menu"], [role="dialog"], [role="listbox"], [data-slot="popover-content"]'))) {
          event.preventDefault()
          onCancel()
          return
        }
        if (busy || event.defaultPrevented || event.nativeEvent.isComposing || event.repeat || event.key !== 'Enter'
          || !primaryKey(event.nativeEvent) || !event.currentTarget.contains(event.target as Node)) return
        event.preventDefault()
        event.currentTarget.requestSubmit()
      }}>
      <FieldSet disabled={busy} className="min-w-0">
        {target === 'request-title' && <RequirementFields draft={draft} versions={versions} requirements={requirements} onChange={update} />}
        {target === 'request-title' && outside && (
          <div className="flex flex-wrap items-center gap-2 text-xs text-warning">
            {t('计划日超出版本日期。保存可保留原日期，也可以改期。')}
            <Button type="button" size="xs" variant="outline" onClick={() => update({ plannedDate: '' })}>{t('清空计划日')}</Button>
          </div>
        )}
        {target === 'request-background' && <RequirementContentFields draft={draft} onChange={update} />}
        {target === 'request-projects' && (
          <ProjectFieldset projects={projects} requirements={requirements} links={links} onChange={setProjects} error={error} />
        )}
      </FieldSet>
      {stale && (
        <div className="space-y-2 text-xs">
          <p>{t('需求已更新。请核对最新内容后再保存。')}</p>
          <RequirementConflict before={initial.draft} links={initial.links} current={current} />
          <Button type="button" size="xs" variant="outline" disabled={busy} onClick={rebase}>{t('保留我的修改，合并最新内容')}</Button>
        </div>
      )}
      {!stale && <RequirementSaveError message={error} />}
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="outline" size="sm" onClick={onCancel} disabled={busy}>{t('取消')}</Button>
        <Button type="submit" size="sm" disabled={busy || !dirty || stale} aria-keyshortcuts={submitKeys}>
          {busy && <Spinner aria-hidden="true" />}
          {busy ? t('保存中…') : t('保存需求')}
        </Button>
      </div>
    </form>
  )
}
