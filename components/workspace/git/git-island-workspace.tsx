'use client'

import { Popover } from '@heroui/react/popover'
import { ChevronDown, Download, FileCode2, FolderGit2, FolderOpen, GitBranch, RefreshCw } from 'lucide-react'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { ContentSkeleton } from '@/components/ui/content-skeleton'
import { Spinner } from '@/components/ui/spinner'
import { EmptyPanel } from '../shared/empty-panel'
import { LoadingSwap } from '../shared/loading-swap'
import { CommitList } from './git-commits'
import { useIndexActions } from './git-index-actions'
import { GitCommitDiffPane, useCommitFiles } from './git-inline-commit-files'
import { GitIslandCommitBar } from './git-island-commit-bar'
import { GitScrollArea } from './git-scroll-area'
import { GitWorkspaceSkeleton } from './git-workspace-skeleton'
import { GitWorktreeDiffPane, GitWorktreeFileList } from './git-worktree-changes'
import type { GitWorkspaceOptions } from './git-workspace'
import type { useGitPanel } from './use-git-panel'
import type { GitCommit, GitWorktreeFile } from '@/lib/mygo-git'
import type { GitRequest } from '@/lib/types'
import { t } from '@/lib/i18n'
import { displayDate } from '@/lib/workspace-data'
import styles from './git-island-workspace.module.scss'

function useIsWideDiff(): boolean {
  const [wide, setWide] = useState(() => (typeof window === 'undefined' ? true : window.innerWidth >= 760))
  useEffect(() => {
    if (typeof window === 'undefined') return
    const mq = window.matchMedia('(min-width: 760px)')
    const onChange = () => setWide(mq.matches)
    onChange()
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])
  return wide
}

