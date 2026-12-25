'use client'

import { t } from '@/lib/i18n'
import { FileText, FolderGit2, Pencil, Plus } from 'lucide-react'
import { useImperativeHandle, useLayoutEffect, useRef, useState } from 'react'
import type { Ref } from 'react'
import { scopeKey } from '@/lib/cloud/scope'
import { SourceNavigation } from '../discussion/sources'
import { Jump, Discussion } from '../discussion/discussion'
import { useDiscussion } from '../discussion/use-discussion'
import { useTeamStore } from '@/lib/cloud/team-store'
import { useWorkspace } from '@/lib/workspace-store'
import type { Project, Requirement, Version } from '@/lib/mygo'
import type { GitRequest } from '@/lib/types'
import { RequirementAutomation } from '@/components/automation/requirement-automation'
import { DiscardChangesDialog } from '@/components/editors/discard-changes-dialog'
import { useRequirementDraft } from '@/components/editors/use-requirement-draft'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { ErrorLine } from '@/components/ui/form-parts'
import { Separator } from '@/components/ui/separator'
import { DeliveryGroups } from '../delivery/delivery-groups'
import { GitSummaryDialog } from '../git/git-summary-dialog'
import { ProjectIconAction } from '../shared/project-icon-action'
import { useVersionGitOverview } from '../version/use-version-git-overview'
import { DetailLayout } from './detail-layout'
import { useDetailQueue } from './requirement-queue'
import { HandoffHistory } from './handoff-history'
import { RequirementWorkflow } from './requirement-workflow'
import { HandoffPanel } from './handoff-panel'
import { Activity } from './activity'
import { RequirementContent } from './requirement-content'
import { RequirementDetailHeader } from './requirement-detail-header'
import styles from './requirement-detail.module.scss'
import { RequirementInlineForm, type RequirementEditTarget } from './requirement-inline-form'
import { RequirementProperties } from './requirement-properties'
import { SubIssueList } from './subissue-list'

interface DetailProps {
  ref?: Ref<RequirementNavigation>
  requirement: Requirement
  projects: Project[]
  requirements: Requirement[]
  versions: Version[]
  onBack: () => void
  backLabel: string
  onChanged: () => void
  onOpenRequirement: (requirement: Requirement) => void
  onProject: (id: number, triggerId: string) => void
  onGit: (request?: GitRequest) => void
}

export interface RequirementNavigation {
  leave: (navigate: () => void) => void
}

export function RequirementDetail(props: DetailProps) {
  const teamId = useTeamStore(s => s.activeTeamId)
  const scope = useTeamStore(scopeKey)
  const queue = useDetailQueue(props.requirements, props.requirement, teamId)
  // Replanning the same requirement must not unmount its in-progress answer form.
  return <DetailBody key={scope + ':' + props.requirement.id} {...props} queue={queue} />
}

