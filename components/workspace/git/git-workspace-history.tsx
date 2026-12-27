import { t } from '@/lib/i18n'
import { FileCode2, GitGraph } from 'lucide-react'
import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import type { Layout } from 'react-resizable-panels'
import type { GitCommit, GitWorktreeFile } from '@/lib/mygo-git'
import type { GitRequest } from '@/lib/types'
import { Button } from '@/components/ui/button'
import { ResizablePanel, ResizablePanelGroup } from '@/components/ui/resizable'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { GitRowHandle } from './git-column-handle'
import { GitCommitPod } from './git-commit-pod'
import { CommitList, type GitCommitGroup } from './git-commits'
import { useIndexActions } from './git-index-actions'
import { GitCommitDiffPane, useCommitFiles } from './git-inline-commit-files'
import { GitScrollArea } from './git-scroll-area'
import { GitWorktreeDiffPane, GitWorktreeFileList } from './git-worktree-changes'
import type { useGitPanel } from './use-git-panel'
import styles from './git-workspace.module.scss'

type Panel = ReturnType<typeof useGitPanel>

export function GitWorkspaceHistory({ request, directoryId, panel, dirtyCount }: {
  request: GitRequest
  directoryId: number
  panel: Panel
  dirtyCount: number
}) {
  const conflict = !panel.branch && !!dirtyCount && !!(panel.status?.conflicted || panel.status?.inProgressOp)
  const [tab, setTab] = useState(conflict ? 'worktree' : 'history')
  const [verticalLayout, setVerticalLayout] = useState<Layout>()
  const [range, setRange] = useState('all')
  const [workFiles, setWorkFiles] = useState<GitWorktreeFile[]>([])
  const [checkedPaths, setCheckedPaths] = useState<string[]>([])
  const worktree = !panel.branch && tab === 'worktree'
  const comparison = panel.groups.length > 1 ? panel.groups[0] : undefined
  const current = panel.groups.at(-1)!
  const label = panel.branch ? t('所选分支') : t('当前分支')
  const base = panel.mergeTarget?.remote && panel.mergeTarget.name === 'origin/' + panel.base
    ? panel.mergeTarget.name : panel.base
  const selected = range === 'extra' && comparison ? comparison : current
  const indexActions = useIndexActions()

  useLayoutEffect(() => {
    if (conflict) setTab('worktree')
  }, [conflict])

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

  return (
    <HistoryStage
      key={worktree ? 'worktree' : `${range}:${selected.head}:${selected.exclude}`}
      verticalLayout={verticalLayout}
      setVerticalLayout={setVerticalLayout}
      request={request}
      panel={panel}
      directoryId={directoryId}
      group={selected}
      worktree={worktree}
      tab={tab}
      onTabChange={setTab}
      range={range}
      onRangeChange={setRange}
      label={label}
      hasComparison={Boolean(comparison)}
      dirtyCount={dirtyCount}
      head={current.head}
      base={base}
      baseHash={comparison?.exclude}
      stagedCount={stagedPaths.length}
      totalWorkFiles={workFiles.length}
      bulkLabel={bulkLabel}
      bulkEnabled={bulkEnabled}
      stageDisabled={!indexActions || indexActions.disabled}
      onBulkStage={() => {
        if (!indexActions || indexActions.disabled) return
        if (pickedAdd.length > 0) indexActions.change(pickedAdd, false)
        else if (pickedRemove.length > 0) indexActions.change(pickedRemove, true)
        else if (canStageAll) indexActions.change(unstagedPaths, false)
        else if (canUnstageAll) indexActions.change(stagedPaths, true)
      }}
      onWorkFilesLoaded={setWorkFiles}
      onSelectionChange={setCheckedPaths}
    />
  )
}