export function GitIslandWorkspace({
  options, request, panel, dirtyCount, renderBranches, metadata,
}: {
  options: GitWorkspaceOptions
  request: GitRequest
  panel: ReturnType<typeof useGitPanel>
  dirtyCount: number
  renderBranches: (onSelect: (ref: string) => void) => ReactNode
  metadata: ReactNode
}) {
  const [branchOpen, setBranchOpen] = useState(false)
  const [mode, setMode] = useState<'worktree' | 'history'>(dirtyCount > 0 ? 'worktree' : 'history')
  const [preferredDiff, setPreferredDiff] = useState<'split' | 'unified'>('split')
  const [workFiles, setWorkFiles] = useState<GitWorktreeFile[]>([])
  const [filesLoaded, setFilesLoaded] = useState(false)
  const [checkedPaths, setCheckedPaths] = useState<string[]>([])
  const [file, setFile] = useState<GitWorktreeFile>()
  const [commit, setCommit] = useState<GitCommit>()
  const wideDiff = useIsWideDiff()
  const effectiveView: 'split' | 'unified' = wideDiff ? preferredDiff : 'unified'

  const { snapshot, branchLabel, refreshKey } = panel
  const status = panel.status ?? snapshot
  const ready = Boolean(snapshot && (!snapshot.issue || !!snapshot.head || snapshot.branches.length > 0))
  const currentGroup = panel.groups.at(-1)!
  const activeCommit = mode === 'history' ? (commit ?? currentGroup?.commits?.[0]) : undefined
  const commitFiles = useCommitFiles(request.directoryId, activeCommit?.fullHash)
  const indexActions = useIndexActions()
  const canPull = Boolean(status?.branch && status?.upstream)
  const notice = panel.footerStatus !== displayDate(snapshot?.checkedAt ?? '', 'time') ? panel.footerStatus : ''

  const handleFilesLoaded = useCallback((files: GitWorktreeFile[]) => {
    setFilesLoaded(true)
    setWorkFiles(files)
    setFile(prev => (prev && files.some(f => f.path === prev.path) ? prev : files[0]))
  }, [])

  const stagedPaths = workFiles.filter(f => f.indexStatus).map(f => f.path)
  const unstagedPaths = workFiles.filter(f => f.untracked || f.worktreeStatus).map(f => f.path)
  const pickedAdd = workFiles.filter(f => checkedPaths.includes(f.path) && (f.untracked || f.worktreeStatus)).map(f => f.path)
  const pickedRemove = workFiles.filter(f => checkedPaths.includes(f.path) && f.indexStatus).map(f => f.path)
  const canStageAll = unstagedPaths.length > 0
  const canUnstageAll = !canStageAll && stagedPaths.length > 0
  const bulkLabel = pickedAdd.length > 0
    ? t('暂存所选 {0}', pickedAdd.length)
    : pickedRemove.length > 0
      ? t('取消暂存所选 {0}', pickedRemove.length)
      : canStageAll ? t('全部暂存') : t('全部取消')
  const bulkEnabled = pickedAdd.length > 0 || pickedRemove.length > 0 || canStageAll || canUnstageAll

  const diffToggle = wideDiff ? (
    <div className={styles.diffModeSeg} role="group" aria-label={t('代码对比视图')}>
      <button type="button" className={styles.diffModeBtn} aria-selected={effectiveView === 'split'}
        onClick={() => setPreferredDiff('split')}>{t('并排')}</button>
      <button type="button" className={styles.diffModeBtn} aria-selected={effectiveView === 'unified'}
        onClick={() => setPreferredDiff('unified')}>{t('统一')}</button>
    </div>
  ) : null

  return (
    <div className={styles.tray}>
      <h2 ref={panel.heading} tabIndex={-1} aria-label={t('Git 工作区，{0}', request.name)} className="sr-only">
        {request.name}
      </h2>

      <LoadingSwap loading={!ready && panel.checking} className={styles.swap} label={t('正在读取本地 Git 状态…')}
        fallback={<GitWorkspaceSkeleton directories={options.directories.length} />}>
        {ready && snapshot && status ? (
          <>
            <div className={styles.body}>
              <div className={styles.leftRecess}>
                <div className={styles.branchBar}>
                  <Popover isOpen={branchOpen} onOpenChange={setBranchOpen}>
                    <Button type="button" size="xs" variant="ghost" className={styles.branchBtn}
                      aria-label={t('浏览 Git 分支，{0}', branchLabel)}>
                      <GitBranch aria-hidden="true" size={13} className="shrink-0" />
                      <span className="min-w-0 flex-1 truncate text-start">{branchLabel}</span>
                      <ChevronDown aria-hidden="true" size={12} className="shrink-0 opacity-70" />
                    </Button>
                    <Popover.Content placement="bottom start" offset={6} className={styles.branchPopover}>
                      <Popover.Dialog aria-label={t('分支与工作区状态')} className={styles.branchDialog}>
                        {metadata}
                        {renderBranches(ref => { panel.showBranch(ref); setBranchOpen(false) })}
                      </Popover.Dialog>
                    </Popover.Content>
                  </Popover>

                  <Button type="button" size="icon-xs" variant="ghost" className="shrink-0 rounded-full"
                    aria-label={t('拉取')} tooltip={t('拉取')}
                    disabled={panel.operationsDisabled || !canPull}
                    onClick={() => panel.requestBranchAction({ kind: 'pull' })}>
                    {panel.pending === 'pull' ? <Spinner aria-hidden="true" /> : <Download aria-hidden="true" size={13} />}
                  </Button>
                  <Button type="button" size="icon-xs" variant="ghost" className="shrink-0 rounded-full"
                    aria-label={t('刷新 Git')} tooltip={t('刷新')}
                    disabled={panel.loading || !!panel.pending} onClick={panel.refreshGit}>
                    <RefreshCw aria-hidden="true" size={13} />
                  </Button>
                  <Button type="button" size="icon-xs" variant="ghost" className="shrink-0 rounded-full"
                    aria-label={t('打开目录')} tooltip={t('在访达中打开')} onClick={panel.openDirectory}>
                    <FolderOpen aria-hidden="true" size={13} />
                  </Button>
                </div>

                <div className={styles.modeSeg} role="tablist" aria-label={t('提交与工作区视图')}>
                  <button type="button" role="tab" className={styles.modeBtn}
                    aria-selected={mode === 'worktree'} onClick={() => setMode('worktree')}>
                    {t('变更')} ({dirtyCount})
                  </button>
                  <button type="button" role="tab" className={styles.modeBtn}
                    aria-selected={mode === 'history'} onClick={() => setMode('history')}>
                    {t('历史')} ({currentGroup?.commits?.length ?? 0})
                  </button>
                </div>

                {mode === 'worktree' && workFiles.length > 0 && (
                  <div className={styles.listHeader}>
                    <span className="text-[11px] font-medium text-muted">{t('工作区文件')}</span>
                    <Button type="button" size="xs" variant="ghost" className="h-6 rounded-full px-2 text-[11px]"
                      disabled={!indexActions || indexActions.disabled || !bulkEnabled}
                      onClick={() => {
                        if (!indexActions || indexActions.disabled) return
                        if (pickedAdd.length > 0) indexActions.change(pickedAdd, false)
                        else if (pickedRemove.length > 0) indexActions.change(pickedRemove, true)
                        else if (canStageAll) indexActions.change(unstagedPaths, false)
                        else if (canUnstageAll) indexActions.change(stagedPaths, true)
                      }}>
                      {bulkLabel}
                    </Button>
                  </div>
                )}

                <GitScrollArea viewportProps={{ ref: panel.historyViewport, tabIndex: -1, size: 6 }} className={styles.listScroll}>
                  {mode === 'worktree' ? (
                    <GitWorktreeFileList
                      directoryId={request.directoryId}
                      refreshKey={refreshKey}
                      selectedPath={file?.path}
                      hideBar
                      onFilesLoaded={handleFilesLoaded}
                      onSelectionChange={setCheckedPaths}
                      onSelect={item => setFile(item)}
                    />
                  ) : (
                    <CommitList
                      directoryId={request.directoryId}
                      group={currentGroup}
                      selectedHash={activeCommit?.fullHash}
                      compact
                      onSelect={item => setCommit(item)}
                      graph={{ branch: branchLabel, head: currentGroup?.head, remote: panel.branch?.remote, base: panel.base, baseHash: panel.groups.length > 1 ? panel.groups[0].exclude : undefined }}
                    />
                  )}
                </GitScrollArea>
              </div>

              <div className={styles.rightRecess}>
                {mode === 'worktree' && file ? (
                  <GitWorktreeDiffPane
                    key={file.path}
                    file={file}
                    directoryId={request.directoryId}
                    refreshKey={refreshKey}
                    viewType={effectiveView}
                    diffControls={diffToggle}
                    onClose={() => setFile(undefined)}
                  />
                ) : mode === 'history' && activeCommit ? (
                  <GitCommitDiffPane
                    directoryId={request.directoryId}
                    commit={activeCommit}
                    data={commitFiles.data}
                    error={commitFiles.error}
                    onRetry={commitFiles.retry}
                    fileIndex={commitFiles.fileIndex}
                    counts={commitFiles.counts}
                    viewType={effectiveView}
                    diffControls={diffToggle}
                    onSelectFile={commitFiles.selectFile}
                    onCopyHash={panel.copyBranch}
                    onClose={() => setCommit(undefined)}
                    onCount={commitFiles.recordLines}
                  />
                ) : mode === 'worktree' && dirtyCount > 0 && !filesLoaded ? (
                  <div className="p-4"><ContentSkeleton rows={8} label={t('正在读取文件差异…')} /></div>
                ) : (
                  <div className={styles.emptyState}>
                    <FileCode2 aria-hidden="true" size={20} className="opacity-60" />
                    <p>{mode === 'worktree' ? t('当前工作区无未提交变更') : t('选择提交以预览代码差异')}</p>
                    {notice && <span role="status" className={styles.toast}>{notice}</span>}
                  </div>
                )}
              </div>
            </div>

            {notice && (file || activeCommit) && (
              <div role="status" aria-live="polite" className={styles.toast}>{notice}</div>
            )}

            <GitIslandCommitBar
              request={request}
              panel={panel}
              stagedCount={stagedPaths.length}
              totalCount={workFiles.length}
            />
          </>
        ) : (
          <EmptyPanel variant="inline" surface="outline" className="m-3" icon={<FolderGit2 size={16} />}
            title={t('无法打开本地 Git 仓库')}
            body={snapshot?.issue || panel.dataError || t('请检查本机目录是否可用，或返回项目目录重新绑定。')}
            action={<Button size="sm" variant="outline" className="rounded-full" onClick={options.onBind}>{t('返回项目目录')}</Button>} />
        )}
      </LoadingSwap>
    </div>
  )
}