function DetailBody({
  ref, requirement, projects, requirements, versions, onBack, backLabel, onChanged, onOpenRequirement, onProject, onGit, queue,
}: DetailProps & { queue: ReturnType<typeof useDetailQueue> }) {
  const thread = useDiscussion(requirement.id)
  const editor = useRequirementDraft(requirement.versionId, projects, requirement)
  const handoffDirty = useRef(false)
  const handoffs = useWorkspace(s => s.data?.planning?.handoffs)
  const history = handoffs?.filter(h => h.requirementId === requirement.id)
  const [automating, setAutomating] = useState(false)
  const [summarizing, setSummarizing] = useState(false)
  const [editing, setEditing] = useState<RequirementEditTarget>()
  const [discard, setDiscard] = useState<{ run: () => void }>()
  const returnFocus = useRef<RequirementEditTarget>(undefined)
  const version = versions.find(item => item.id === requirement.versionId)
  const released = version?.state === 'released'
  const editable = !released && !editing
  const parent = requirement.parentId ? requirements.find(item => item.id === requirement.parentId) : undefined
  const subIssues = requirement.parentId ? [] : requirements.filter(item => item.parentId === requirement.id)
  const { error: gitError, refresh: refreshGit } = useVersionGitOverview(
    requirement.versionId,
    requirements.filter(item => item.versionId === requirement.versionId),
  )

  useLayoutEffect(() => {
    if (editing || !returnFocus.current) return
    document.getElementById(`edit-${returnFocus.current}`)?.focus({ preventScroll: true })
    returnFocus.current = undefined
  }, [editing])

  function beginEdit(target: RequirementEditTarget): void {
    if (!editable) return
    editor.reset(requirement)
    onGit(undefined)
    returnFocus.current = target
    setEditing(target)
  }

  function leave(run: () => void): void {
    if (editor.busy) return
    if ((editing && editor.dirty) || handoffDirty.current) setDiscard({ run })
    else run()
  }

  useImperativeHandle(ref, () => ({ leave }))

  const inlineForm = editing && (
    <RequirementInlineForm target={editing} editor={editor} projects={projects} requirements={requirements}
      versions={versions} onSaved={() => setEditing(undefined)} onCancel={() => leave(() => setEditing(undefined))} />
  )

  return (
    <>
      <SourceNavigation value={onOpenRequirement}>
      <DetailLayout queue={queue} onOpen={onOpenRequirement} aside={close => (
        <div className="min-w-0 space-y-3">
          <RequirementProperties requirement={requirement} version={version} editing={!!editing}
            onEdit={() => { close(); beginEdit('request-title') }} />
          {!requirement.parentId && !!history?.length && <>
            <Separator isDecorative />
            <HandoffHistory history={history} />
          </>}
          <Separator isDecorative />
          <Activity key={requirement.id} id={requirement.id} updatedAt={requirement.updatedAt} onChanged={onChanged} />
        </div>
      )}>
        {(navigation, rails) => <div className="@container min-w-0 space-y-5">
          <RequirementDetailHeader jump={<Jump thread={thread}/>} navigation={navigation} rails={rails}
            requirement={requirement} parent={parent} released={released} editing={editing} busy={editor.busy}
            backLabel={backLabel} onBack={onBack} onBeginEdit={beginEdit} onOpenRequirement={onOpenRequirement}
            onSummarize={() => setSummarizing(true)} onAutomate={() => setAutomating(true)}
          />
          {editing === 'request-title' && (
            <>
              <Card variant="transparent" className="p-0">
                <CardHeader><CardTitle role="heading" aria-level={2}>{t('需求属性')}</CardTitle></CardHeader>
                <CardContent>{inlineForm}</CardContent>
              </Card>
              <Separator isDecorative />
            </>
          )}
          {!requirement.parentId && (
            <HandoffPanel requirement={requirement} onDirty={dirty => { handoffDirty.current = dirty }} readOnly={released || !!editing} />
          )}
          <Card variant="transparent" className={`p-0 ${styles.editableSection}`}>
            <CardHeader className="flex-row items-center gap-1.5">
              <CardTitle role="heading" aria-level={2} className="flex items-center gap-1.5">
                <FileText aria-hidden="true" className="size-4 shrink-0 text-muted" />{t('需求内容')}
              </CardTitle>
              {editable && (
                <ProjectIconAction id="edit-request-background" label={t('编辑需求内容')} className={`text-muted ${styles.editIcon}`}
                  onClick={() => beginEdit('request-background')}><Pencil aria-hidden="true" /></ProjectIconAction>
              )}
            </CardHeader>
            <CardContent>
              {editing === 'request-background' ? inlineForm : (
                <RequirementContent requirement={requirement} onEdit={editable ? () => beginEdit('request-background') : undefined} />
              )}
            </CardContent>
          </Card>
          {!requirement.parentId && (
            <>
              <SubIssueList parentId={requirement.id} parentRevision={requirement.revision} squadId={requirement.squadId} readOnly={released || !!editing} subIssues={subIssues} onOpen={onOpenRequirement} />
              <RequirementWorkflow requirement={requirement} readOnly={released || !!editing} />
            </>
          )}
          <Separator isDecorative />
          <Discussion root={parent??requirement} thread={thread} frozen={released || requirement.state === 'canceled' || parent?.state === 'canceled'} />
          <Separator isDecorative />
          <Card variant="transparent" className={`p-0 ${styles.editableSection}`}>
            <CardHeader className="flex-row items-center gap-1.5">
              <CardTitle role="heading" aria-level={2} className="flex items-center gap-1.5">
                <FolderGit2 aria-hidden="true" className="size-4 shrink-0 text-muted" />{t('关联项目')}
              </CardTitle>
              {editable && (
                <ProjectIconAction id="edit-request-projects" label={t('管理关联项目')} className={`text-muted ${styles.editIcon}`}
                  onClick={() => beginEdit('request-projects')}><Pencil aria-hidden="true" /></ProjectIconAction>
              )}
            </CardHeader>
            <CardContent className="space-y-2">
              {gitError && (
                <div className="space-y-2">
                  <ErrorLine message={gitError} />
                  <Button type="button" size="xs" variant="outline" onClick={refreshGit}>{t('重试')}</Button>
                </div>
              )}
              {editing === 'request-projects' ? inlineForm : requirement.projects.length > 0 ? (
                <DeliveryGroups scope="requirement" requirementId={requirement.id} requirementRevision={requirement.revision} deliveries={requirement.projects}
                  versionId={requirement.versionId} onProject={editing ? undefined : onProject}
                  onGit={editing ? undefined : onGit} editable={editable} />
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-surface-secondary px-3 py-2.5">
                  <span className="text-xs text-muted">{t('尚未关联项目，可稍后补充交付信息。')}</span>
                  <Button type="button" size="xs" variant="outline" className="rounded-full" disabled={!!editing || released} onClick={() => beginEdit('request-projects')}>
                    <Plus aria-hidden="true" className="size-3.5" />{t('关联项目')}
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
        </div>}
      </DetailLayout>
      </SourceNavigation>
      {!released && summarizing && <GitSummaryDialog requirementId={requirement.id} onClose={() => setSummarizing(false)} />}
      {!released && automating && <RequirementAutomation requirement={requirement} onClose={() => setAutomating(false)} />}
      {discard && <DiscardChangesDialog onKeep={() => setDiscard(undefined)} onDiscard={() => {
        setDiscard(undefined)
        discard.run()
      }} />}
    </>
  )
}
