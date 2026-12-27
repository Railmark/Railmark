import { Check } from 'lucide-react'
import { useLayoutEffect } from 'react'
import { Button } from '@/components/ui/button'
import { ProjectFieldset } from '@/components/editors/project-fieldset'
import { RequirementConflict, RequirementSaveError } from '@/components/editors/requirement-conflict'
import { RequirementFields } from '@/components/editors/requirement-fields'
import { RequirementSourceField } from '@/components/editors/requirement-extra-fields'
import { t } from '@/lib/i18n'
import { RequirementComposer } from '../requirement/requirement-composer'
import type { ReaderProps } from './pool-reader'
import type { ReaderEdit } from './use-reader-edit'
import styles from './pool-reader.module.scss'

type Props = { edit: ReaderEdit } & Pick<ReaderProps, 'item' | 'data'>

export function EditControls({ edit, island }: { edit: ReaderEdit, island?: boolean }) {
  const { question, resume, leave, finish, canSave, submit, form: { busy, dirty } } = edit
  return <div className={styles.editBar}>
    {island && edit.writing && <div hidden={!!question} className={styles.dock} ref={edit.setToolbar} />}
    {question ? <>
      <span role="alert">{t('有未保存修改')}</span>
      <Button size="xs" variant="ghost" disabled={busy} onClick={resume}>{t('继续编辑')}</Button>
      <Button size="xs" variant="ghost" className="text-danger" disabled={busy} onClick={() => finish(question.run)}>{t('放弃修改')}</Button>
    </> : <>
      {(!island || edit.project) && <span role="status">{dirty ? t('未保存') : edit.project ? t('编辑关联项目') : t('编辑中')}</span>}
      <Button size="xs" variant="ghost" disabled={busy} onClick={() => leave()}>{t('取消')}</Button>
    </>}
    {(!question || question.run) && <Button size="xs" isPending={busy} disabled={!canSave}
      onClick={() => void submit()} aria-keyshortcuts="Meta+S Control+S">
      <Check aria-hidden />{question ? t('保存并继续') : t('保存')}
    </Button>}
  </div>
}

export function EditStatus({ edit }: Pick<Props, 'edit'>) {
  const { stale, reason, restored, temporary, form: { busy, error } } = edit
  if (!stale && !reason && !error && !temporary && !restored) return null
  return <div className={styles.editStatus}>
    {temporary ? <span role="alert">{t('仅保留到刷新前')}</span> : restored && <span role="status">{t('已恢复本机草稿')}</span>}
    {reason && <span role="alert" className="text-danger">{reason}</span>}
    {stale ? <>
      <span role="alert">{t('需求已更新。请核对最新内容后再保存。')}</span>
      {!!edit.merged?.conflicts.length && <>
        <span>{t('项目关联存在冲突：{0}', edit.merged.conflicts.join(', '))}</span>
        <Button type="button" size="xs" variant="outline" disabled={busy} onClick={() => edit.rebase(true)}>{t('冲突项采用最新值')}</Button>
      </>}
      <Button type="button" size="xs" variant="outline" disabled={busy} onClick={() => edit.rebase()}>{t('保留我的修改，合并最新内容')}</Button>
    </> : <RequirementSaveError message={error} />}
  </div>
}

export function EditTitle({ edit }: { edit: ReaderEdit }) {
  const { form: { draft, update, busy }, title } = edit
  useLayoutEffect(() => {
    const el = title.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = el.scrollHeight + 'px'
  }, [draft.title, title])
  return <textarea ref={title} className={styles.titleInput} rows={1} aria-label={t('需求标题')} required
    disabled={busy} value={draft.title} onChange={event => update({ title: event.target.value.replace(/[\r\n]+/g, ' ') })}
    onKeyDown={event => {
      if (event.key !== 'Enter' || event.nativeEvent.isComposing || event.metaKey || event.ctrlKey) return
      event.preventDefault()
      edit.editor.current?.commands.focus('start')
    }} />
}

export function EditFields({ edit, item, data }: Props) {
  const { form: { draft, update, busy, initial, links, setProjects, error } } = edit
  const version = data.versions.find(v => v.id === draft.versionId)
  const outside = draft.plannedDate && version && ((version.startDate && draft.plannedDate < version.startDate)
    || (version.releaseDate && draft.plannedDate > version.releaseDate))
  return <div className={styles.editor} ref={edit.links} data-projects={edit.project}
    onFocusCapture={event => { edit.focus.current = event.target }}>
    {edit.stale && <RequirementConflict before={initial.draft} links={initial.links} current={item} />}
    {edit.project ? <fieldset disabled={busy}>
      <ProjectFieldset projects={data.projects} requirements={data.requirements} links={links} onChange={setProjects} error={error} />
    </fieldset> : <>
      <RequirementComposer embedded key={initial.draft.revision} toolbarHost={edit.toolbar} onReady={edit.ready}
        initial={initial.draft} draft={draft} busy={busy} onChange={update} />
      <details className="mt-4 text-xs text-muted">
        <summary className="cursor-pointer">{t('需求属性')}</summary>
        <fieldset disabled={busy} className="@container mt-2 space-y-3">
          <RequirementFields hideTitle draft={draft} versions={data.versions} requirements={data.requirements} onChange={update} />
          {outside && <div className="flex flex-wrap items-center gap-2 text-warning">
            {t('计划日超出版本日期。保存可保留原日期，也可以改期。')}
            <Button type="button" size="xs" variant="outline" onClick={() => update({ plannedDate: '' })}>{t('清空计划日')}</Button>
          </div>}
          <RequirementSourceField value={draft.sourceUrl} onChange={sourceUrl => update({ sourceUrl })} />
        </fieldset>
      </details>
    </>}
  </div>
}
