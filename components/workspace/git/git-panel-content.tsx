'use client'

import { ContentSkeleton } from '@/components/ui/content-skeleton'
import { t } from '@/lib/i18n'
import { GitPullRequestArrow } from 'lucide-react'
import { useState } from 'react'
import type { Layout } from 'react-resizable-panels'
import type { Requirement } from '@/lib/mygo'
import { applyGit, type Review } from '@/lib/git-operations'
import { GitIndexProvider } from './git-index-actions'
import { GitReviewContext } from './review-context'
import type { GitRequest } from '@/lib/types'
import { readableError } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { ErrorLine } from '@/components/ui/form-parts'
import { ResizablePanel, ResizablePanelGroup } from '@/components/ui/resizable'
import { ConfirmAbortGit, ConfirmGitMerge, GitAlerts, gitInProgressLabels } from './git-branch-actions'
import { CreateBranchDialog, DeleteBranchDialog } from './git-branch-dialogs'
import { GitBranches } from './git-branches'
import { GitColumnHandle } from './git-column-handle'
import { GitConflictLinks } from './git-conflict-links'
import { GitHistoryPane } from './git-history-pane'
import { GitImpact } from './git-impact'
import { GitMetadata } from './git-metadata'
import { GitPanelExtraActions } from './git-panel-extra-actions'
import { GitPanelFooter } from './git-panel-footer'
import { GitScrollArea } from './git-scroll-area'
import { GitIslandWorkspace } from './git-island-workspace'
import { GitWorkspace, type GitWorkspaceOptions } from './git-workspace'
import { useGitPanel } from './use-git-panel'

type GitPanelProps = {
  request: GitRequest
  island?: boolean
  onClose: () => void
  onConflict: (requirement: Requirement, source: GitRequest) => void
} & ({
  workspace?: undefined
  maximized: boolean
  onMaximize: () => void
  onProject: (id: number, source: GitRequest) => void
} | { workspace: GitWorkspaceOptions })

