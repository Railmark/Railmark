'use client'

import { t } from '@/lib/i18n'
import { FolderGit2, ListPlus, Package, Pencil, Plus, SlidersHorizontal } from 'lucide-react'
import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from 'react'
import { scopeKey } from '@/lib/cloud/scope'
import { useIsDesktopRuntime } from '@/lib/cloud/runtime'
import { SourceNavigation } from '../discussion/sources'
import { Discussion } from '../discussion/discussion'
import { useCommentOnly } from '@/lib/discussion/permission'
import { useDiscussion } from '../discussion/use-discussion'
import { useTeamStore } from '@/lib/cloud/team-store'
import { useWorkspace } from '@/lib/workspace-store'
import type { Project, Requirement, Version } from '@/lib/mygo'
import type { GitRequest } from '@/lib/types'
import { DiscardChangesDialog } from '@/components/editors/discard-changes-dialog'
import { useEditSession } from '../pool/edit-session'
import type { Result } from '../pool/pool-result'
import { BusinessFlowStage, BusinessFlowTrigger, type FlowStageMode } from '../kickoff/business-panel'
import { RailAssistant } from '../kickoff/rail-assistant'
import { useRequirementDraft } from '@/components/editors/use-requirement-draft'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { ErrorLine } from '@/components/ui/form-parts'
import { Separator } from '@/components/ui/separator'
import { DeliveryGroups } from '../delivery/delivery-groups'
import { GitSummaryDialog } from '../git/git-summary-dialog'
import { usePageArchetype } from '@/lib/page-archetype'
import { useVersionGitOverview } from '../version/use-version-git-overview'
import { DetailLayout } from './detail-layout'
import { useDetailQueue } from './requirement-queue'
import { HandoffHistory } from './handoff-history'
import { RequirementStage, useStageDisclosure } from './requirement-stage'
import { CollabLaunch, useRequirementSession } from './collab-launch'
import { RequirementWorkflow } from './requirement-workflow'
import { HandoffPanel } from './handoff-panel'
import { Activity } from './activity'
import { RequirementContent } from './requirement-content'
import { RequirementDetailHeader, RequirementDetailTitle } from './requirement-detail-header'
import { RequirementInlineForm, type RequirementEditTarget } from './requirement-inline-form'
import { PoolTriageCard } from './pool-triage-card'
import { RequirementProperties } from './requirement-properties'
import { SubIssueList } from './subissue-list'
import { Status } from '../shared/status'
import styles from './requirement-detail.module.scss'
import railStyles from './requirement-detail-rails.module.scss'
import emptyStyles from './requirement-detail-empty.module.scss'

interface DetailProps {
  fromPool?: boolean; ref?: Ref<RequirementNavigation>; requirement: Requirement; projects: Project[]
  requirements: Requirement[]; versions: Version[]; poolRows?: Requirement[]; onPoolSaved?: (result: Result) => void
  onBack: () => void; backLabel: string; onChanged: () => void
  onOpenQueue?: (item: Requirement) => void; onOpenRequirement: (requirement: Requirement) => void
  onProject: (id: number, triggerId: string) => void; onGit: (request?: GitRequest) => void
}
export interface RequirementNavigation { leave: (navigate: () => void) => void }

export function RequirementDetail(props: DetailProps) {
  const teamId = useTeamStore(s => s.activeTeamId)
  const scope = useTeamStore(scopeKey)
  const queue = useDetailQueue(props.requirements, props.requirement, teamId)
  return <DetailBody key={scope + ':' + props.requirement.id} {...props} queue={queue} />
}