function HistoryStage({
  verticalLayout, setVerticalLayout,
  request, panel, directoryId, group, worktree, tab, onTabChange, range, onRangeChange,
  label, hasComparison, dirtyCount, head, base, baseHash,
  stagedCount, totalWorkFiles, bulkLabel, bulkEnabled, stageDisabled, onBulkStage, onWorkFilesLoaded, onSelectionChange,
}: {
  request: GitRequest
  panel: Panel
  directoryId: number
  verticalLayout?: Layout
  setVerticalLayout: (next: Layout) => void
  group: GitCommitGroup
  worktree: boolean
  tab: string
  onTabChange: (next: string) => void
  range: string
  onRangeChange: (next: string) => void
  label: string
  hasComparison: boolean
  dirtyCount: number
  head?: string
  base: string
  baseHash?: string
  stagedCount: number
  totalWorkFiles: number
  bulkLabel: string
  bulkEnabled: boolean
  stageDisabled: boolean
  onBulkStage: () => void
  onWorkFilesLoaded: (files: GitWorktreeFile[]) => void
  onSelectionChange: (paths: string[]) => void
}) {
  const [commit, setCommit] = useState<GitCommit | undefined>(worktree ? undefined : group.commits?.[0])
  const [file, setFile] = useState<GitWorktreeFile>()
  const containerRef = useRef<HTMLDivElement>(null)
  const focusDetails = useRef(false)
  const details = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const commitFiles = useCommitFiles(directoryId, !worktree ? commit?.fullHash : undefined)
  const hasDetail = Boolean(commit || file)
  const { historyViewport, branchLabel, refreshKey } = panel

  const handleFilesLoaded = useCallback((files: GitWorktreeFile[]) => {
    onWorkFilesLoaded(files)
    const wide = (containerRef.current?.clientWidth ?? 0) >= 576
    setFile(prev => {
      if (prev) return files.find(f => f.path === prev.path)
      return wide ? files[0] : undefined
    })
  }, [onWorkFilesLoaded])

  function select(item: GitCommit | GitWorktreeFile, button: HTMLButtonElement, keyboard: boolean) {
    trigger.current = button
    focusDetails.current = keyboard
    if ('fullHash' in item) setCommit(item)
    else setFile(item)
    if (keyboard && hasDetail) details.current?.focus({ preventScroll: true })
  }

  function close() {
    const list = historyViewport.current
    const button = trigger.current ?? list?.querySelector<HTMLButtonElement>('button[data-commit-row][aria-pressed=true], button[aria-pressed=true]')
    setCommit(undefined)
    setFile(undefined)
    if (button?.isConnected) button.focus()
    else list?.focus({ preventScroll: true })
  }

  useLayoutEffect(() => {
    if (hasDetail && focusDetails.current) details.current?.focus({ preventScroll: true })
    focusDetails.current = false
  }, [hasDetail])

  return (
    <div
      ref={containerRef}
      className={styles.masterDetail}
      onKeyDown={event => {
        if (!hasDetail || event.key !== 'Escape' || event.defaultPrevented || event.nativeEvent.isComposing ||
            !(event.target instanceof Node) || !event.currentTarget.contains(event.target)) return
        if (event.target instanceof Element && event.target.closest('[role="menu"], [role="dialog"], [role="listbox"], [data-slot="popover-content"]')) return
        event.stopPropagation()
        close()
      }}
    >
      <ResizablePanelGroup
        orientation="vertical"
        defaultLayout={verticalLayout}
        onLayoutChanged={(next, { isUserInteraction }) => { if (isUserInteraction) setVerticalLayout(next) }}
        className={styles.verticalGroup}
      >
        <ResizablePanel
          id="project-git-deck"
          defaultSize="21%"
          minSize="8.5rem"
          maxSize="65%"
          style={{ overflow: 'hidden' }}
        >
          <div className={styles.topDeck}>
            <div className={styles.midSubHeader}>
              <Tabs value={tab} onValueChange={onTabChange}>
                <TabsList aria-label={t('提交与工作区视图')} className={styles.tabs}>
                  <TabsTrigger value="history"><GitGraph size={13} aria-hidden />{t('提交历史')}</TabsTrigger>
                  {!panel.branch && (
                    <TabsTrigger value="worktree">{t('未提交改动')}
                      <span className={dirtyCount ? 'font-mono text-warning-soft-foreground' : 'font-mono text-muted'}>{dirtyCount}</span>
                    </TabsTrigger>
                  )}
                </TabsList>
              </Tabs>
              {!worktree && hasComparison ? (
                <Select aria-label={t('提交范围')} value={range} onValueChange={onRangeChange}>
                  <SelectTrigger className={styles.rangeSelect}>
                    <SelectValue className="text-xs">{range === 'extra' ? t('相对基准') : label}</SelectValue>
                  </SelectTrigger>
                  <SelectContent align="end" className="w-36">
                    <SelectItem value="all" textValue={label}>{label}</SelectItem>
                    <SelectItem value="extra" textValue={t('相对基准')}>{t('相对基准')}</SelectItem>
                  </SelectContent>
                </Select>
              ) : worktree ? (
                <Button type="button" size="xs" variant="outline" className="h-6.5 shrink-0 rounded-full px-2.5 text-[11px]"
                  disabled={stageDisabled || !bulkEnabled} onClick={onBulkStage}>
                  {bulkLabel}
                </Button>
              ) : null}
            </div>

            {worktree ? (
              <div className={styles.worktreeDeck}>
                <GitScrollArea viewportProps={{ ref: historyViewport, tabIndex: -1, size: 6 }} className={styles.worktreeDeckScroll}>
                  <GitWorktreeFileList directoryId={directoryId} refreshKey={refreshKey} selectedPath={file?.path}
                    hideBar onFilesLoaded={handleFilesLoaded} onSelectionChange={onSelectionChange} onSelect={select} />
                </GitScrollArea>
                {!panel.branch && (
                  <GitCommitPod request={request} panel={panel} stagedCount={stagedCount} totalCount={totalWorkFiles} />
                )}
              </div>
            ) : (
              <GitScrollArea viewportProps={{ ref: historyViewport, tabIndex: -1, size: 6 }} className={styles.commitDeckScroll}>
                <CommitList directoryId={directoryId} group={group} selectedHash={commit?.fullHash} compact onSelect={select}
                  graph={{ branch: branchLabel, head, remote: panel.branch?.remote, base, baseHash }} />
              </GitScrollArea>
            )}
          </div>
        </ResizablePanel>

        <GitRowHandle label={t('调整提交区与差异区高度')} />

        <ResizablePanel
          id="project-git-diff"
          defaultSize="79%"
          minSize="10rem"
          style={{ overflow: 'hidden' }}
        >
          {hasDetail ? (
            <div ref={details} role="region" aria-label={file ? t('工作区文件差异') : t('选中提交的详情')} tabIndex={-1}
              className={styles.diffStage}>
              {file ? (
                <GitWorktreeDiffPane key={file.path} file={file} directoryId={directoryId} refreshKey={refreshKey} onClose={close} />
              ) : commit ? (
                <GitCommitDiffPane
                  directoryId={directoryId}
                  commit={commit}
                  data={commitFiles.data}
                  error={commitFiles.error}
                  onRetry={commitFiles.retry}
                  fileIndex={commitFiles.fileIndex}
                  counts={commitFiles.counts}
                  onSelectFile={commitFiles.selectFile}
                  onCopyHash={panel.copyBranch}
                  onClose={close}
                  onCount={commitFiles.recordLines}
                />
              ) : null}
            </div>
          ) : (
            <div className={styles.diffStageEmpty}>
              <FileCode2 aria-hidden="true" className="size-5 text-muted/60" />
              <p className="font-medium text-foreground/80">{t('选择提交或文件以预览差异')}</p>
              <p className="text-[11px] text-muted">{t('按 Esc 可收起预览，右侧舞台保持恒定尺寸')}</p>
            </div>
          )}
        </ResizablePanel>
      </ResizablePanelGroup>
    </div>
  )
}