export function GitPanelContent(props: GitPanelProps) {
  const { request, island, workspace, onClose, onConflict } = props
  const { directoryId, delivery } = request
  const [historyLayout, setHistoryLayout] = useState<Layout>()
  const [filesLayout, setFilesLayout] = useState<Layout>()
  const [creatingBranch, setCreatingBranch] = useState(false)
  const [abortReview, setAbortReview] = useState<Review>()
  const [aborting, setAborting] = useState(false)
  const panel = useGitPanel(request, onClose)
  const activeAbort = abortReview && abortReview === panel.abortReview ? abortReview : undefined
  const currentStatus = panel.status ?? panel.snapshot
  const dirtyCount = currentStatus
    ? currentStatus.staged + currentStatus.unstaged + currentStatus.untracked + currentStatus.conflicted
    : 0

  function openConflict(item: Requirement): void {
    onConflict(item, panel.resumeRequest(`git-conflict-${item.id}`))
  }

  async function confirmAbort(): Promise<void> {
    if (!activeAbort || aborting) return
    const op = activeAbort.snapshot.inProgressOp
    setAborting(true)
    panel.setActionError('')
    try {
      await applyGit(activeAbort, 'abort', op)
      panel.setNotice(t('已中止{0}', gitInProgressLabels[op] ?? op))
      setAbortReview(undefined)
      panel.onMutated()
    } catch (error) {
      panel.setActionError(readableError(error))
      panel.bumpRefresh()
      setAbortReview(undefined)
    } finally {
      setAborting(false)
    }
  }

  const renderBranches = (onSelect: (ref: string) => void) => panel.snapshot && (
    <GitBranches snapshot={panel.snapshot} selectedRef={panel.branch?.ref ?? ''} boundRef={panel.boundRef}
      onSelect={onSelect} onCopy={panel.copyBranch} onOperate={panel.requestBranchAction}
      operationsDisabled={panel.operationsDisabled} mergeTarget={panel.mergeTarget}
      onCreateBranch={() => setCreatingBranch(true)} />
  )
  const metadata = panel.snapshot && (
    <GitMetadata request={request} snapshot={panel.snapshot} status={panel.status ?? panel.snapshot}
      mergeTarget={panel.mergeTarget && {
        label: panel.mergeTarget.name,
        onMerge: () => panel.requestBranchAction({ kind: 'merge', branch: panel.mergeTarget! }),
      }}
      operationsDisabled={panel.operationsDisabled} />
  )
  const actions = panel.snapshot && (
    <GitPanelExtraActions compact={!!workspace} directoryId={directoryId} snapshot={panel.status ?? panel.snapshot}
      stashCount={panel.snapshot.stashCount} remote={panel.snapshot.remote} delivery={delivery}
      bound={panel.bound} boundRef={panel.boundRef} base={panel.base}
      upstreamBranch={panel.upstreamBranch?.ref !== panel.mergeTarget?.ref ? panel.upstreamBranch : undefined}
      disabled={panel.operationsDisabled} pulling={panel.pending === 'pull'}
      onPull={() => panel.requestBranchAction({ kind: 'pull' })}
      onMergeUpstream={branch => panel.requestBranchAction({ kind: 'merge', branch })}
      onSuccess={panel.setNotice} onError={panel.setActionError} onRefresh={panel.onMutated} />
  )
  const alerts = panel.issues.length + panel.notices.length > 0 && (
    <div className="border-b px-2.5 py-1.5">
      <GitAlerts issues={panel.issues} notices={panel.notices}>
        {panel.abortReview && (
          <Button type="button" size="xs" variant="destructive" disabled={aborting}
            onClick={() => setAbortReview(panel.abortReview)}>
            {t('中止{0}', gitInProgressLabels[panel.abortReview.snapshot.inProgressOp])}
          </Button>
        )}
        {panel.boundBranch && panel.boundRef !== panel.currentRef && (
          <Button type="button" size="xs" variant="outline" disabled={panel.operationsDisabled}
            onClick={() => {
              panel.heading.current?.focus({ preventScroll: true })
              panel.requestBranchAction({ kind: 'checkout', branch: panel.boundBranch! })
            }}>
            <GitPullRequestArrow aria-hidden="true" />{t('切换到需求分支')}
          </Button>
        )}
        <GitConflictLinks request={request} onOpen={openConflict} />
        {panel.boundRef && panel.boundRef !== (panel.selectedRef || panel.currentRef) && (
          <Button type="button" size="xs" variant="outline"
            onClick={() => {
              panel.heading.current?.focus({ preventScroll: true })
              panel.showBranch(panel.boundRef!)
            }}>{t('查看需求绑定分支')}</Button>
        )}
      </GitAlerts>
    </div>
  )

  return (
    <GitReviewContext value={panel.review}>
    <GitIndexProvider panel={panel} request={request}>
    <div className="flex h-full min-h-0 flex-col"
      onKeyDown={event => {
        if (event.key !== 'Escape' || event.defaultPrevented || event.nativeEvent.isComposing) return
        if (event.target instanceof Element && event.target.closest('[role="menu"], [role="dialog"], [role="listbox"], [data-slot="popover-content"]')) return
        event.stopPropagation()
        panel.close()
      }}>
      {!workspace && (panel.actionError || panel.dataError) && (
        <div className="flex flex-wrap items-center gap-2 px-3 pt-2">
          <ErrorLine message={panel.actionError || panel.dataError || ''} />
          <Button size="xs" variant="outline" disabled={panel.loading} onClick={()=>{
             panel.setActionError('');panel.bumpRefresh()
          }}>{t('重新核对本地状态')}</Button>
        </div>
      )}
      {workspace ? island ? (
        <GitIslandWorkspace request={request} options={workspace} panel={panel} dirtyCount={dirtyCount}
          renderBranches={renderBranches} metadata={metadata} />
      ) : (
        <GitWorkspace request={request} options={workspace} panel={panel} dirtyCount={dirtyCount}
          renderBranches={renderBranches} metadata={metadata}
          abortReview={panel.abortReview} aborting={aborting}
          onRequestAbort={setAbortReview} onOpenConflict={openConflict} />
      ) : <>
      <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] overflow-hidden">
        {panel.snapshot ? (
          <ResizablePanelGroup orientation="horizontal" className="min-h-0 touch-auto!">
            <ResizablePanel id="git-branches" defaultSize="21%" minSize="7rem" maxSize="38%"
              style={{ overflow: 'hidden' }}>
              {renderBranches(panel.showBranch)}
            </ResizablePanel>
            <GitColumnHandle label={t('调整分支与提交列表宽度')} />
            <ResizablePanel id="git-history" className="touch-auto!" style={{ overflow: 'hidden' }}>
              <GitHistoryPane key={panel.branch?.ref ?? 'head'} directoryId={directoryId} groups={panel.groups}
                branchLabel={panel.branchLabel} dirtyCount={dirtyCount}
                hasConflict={Boolean(currentStatus?.conflicted || currentStatus?.inProgressOp)}
                refreshKey={panel.refreshKey} history={panel.historyViewport}
                historyLayout={historyLayout} onHistoryLayoutChange={setHistoryLayout}
                filesLayout={filesLayout} onFilesLayoutChange={setFilesLayout}
                header={<>
                  <GitImpact request={request} branch={panel.snapshot.branch}/>
                  {metadata}
                  {actions}
                </>}>
                {alerts}
              </GitHistoryPane>
            </ResizablePanel>
          </ResizablePanelGroup>
        ) : (
          <GitScrollArea viewportProps={{ ref: panel.historyViewport }}>
            <div className="space-y-2 p-3">
              {panel.checking && <ContentSkeleton rows={3} label={t('正在读取本地 Git 状态…')} />}
              {panel.issues.length + panel.notices.length > 0 && (
                <GitAlerts issues={panel.issues} notices={panel.notices}>
                  <GitConflictLinks request={request} onOpen={openConflict} />
                </GitAlerts>
              )}
            </div>
          </GitScrollArea>
        )}
      </div>
      <GitPanelFooter heading={panel.heading} name={request.name} path={request.path}
        status={panel.footerStatus} loading={panel.loading} busy={Boolean(panel.pending)}
        onRefresh={panel.refreshGit} onDirectory={panel.openDirectory} onClose={panel.close}
        maximized={props.maximized} onMaximize={props.onMaximize}
        onProject={(delivery?.projectId||request.projectId) ? (() => props.onProject((delivery?.projectId??request.projectId)!,  panel.resumeRequest('git-view-project'))):undefined} />
      </>}
      {panel.merge && (
        <ConfirmGitMerge source={panel.merge.source} target={panel.merge.target} onClose={() => panel.setMerge(undefined)}
          onConfirm={() => {
            const currentMerge = panel.merge!
            panel.setMerge(undefined)
            void panel.runBranchAction({ kind: 'merge', branch: currentMerge.source }, currentMerge.target,'',currentMerge.review)
          }} />
      )}
      {creatingBranch && panel.snapshot && (
        <CreateBranchDialog directoryId={directoryId} branches={panel.snapshot.branches}
          currentBranch={panel.snapshot.branch} defaultStartRef={panel.mergeTarget?.ref ?? ''}
          hasDirtyWorktree={Boolean((currentStatus?.staged ?? 0) + (currentStatus?.unstaged ?? 0) > 0)}
          onClose={() => {setCreatingBranch(false);panel.bumpRefresh()}}
          onCreated={(name, switched) => {
            setCreatingBranch(false)
            panel.setNotice(switched ? t('已创建并切换到 {0}', name) : t('已创建分支 {0}', name))
            panel.onMutated()
          }} />
      )}
      {panel.deleteBranch && (
        <DeleteBranchDialog directoryId={directoryId} branch={panel.deleteBranch}
          onClose={() => {panel.setDeleteBranch(undefined);panel.bumpRefresh()}}
          onDeleted={name => {
            if (panel.selectedRef === panel.deleteBranch?.ref) panel.showBranch('')
            panel.setDeleteBranch(undefined)
            panel.setNotice(t('已删除分支 {0}', name))
            panel.onMutated()
          }} />
      )}
      {activeAbort && (
        <ConfirmAbortGit op={activeAbort.snapshot.inProgressOp} busy={aborting} onClose={() => setAbortReview(undefined)}
          onConfirm={() => void confirmAbort()} />
      )}
    </div></GitIndexProvider></GitReviewContext>
  )
}