function DetailBody({
  ref, fromPool, requirement, projects, requirements, versions, poolRows, onPoolSaved, onBack, backLabel, onChanged, onOpenRequirement, onProject, onGit, queue, onOpenQueue,
}: DetailProps & { queue: ReturnType<typeof useDetailQueue> }) {
  const island = usePageArchetype('requirement') === 'island'
  const thread = useDiscussion(requirement.id)
  const disclosure = useStageDisclosure()
  const collaboration = useRequirementSession(requirement.id)
  const editor = useRequirementDraft(requirement.versionId, projects, requirement)
  const [handoffDirty, setHandoffDirty] = useState(false)
  const [docDirty, setDocDirty] = useState(false)
  const [flowMode, setFlowMode] = useState<FlowStageMode>('closed')
  const [showEmptySubissues, setShowEmptySubissues] = useState(false)
  const handoffs = useWorkspace(s => s.data?.planning?.handoffs)
  const history = handoffs?.filter(h => h.requirementId === requirement.id)
  const [summarizing, setSummarizing] = useState(false)
  const [editing, setEditing] = useState<RequirementEditTarget>()
  const session = useEditSession(requirement, editor, fromPool ? editing : undefined, true)
  const [discard, setDiscard] = useState<{ run: () => void }>()
  const returnFocus = useRef<RequirementEditTarget>(undefined)
  const rootRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!fromPool || !rootRef.current) return
    if (!rootRef.current.contains(document.activeElement)) rootRef.current.focus({ preventScroll: true })
  }, [fromPool, requirement.id])
  const version = versions.find(item => item.id === requirement.versionId)
  const released = version?.state === 'released'
  const commentOnly = useCommentOnly()
  const desktop = useIsDesktopRuntime()
  const parent = requirement.parentId ? requirements.find(item => item.id === requirement.parentId) : undefined
  const locked = commentOnly || released || requirement.state === 'canceled' || parent?.state === 'canceled'
  const editable = !locked && !editing
  const subIssues = requirement.parentId ? [] : requirements.filter(item => item.parentId === requirement.id)
  const { error: gitError, refresh: refreshGit } = useVersionGitOverview(requirement.versionId, requirements.filter(item => item.versionId === requirement.versionId))

  useLayoutEffect(() => {
    if (editing || !returnFocus.current) return
    document.getElementById(`edit-${returnFocus.current}`)?.focus({ preventScroll: true })
    returnFocus.current = undefined
  }, [editing])

  const beginEdit = useCallback((target: RequirementEditTarget): void => {
    if (!editable) return
    if (fromPool) session.begin(target)
    else editor.reset(requirement)
    onGit(undefined); returnFocus.current = target; setEditing(target)
  }, [editable, fromPool, session, editor, requirement, onGit])

  const leave = useCallback((run: () => void, leavingDetail = true): void => {
    if (editor.busy) return
    if ((editing && editor.dirty) || (leavingDetail && (handoffDirty || docDirty))) setDiscard({ run })
    else run()
  }, [editor.busy, editor.dirty, editing, handoffDirty, docDirty])
  useImperativeHandle(ref, () => ({ leave }))

  const inlineForm = editing && <>
    {session.temporary ? <p role="alert">{t('仅保留到刷新前')}</p> : session.restored && <p role="status">{t('已恢复本机草稿')}</p>}
    <RequirementInlineForm target={editing} editor={editor} projects={projects} requirements={requirements}
      versions={versions} onSaved={() => { session.clear(); setEditing(undefined) }} onCancel={() => leave(() => setEditing(undefined), false)} />
  </>

  const archived = fromPool && ['done', 'canceled'].includes(requirement.state)
  const handoff = !!handoffs && !requirement.parentId && (!archived || !!history?.length || handoffDirty) &&
    <HandoffPanel compact={archived} requirement={requirement} island={false} onDirty={setHandoffDirty} readOnly={locked || !!editing} />
  const discussion = <Discussion island={false} root={parent ?? requirement} thread={thread} frozen={locked} />
  const assistantEnabled = desktop && editable && !requirement.parentId && requirement.state !== 'done'
  const flowFull = flowMode === 'full'
  const showStageBanner = !island && fromPool && !editing
  const mergeEmptyActions = editable && !requirement.parentId && !subIssues.length && !showEmptySubissues && !requirement.projects.length && editing !== 'request-projects' && !gitError
  const switcherRows = poolRows ?? (queue.available ? queue.items : undefined)
  const selectSwitch = onOpenQueue ?? onOpenRequirement
  const showPoolTriage = island && fromPool && !locked && !requirement.parentId && !requirement.versionId

  return (
    <div
      ref={rootRef}
      tabIndex={fromPool ? -1 : undefined}
      className="h-full min-h-0 outline-none"
      onKeyDown={event => {
        if (!fromPool || event.key !== 'Escape' || event.defaultPrevented || event.nativeEvent.isComposing || editing) return
        const target = event.target as HTMLElement | null
        if (!target || target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target.closest('[contenteditable="true"]')) return
        if (document.querySelector('[role=dialog],[role=listbox],[role=menu]')) return
        event.stopPropagation()
        leave(onBack)
      }}
    >
      <SourceNavigation value={onOpenRequirement}>
        <DetailLayout queue={fromPool ? { ...queue, available: false } : queue} onOpen={selectSwitch} island={island} hasAssistant={assistantEnabled}
          header={rails => (
            <RequirementDetailHeader island={island} rails={rails} stageHistory={showStageBanner && disclosure.button}
              requirement={requirement} parent={parent} released={released} readOnly={locked} editing={editing} busy={editor.busy}
              backLabel={backLabel} switcher={switcherRows ? { rows: switcherRows, onSelect: selectSwitch } : undefined}
              onBack={onBack} onOpenRequirement={onOpenRequirement}
              onSummarize={() => setSummarizing(true)} onLeave={leave} />
          )}
          aside={() => (
            <div className="min-w-0 space-y-2">
              <RequirementProperties requirement={requirement} version={version} versions={versions} hideHeader editing={!!editing || (fromPool ? locked : commentOnly)} />
              {showPoolTriage && (
                <>
                  <Separator isDecorative />
                  <PoolTriageCard requirement={requirement} rows={switcherRows} onSelectNext={selectSwitch} onSaved={onPoolSaved} />
                </>
              )}
              {!requirement.parentId && !!history?.length && <><Separator isDecorative /><HandoffHistory history={history} /></>}
            </div>
          )}
          asideFooter={<Activity readOnly={fromPool ? locked : released || commentOnly} key={requirement.id} id={requirement.id} updatedAt={requirement.updatedAt} onChanged={onChanged} />}
          assistant={(actionsHost, switchToProperties) => assistantEnabled ? (
            <RailAssistant issue={requirement} headerActionsTarget={actionsHost} onSaved={onChanged}
              onSwitchToProperties={switchToProperties} flowMode={flowMode} onFlowModeChange={setFlowMode} />
          ) : null}>
          {rails => (
            <div className={styles.body} data-focus-paper={fromPool || undefined} data-flow-full={flowFull || undefined}>
              <RequirementDetailTitle requirement={requirement} editing={editing} readOnly={locked} onBeginEdit={beginEdit} />
              {flowFull ? (
                <div className={railStyles.flowStageWrapFull}>
                  <BusinessFlowStage issue={requirement} mode={flowMode} onModeChange={setFlowMode} />
                </div>
              ) : (
                <div className={styles.sections}>
                  {showStageBanner && <>
                    <RequirementStage item={requirement} version={version} thread={thread} readOnly={locked} childrenItems={subIssues} disclosure={disclosure} onLeave={leave}
                      plan={editable && !requirement.parentId && <Button size="xs" className="rounded-full" onClick={() => {
                        beginEdit('request-title'); requestAnimationFrame(() => document.getElementById('request-version')?.focus())
                      }}><Package aria-hidden="true" />{t('安排版本')}</Button>} />
                    {collaboration && !locked && !requirement.parentId && <div className="flex flex-wrap gap-2"><CollabLaunch requirement={requirement} onLeave={leave} secondary /></div>}
                  </>}
                  {editing === 'request-title' && (
                    <Card variant="transparent" className="p-0">
                      <CardHeader><CardTitle role="heading" aria-level={2}>{t('需求属性')}</CardTitle></CardHeader>
                      <CardContent>{inlineForm}</CardContent>
                    </Card>
                  )}
                  <section aria-label={t('需求内容')} className={styles.content}>
                    {editing === 'request-background' ? inlineForm : (
                      <RequirementContent requirement={requirement} thread={thread} editable={editable} onDirtyChange={setDocDirty}
                        onEdit={editable ? () => beginEdit('request-background') : undefined}
                        metaLead={<>
                          <Status state={requirement.state} />
                          <BusinessFlowTrigger issue={requirement} mode={flowMode} onModeChange={setFlowMode} />
                          {(rails.narrow || !rails.propertiesExpanded) && <>
                            <Button type="button" size="xs" variant="ghost" className="h-6 rounded-full px-2 text-xs" onClick={() => rails.show('properties')}>
                              <SlidersHorizontal aria-hidden="true" className="size-3" />{t('属性')}
                            </Button>
                            {rails.hasActivity && (
                              <Button type="button" size="xs" variant="ghost" className="h-6 rounded-full px-2 text-xs" onClick={() => rails.show('activity')}>
                                {t('变更与日志')}
                              </Button>
                            )}
                            {rails.hasAssistant && (
                              <Button type="button" size="xs" variant="ghost" className="h-6 rounded-full px-2 text-xs" onClick={() => rails.show('assistant')}>
                                {t('需求助手')}
                              </Button>
                            )}
                          </>}
                        </>}
                        afterAttribution={flowMode === 'inline' ? (
                          <div className={railStyles.flowStageWrap}>
                            <BusinessFlowStage issue={requirement} mode={flowMode} onModeChange={setFlowMode} />
                          </div>
                        ) : undefined} />
                    )}
                  </section>
                  {handoff}
                  {mergeEmptyActions ? (
                    <div className={emptyStyles.quickAddStrip}>
                      <Button type="button" variant="outline" size="xs" className="rounded-full" onClick={() => setShowEmptySubissues(true)}>
                        <ListPlus aria-hidden="true" className="size-3.5" />{t('添加子任务')}
                      </Button>
                      <Button type="button" variant="outline" size="xs" id="edit-request-projects" className="rounded-full" onClick={() => beginEdit('request-projects')}>
                        <Plus aria-hidden="true" className="size-3.5" />{t('关联项目')}
                      </Button>
                    </div>
                  ) : <>
                    {!requirement.parentId && (!archived || !!subIssues.length || editable || showEmptySubissues) && (
                      <SubIssueList parentId={requirement.id} parentRevision={requirement.revision}
                        squadId={requirement.squadId} readOnly={locked || !!editing} subIssues={subIssues} onOpen={onOpenRequirement} />
                    )}
                    {(!fromPool || !!requirement.projects.length || editable || editing === 'request-projects' || gitError) && (
                      <section className={styles.section}>
                        <div className={styles.sectionTitle}>
                          <h2><FolderGit2 aria-hidden="true" />{t('关联项目')}<span>{requirement.projects.length}</span></h2>
                          {editable && <Button type="button" variant="ghost" size="xs" id="edit-request-projects"
                            aria-label={t('管理关联项目')} className={styles.action} onClick={() => beginEdit('request-projects')}>
                            <Pencil aria-hidden="true" />{t('管理关联')}
                          </Button>}
                        </div>
                        <div className="space-y-2">
                          {gitError && <div className="space-y-2"><ErrorLine message={gitError} /><Button type="button" size="xs" variant="outline" onClick={refreshGit}>{t('重试')}</Button></div>}
                          {editing === 'request-projects' ? inlineForm : requirement.projects.length > 0 ? (
                            <DeliveryGroups scope="requirement" requirementId={requirement.id} requirementRevision={requirement.revision}
                              deliveries={requirement.projects} versionId={requirement.versionId}
                              onProject={editing ? undefined : onProject} onGit={editing ? undefined : onGit} editable={editable} />
                          ) : !fromPool && <p className="py-1 text-xs text-muted">{t('尚未关联项目，可稍后补充交付信息。')}</p>}
                        </div>
                      </section>
                    )}
                  </>}
                  {!requirement.parentId && <RequirementWorkflow compact={archived} requirement={requirement} readOnly={locked || !!editing} onLeave={leave} />}
                  <div className={styles.section}>{discussion}</div>
                </div>
              )}
            </div>
          )}
        </DetailLayout>
      </SourceNavigation>
      {!released && summarizing && <GitSummaryDialog requirementId={requirement.id} onClose={() => setSummarizing(false)} />}
      {discard && <DiscardChangesDialog onKeep={() => setDiscard(undefined)} onDiscard={() => { setDiscard(undefined); session.clear(); discard.run() }} />}
    </div>
  )
}
