'use client'

import { t } from '@/lib/i18n'
import { canSaveDocument } from '@/lib/requirement-document'
import { ArrowLeft, Check, FileInput } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'react'
import type { Project, Requirement, Version } from '@/lib/mygo'
import { isLocalGitAvailable, WorkspaceAdapter } from '@/lib/workspace-adapter'
import { DocumentImport } from '../automation/document-import'
import { Button } from '../ui/button'
import { EditorSheet } from './editor-sheet'
import { ProjectFieldset } from './project-fieldset'
import { RequirementBackgroundField, RequirementExtraFields, RequirementImplementationField } from './requirement-extra-fields'
import { RequirementFields } from './requirement-fields'
import { KickoffEntry } from '../workspace/kickoff/entry'
import { useRequirementDraft } from './use-requirement-draft'

interface EditorProps {
  versionId: number
  versions: Version[]
  projects: Project[]
  requirements: Requirement[]
  initialState?: string
  initialCategory?: string
  initialDirection?: string
  initialSquadId?: number
  initialPlannedDate?: string
  onClose: () => void
  onBrowserSettings?: () => void
  onSaved: (id: number, versionId: number) => void
}

export function RequirementEditor({ versionId, versions, projects, requirements, initialState, initialCategory, initialDirection, initialSquadId, initialPlannedDate, onClose, onBrowserSettings, onSaved }: EditorProps) {
  const { draft, links, update, setProjects, busy, dirty, error, save } = useRequirementDraft(
    versionId, projects, undefined, initialDirection, initialSquadId,
    { state: initialState ?? 'todo', category: initialCategory ?? 'business', plannedDate: initialPlannedDate },
  )
  const [missing, setMissing] = useState(false)
  const hasBody = canSaveDocument(draft)
  const hasTitle = /[^\s\u200b-\u200d\ufeff]/u.test(draft.title)
  const hasLine = /[^\s\u200b-\u200d\ufeff]/u.test(draft.direction)
  const [imported, setImported] = useState(false)
  const [view, setView] = useState<'initial' | 'import' | 'form'>('initial')
  const [importFooter, setImportFooter] = useState<HTMLDivElement | null>(null)
  const importing = view === 'import'
  const importPane = useRef<HTMLDivElement>(null)
  const entryAction = useRef<HTMLButtonElement>(null)
  const focusTitle = useRef(false)
  const submitKey = useRef<{ sig: string, key: string }>({ sig: '', key: '' })

  useLayoutEffect(() => {
    if (view === 'initial') return
    if (view === 'import') importPane.current?.focus()
    else if (focusTitle.current) {
      focusTitle.current = false
      document.getElementById('request-title')?.focus()
    } else entryAction.current?.focus()
  }, [view])

  function showForm(): void {
    setView('form')
  }

  return (
    <EditorSheet wide initialFocus="request-title" title={importing ? t('AI 解析文档') : t('新建需求')}
      headerAction={importing ? (
        <Button type="button" variant="ghost" size="sm" onClick={showForm}>
          <ArrowLeft aria-hidden="true" />{t('返回表单')}
        </Button>
      ) : <><KickoffEntry seed={draft} links={links} onOpen={onSaved}/>{isLocalGitAvailable() && (
        <Button ref={entryAction} type="button" variant="outline" size="sm" disabled={busy}
          onClick={() => setView('import')}>
          <FileInput aria-hidden="true" />{t('AI 解析文档')}
        </Button>
      )}</>}
      submitLabel={t('创建需求')} busy={busy} dirty={dirty} error={error} onClose={onClose}
      footerActions={importing ? <div ref={setImportFooter} className="contents" /> : undefined}
      submitDisabled={importing || !hasTitle} onBack={importing ? showForm : undefined}
      onSubmit={async event => {
        event.preventDefault()
        if (!hasTitle) return
        if (!hasLine || !hasBody) {
          setMissing(true)
          document.getElementById(!hasLine ? 'request-direction' : 'request-background')?.focus()
          return
        }
        const sig = JSON.stringify({ draft, links })
        if (submitKey.current.sig !== sig) submitKey.current = { sig, key: crypto.randomUUID() }
        const id = await save(input => WorkspaceAdapter.saveRequirement(input, submitKey.current.key))
        return id ? () => onSaved(id, draft.versionId) : undefined
      }}>
      <fieldset disabled={importing} hidden={importing} className="min-w-0 space-y-3">
        {imported && (
          <p role="status" className="flex items-start gap-2 text-sm text-muted-foreground">
            <Check aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
            <span>{t('已应用草稿。')}</span>
          </p>
        )}
        {missing && (!hasLine || !hasBody) && <p role="alert" className="text-xs text-danger">
          {!hasLine ? t('请选择业务线') : t('请补充需求描述')}
        </p>}
        <RequirementFields draft={draft} versions={versions} requirements={requirements} onChange={update}>
          <RequirementBackgroundField value={draft.background} onChange={background => update({ background })} compact required={!hasBody} />
          <RequirementImplementationField value={draft.implementation} onChange={implementation => update({ implementation })} />
        </RequirementFields>
        {(projects.length > 0 || isLocalGitAvailable()) && (
          <ProjectFieldset projects={projects} requirements={requirements} links={links} onChange={setProjects} error={error} />
        )}
        <RequirementExtraFields key={imported ? 'imported' : 'manual'} draft={draft} onChange={update} />
      </fieldset>
      {view !== 'initial' && <div ref={importPane} hidden={!importing} tabIndex={-1} role="group"
        aria-label={t('文档导入')} className="outline-none">
        <DocumentImport current={draft} footer={importing ? importFooter : null} onOpenSettings={onBrowserSettings} onApply={fields => {
          update(fields)
          setImported(true)
          focusTitle.current = true
          showForm()
        }} />
      </div>}
    </EditorSheet>
  )
}
