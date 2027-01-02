import { t } from '@/lib/i18n'
import { Popover } from '@heroui/react/popover'
import { ChevronDown, Download, Folder, FolderGit2, FolderOpen, GitBranch, RefreshCw, SlidersHorizontal } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import type { Review } from '@/lib/git-operations'
import type { Directory, Project, Requirement } from '@/lib/mygo'
import { usePlatform } from '@/lib/platform'
import type { GitRequest } from '@/lib/types'
import { displayDate } from '@/lib/workspace-data'
import { useWorkspace } from '@/lib/workspace-store'
import { Button } from '@/components/ui/button'
import { ResizablePanel, ResizablePanelGroup } from '@/components/ui/resizable'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Spinner } from '@/components/ui/spinner'
import { OverflowTip } from '@/components/ui/tip'
import { EmptyPanel } from '../shared/empty-panel'
import { LoadingSwap } from '../shared/loading-swap'
import { GitAlerts, gitInProgressLabels } from './git-branch-actions'
import { GitAlertsPopover } from './git-branch-popovers'
import { GitBranchRail } from './git-branch-rail'
import { GitColumnHandle } from './git-column-handle'
import { GitConflictLinks } from './git-conflict-links'
import { GitProjectSwitcher } from './git-project-switcher'
import { GitWorkspaceHistory } from './git-workspace-history'
import { GitConflictCheckPopover, GitReviewedPushPopover, GitUnifiedStashPopover } from './git-workspace-popovers'
import { GitRequirements } from './git-workspace-requirements'
import { GitWorkspaceSkeleton } from './git-workspace-skeleton'
import type { useGitPanel } from './use-git-panel'
import styles from './git-workspace.module.scss'

export interface GitWorkspaceOptions {
  directories: Directory[]
  onDirectory: (id: number) => void
  onEdit: () => void
  onRequirement: (item: Requirement) => void
  onBind: () => void
  projects?: Project[]
  onSelectProject?: (projectId: number) => void
}

type GitWorkspaceProps = {
  options: GitWorkspaceOptions
  request: GitRequest
  panel: ReturnType<typeof useGitPanel>
  dirtyCount: number
  renderBranches: (onSelect: (ref: string) => void) => ReactNode
  metadata: ReactNode
  abortReview?: Review
  aborting: boolean
  onRequestAbort: (review: Review) => void
  onOpenConflict: (item: Requirement) => void
}

