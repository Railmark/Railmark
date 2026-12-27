import { mergeProjectLinks } from '@/components/editors/merge-project-links'
import { t } from '@/lib/i18n'
import { primaryKey, usePlatform } from '@/lib/platform'
import { useLayoutEffect } from 'react'
import type { FormEvent } from 'react'
import type { Project, Requirement, Version } from '@/lib/mygo'
import { useWorkspace } from '@/lib/workspace-store'
import { ProjectFieldset } from '@/components/editors/project-fieldset'
import { RequirementConflict, RequirementSaveError } from '@/components/editors/requirement-conflict'
import { RequirementSourceField } from '@/components/editors/requirement-extra-fields'
import { canSaveDocument, mergeDocument } from '@/lib/requirement-document'
import { RequirementComposer } from './requirement-composer'
import { RequirementFields } from '@/components/editors/requirement-fields'
import type { RequirementFieldsDraft, useRequirementDraft } from '@/components/editors/use-requirement-draft'
import { Button } from '@/components/ui/button'
import { FieldSet } from '@/components/ui/field'

export type RequirementEditTarget = 'request-title' | 'request-background' | 'request-projects'

const editLabels = {
  get 'request-title'() { return t('编辑需求属性') },
  get 'request-background'() { return t('编辑需求内容') },
  get 'request-projects'() { return t('编辑关联项目') },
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
    .filter(([key, value]) => !['id', 'parentId', 'revision', 'projects'].includes(key)
      && JSON.stringify(value) !== JSON.stringify(initial.draft[key as keyof RequirementFieldsDraft])))
  const stale = current && current.revision !== initial.draft.revision
  const canSave = dirty && !busy && !stale && (target !== 'request-background'
    || canSaveDocument(draft) || draft.bodyDocument === initial.draft.bodyDocument)
  const newVersion = versions.find(item => item.id === draft.versionId)
  const outside = draft.plannedDate && newVersion && ((newVersion.startDate && draft.plannedDate < newVersion.startDate)
    || (newVersion.releaseDate && draft.plannedDate > newVersion.releaseDate))

  const merged = target === 'request-projects' && stale ? mergeProjectLinks(initial.links, links, editor.currentLinks()) : undefined
  function rebase(preferLatest = false) {
    if (!current) return
    editor.reset(current)
    if (target === 'request-background' && draft.bodyDocument !== initial.draft.bodyDocument) {
      update({ ...changes, ...mergeDocument(initial.draft, draft, current) })
    } else update(changes)
    if (merged) setProjects(preferLatest ? merged.latest : merged.mine)
  }

  const { submit: submitKeys } = usePlatform()
  useLayoutEffect(() => {
    if (target === 'request-background') return
    document.getElementById(target)?.focus()
  }, [target])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!canSave) return
    const id = await save(input => commit(input.id, {
      ...changes,
      revision: initial.draft.revision,
      ...(target === 'request-projects' && { projects: input.projects }),
    }))
    if (id) onSaved()
  }

  const actions = <>
    <Button type="button" variant="outline" size={target === 'request-background' ? 'xs' : 'sm'} onClick={onCancel} disabled={busy}>{t('取消')}</Button>
    <Button type="submit" size={target === 'request-background' ? 'xs' : 'sm'} disabled={!canSave} isPending={busy} aria-keyshortcuts={submitKeys}>
      {t('保存需求')}
    </Button>
  </>

  return (
    <form data-workspace-dirty={dirty} aria-label={editLabels[target]} className={target === 'request-background' ? '@container space-y-2' : '@container rm-enter space-y-4'}
      onSubmit={submit}
      onKeyDown={event => {
        if (event.key === 'Escape' && !busy && !event.defaultPrevented && !event.nativeEvent.isComposing
          && !(event.target instanceof Element && event.target.closest('[role="menu"], [role="dialog"], [role="listbox"], [data-slot="popover-content"]'))) {
          event.preventDefault()
          onCancel()
          return
        }
        if (target === 'request-background' && primaryKey(event.nativeEvent) && event.key.toLowerCase() === 's'
          && !event.nativeEvent.isComposing && !event.defaultPrevented) {
          event.preventDefault()
          if (!busy && !event.repeat) event.currentTarget.requestSubmit()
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
        {target === 'request-background' && <>
          <RequirementComposer key={initial.draft.revision} initial={initial.draft} draft={draft} busy={busy} onChange={update} actions={actions} />
          <details className="text-xs text-muted">
            <summary className="cursor-pointer">{t('原始需求链接')}</summary>
            <RequirementSourceField value={draft.sourceUrl} onChange={sourceUrl => update({ sourceUrl })} />
          </details>
        </>}
        {target === 'request-projects' && (
          <ProjectFieldset projects={projects} requirements={requirements} links={links} onChange={setProjects} error={error} />
        )}
      </FieldSet>
      {stale && (
        <div className="space-y-2 text-xs">
          <p>{t('需求已更新。请核对最新内容后再保存。')}</p>
          <RequirementConflict before={initial.draft} links={initial.links} current={current} />
          {!!merged?.conflicts.length && <>
            <p>{t('项目关联存在冲突：{0}', merged.conflicts.join(', '))}</p>
            <Button type="button" size="xs" variant="outline" disabled={busy} onClick={() => rebase(true)}>{t('冲突项采用最新值')}</Button>
          </>}
          <Button type="button" size="xs" variant="outline" disabled={busy} onClick={() => rebase()}>{t('保留我的修改，合并最新内容')}</Button>
        </div>
      )}
      {!stale && <RequirementSaveError message={error} />}
      {target !== 'request-background' && <div className="flex flex-wrap justify-end gap-2">{actions}</div>}
    </form>
  )
}