export function GitWorkspace({
  options, request, panel, dirtyCount, renderBranches, metadata,
  abortReview, aborting, onRequestAbort, onOpenConflict,
}: GitWorkspaceProps) {
  const [branchPopOpen, setBranchPopOpen] = useState(false)
  const { openFolder } = usePlatform()
  const { snapshot, branch, branchLabel } = panel
  const status = panel.status ?? snapshot
  const ready = Boolean(snapshot && (!snapshot.issue || !!snapshot.head || snapshot.branches.length > 0))
  const { directories, onDirectory, onEdit, onRequirement, projects, onSelectProject } = options
  const current = snapshot?.branch || t('分离 HEAD')
  const projectPrefix = useWorkspace(s => s.data?.projects.find(p => p.id === request.projectId)?.branchPrefix ?? '')
  const message = panel.footerStatus !== displayDate(snapshot?.checkedAt ?? '', 'time') ? panel.footerStatus : ''
  const canPull = Boolean(status?.branch && status?.upstream)
  const canStash = Boolean(status && (status.staged + status.unstaged + status.untracked) > 0 && !status.inProgressOp)

  return (
    <div className={styles.shell}>
      <h2 ref={panel.heading} tabIndex={-1} aria-label={t('Git 工作区，{0}', request.name)} className="sr-only">
        {request.name}
      </h2>

      {message && !panel.checking && (
        <div role="status" aria-live="polite" className={styles.floatingToast}>
          <span className="truncate">{message}</span>
        </div>
      )}

      <LoadingSwap loading={!ready && panel.checking} className={styles.workspaceLoad} label={t('正在读取本地 Git 状态…')}
        fallback={<GitWorkspaceSkeleton directories={directories.length} />}>
      {ready && snapshot && status ? (
        <ResizablePanelGroup orientation="horizontal" className={styles.bodyGroup}>
          <ResizablePanel id="project-git-rail" defaultSize="21%" minSize="13.75rem" maxSize="21rem"
            className={styles.railPanel} style={{ overflow: 'hidden' }}>
            <GitBranchRail
              projectId={request.projectId}
              projectName={request.name}
              path={request.path}
              remote={snapshot.remote}
              dirtyCount={dirtyCount}
              conflicted={Boolean(status.conflicted)}
              projects={projects}
              onSelectProject={onSelectProject}
              directories={directories}
              activeDirectoryId={request.directoryId}
              onDirectory={onDirectory}
              snapshot={snapshot}
              selectedRef={panel.branch?.ref ?? ''}
              boundRef={panel.boundRef}
              branchPrefix={projectPrefix}
              defaultStartRef={panel.mergeTarget?.ref ?? ''}
              hasDirtyWorktree={Boolean((status.staged + status.unstaged) > 0)}
              onSelectBranch={panel.showBranch}
              onCheckoutBranch={b => panel.requestBranchAction({ kind: 'checkout', branch: b })}
              onMergeBranch={b => void panel.runBranchAction({ kind: 'merge', branch: b }, snapshot.branch, '', panel.review)}
              onBranchCreated={(name, switched) => {
                panel.setNotice(switched ? t('已创建并切换到 {0}', name) : t('已创建分支 {0}', name))
                panel.onMutated()
              }}
              disabled={!!panel.pending}
              opsDisabled={panel.operationsDisabled}
            />
          </ResizablePanel>

          <GitColumnHandle label={t('调整分支栏与工作区宽度')} className={styles.railHandle} />

          <ResizablePanel id="project-git-studio" defaultSize="79%" minSize="30rem"
            className={styles.studioPanel} style={{ overflow: 'hidden' }}>
            <div className={styles.studioShell}>
              <header className={styles.studioHeader}>
                <div className={styles.headerLeft}>
                  {projects && projects.length > 1 && onSelectProject && (
                    <div className={styles.narrowProjectSelect}>
                      <GitProjectSwitcher
                        compact
                        projectId={request.projectId}
                        projectName={request.name}
                        path={request.path}
                        remote={snapshot.remote}
                        dirtyCount={dirtyCount}
                        conflicted={Boolean(status.conflicted)}
                        projects={projects}
                        onSelectProject={onSelectProject}
                        directories={directories}
                        activeDirectoryId={request.directoryId}
                        onDirectory={onDirectory}
                        disabled={!!panel.pending}
                      />
                    </div>
                  )}
                  {directories.length > 1 && (
                    <div className={styles.narrowDirSelect}>
                    <Select aria-label={t('选择本地目录')} value={String(request.directoryId)}
                      onValueChange={id => onDirectory(Number(id))} disabled={!!panel.pending} className="w-full min-w-0">
                      <SelectTrigger className={styles.selector} title={request.path}>
                        <Folder size={13} aria-hidden className="shrink-0" />
                        <SelectValue className={styles.path}>{request.path}</SelectValue>
                      </SelectTrigger>
                      <SelectContent className={styles.directories}>
                        {directories.map(dir => (
                          <SelectItem key={dir.id} value={String(dir.id)} textValue={dir.path}>
                            <code className="text-xs wrap-anywhere">{dir.path}</code>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}

                <Popover isOpen={branchPopOpen} onOpenChange={setBranchPopOpen}>
                  <Button size="xs" variant="ghost" className={styles.branchPill} aria-label={t('浏览 Git 分支，{0}', branchLabel)}>
                    <GitBranch aria-hidden className="size-3.5" />
                    <code className="truncate">{branchLabel}</code>
                    <ChevronDown aria-hidden className="size-3 opacity-70" />
                  </Button>
                  <Popover.Content placement="bottom start" className={styles.popover}>
                    <Popover.Dialog aria-label={t('分支与工作区状态')} className={styles.branchDialog}>
                      {metadata}
                      <div className="min-h-0 flex-1">
                        {renderBranches(ref => { panel.showBranch(ref); setBranchPopOpen(false) })}
                      </div>
                    </Popover.Dialog>
                  </Popover.Content>
                </Popover>

                {branch && (
                  <Button size="xs" variant="outline" className="h-7 max-w-44 shrink-0 rounded-full" onClick={() => panel.showBranch('')}>
                    <span className="truncate">{t('返回本地检出')} {current}</span>
                  </Button>
                )}

                {panel.base && panel.base !== (branch?.name || snapshot.branch) && (
                  <span className={styles.basePill}>
                    <span aria-hidden>←</span>
                    <OverflowTip as="code" className="truncate">{panel.base}</OverflowTip>
                  </span>
                )}

                <GitRequirements request={request} branch={branch?.name || snapshot.branch} onOpen={onRequirement} />

                <GitAlertsPopover
                  request={request}
                  panel={panel}
                  abortReview={abortReview}
                  aborting={aborting}
                  onRequestAbort={onRequestAbort}
                  onOpenConflict={onOpenConflict}
                />
              </div>

              <div className={styles.headerRight} role="group" aria-label={t('仓库操作')}>
                {!branch && (
                  <>
                    <GitConflictCheckPopover
                      base={panel.base}
                      targetBranch={panel.bound || snapshot.branch}
                      disabled={panel.operationsDisabled}
                      onError={panel.setActionError}
                    />
                    <GitUnifiedStashPopover
                      directoryId={request.directoryId}
                      stashCount={snapshot.stashCount}
                      canStash={canStash}
                      disabled={panel.operationsDisabled}
                      onSuccess={panel.setNotice}
                      onError={panel.setActionError}
                      onMutated={panel.onMutated}
                    />
                    <Button type="button" size="xs" variant={status.behind > 0 ? 'secondary' : 'ghost'}
                      className="shrink-0 rounded-full" disabled={panel.operationsDisabled || !canPull}
                      onClick={() => panel.requestBranchAction({ kind: 'pull' })}>
                      {panel.pending === 'pull' ? <Spinner aria-hidden="true" /> : <Download aria-hidden="true" className="size-3.5" />}
                      <span>{t('拉取')}</span>
                      {status.behind > 0 && <span className="font-mono tabular-nums">↓{status.behind}</span>}
                    </Button>
                    <GitReviewedPushPopover
                      review={panel.review}
                      status={status}
                      remote={snapshot.remote}
                      bound={request.delivery ? panel.bound : undefined}
                      target={request.delivery?.pushTarget ?? ''}
                      disabled={panel.operationsDisabled}
                      onSuccess={panel.setNotice}
                      onError={panel.setActionError}
                      onRefresh={panel.onMutated}
                    />
                  </>
                )}
                <Button size="icon-xs" variant="ghost" className="shrink-0 rounded-full" aria-label={t('刷新 Git')} title={t('刷新')}
                  disabled={panel.loading || !!panel.pending} onClick={panel.refreshGit}>
                  <RefreshCw aria-hidden className={panel.loading ? 'size-3.5 motion-safe:animate-spin' : 'size-3.5'} />
                </Button>
                <Button size="icon-xs" variant="ghost" className="shrink-0 rounded-full" aria-label={t('打开目录')} tooltip={openFolder}
                  onClick={panel.openDirectory}>
                  <FolderOpen aria-hidden className="size-3.5" />
                </Button>
                <Button size="icon-xs" variant="ghost" className="shrink-0 rounded-full" aria-label={t('项目设置')} title={t('项目设置')}
                  onClick={onEdit}>
                  <SlidersHorizontal aria-hidden className="size-3.5" />
                </Button>
              </div>
            </header>

            <GitWorkspaceHistory
              key={branch?.ref ?? panel.currentRef}
              request={request}
              directoryId={request.directoryId}
              panel={panel}
              dirtyCount={branch ? 0 : dirtyCount}
            />

            {status.inProgressOp && panel.issues.length > 0 && (
              <div className={styles.floatingEmergencyAlert}>
                <GitAlerts issues={panel.issues} notices={[]}>
                  {abortReview && (
                    <Button type="button" size="xs" variant="destructive" className="rounded-full" disabled={aborting}
                      onClick={() => onRequestAbort(abortReview)}>
                      {t('中止{0}', gitInProgressLabels[abortReview.snapshot.inProgressOp])}
                    </Button>
                  )}
                  <GitConflictLinks request={request} onOpen={onOpenConflict} />
                </GitAlerts>
              </div>
            )}
            </div>
          </ResizablePanel>
        </ResizablePanelGroup>
      ) : (
        <div className={styles.loadingSurface}>
          <EmptyPanel variant="inline" surface="outline" className="m-3" icon={<FolderGit2 size={16} />}
            title={t('无法打开本地 Git 仓库')}
            body={snapshot?.issue || panel.dataError || t('请检查本机目录是否可用，或返回项目目录重新绑定。')}
            action={<Button size="sm" variant="outline" className="rounded-full" onClick={options.onBind}>{t('返回项目目录')}</Button>} />
        </div>
      )}
      </LoadingSwap>
    </div>
  )
}
