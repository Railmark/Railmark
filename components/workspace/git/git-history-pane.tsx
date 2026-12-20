import { t } from '../../../lib/i18n'
import { type ReactNode, type RefObject, useLayoutEffect, useRef, useState } from 'react'
import type { Layout } from 'react-resizable-panels'
import type { GitCommit, GitWorktreeFile } from '../../../lib/mygo-git'
import { cn } from '../../../lib/utils'
import { ResizablePanel, ResizablePanelGroup } from '../../ui/resizable'
import { Tabs, TabsList, TabsTrigger } from '../../ui/tabs'
import { GitColumnHandle } from './git-column-handle'
import { GitCommitDetails } from './git-commit-details'
import { CommitList, type GitCommitGroup } from './git-commits'
import { GitScrollArea } from './git-scroll-area'
import { GitWorktreeDiffPane, GitWorktreeFileList } from './git-worktree-changes'

export function GitHistoryPane({
  directoryId, groups, branchLabel, dirtyCount, hasConflict, refreshKey, header, children, history,
  historyLayout, onHistoryLayoutChange, filesLayout, onFilesLayoutChange,
}: {
  directoryId: number
  groups: GitCommitGroup[]
  branchLabel: string
  dirtyCount: number
  hasConflict?: boolean
  refreshKey: number
  header: ReactNode
  children: ReactNode
  history: RefObject<HTMLDivElement | null>
  historyLayout?: Layout
  onHistoryLayoutChange: (layout: Layout) => void
  filesLayout?: Layout
  onFilesLayoutChange: (layout: Layout) => void
}) {
  const [tab, setTab] = useState<'commits' | 'worktree'>(hasConflict ? 'worktree' : 'commits')
  const [selection, select] = useState<{ commit: GitCommit, group: number }>()
  const [worktreeFile, selectWorktreeFile] = useState<GitWorktreeFile>()
  const details = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const moveToDetails = useRef(false)
  const activeTab = dirtyCount > 0 ? tab : 'commits'
  const selectedCommit = activeTab === 'commits' ? selection?.commit : undefined
  useLayoutEffect(()=>selectWorktreeFile(undefined),[refreshKey])
  const selectedFile = activeTab === 'worktree' ? worktreeFile : undefined
  const hasDetail = Boolean(selectedCommit || selectedFile)

  useLayoutEffect(() => {
    if (hasConflict && dirtyCount > 0) setTab('worktree')
  }, [hasConflict, dirtyCount])

  useLayoutEffect(() => {
    if (hasDetail && (moveToDetails.current || history.current?.getClientRects().length === 0)) {
      details.current?.focus({ preventScroll: true })
    }
    moveToDetails.current = false
    if (!hasDetail && trigger.current) {
      const target = trigger.current.isConnected ? trigger.current : history.current
      target?.focus({ preventScroll: true })
      trigger.current = null
    }
  }, [history, hasDetail])

  return (
    <div className="@container/git-history flex h-full min-h-0 min-w-0 flex-col"
      onKeyDown={event => {
        if (!hasDetail || event.key !== 'Escape' || event.defaultPrevented || event.nativeEvent.isComposing
          || !(event.target instanceof Node) || !event.currentTarget.contains(event.target)) return
        event.stopPropagation()
        if (activeTab === 'worktree') selectWorktreeFile(undefined)
        else select(undefined)
      }}>
      <div className="shrink-0">
        {header}
        {children}
      </div>
      <ResizablePanelGroup orientation="horizontal"
        defaultLayout={hasDetail ? historyLayout : undefined}
        onLayoutChanged={(layout, { isUserInteraction }) => {
          if (isUserInteraction && hasDetail) onHistoryLayoutChange(layout)
        }}
        className={cn(
          'min-h-0 flex-1 touch-auto!',
          hasDetail && '@max-[44rem]/git-history:[&>#git-commit-list]:hidden!',
        )}>
        <ResizablePanel id="git-commit-list" defaultSize="36%" minSize="12rem"
          className="flex min-h-0 min-w-0 flex-col" style={{ overflow: 'hidden' }}>
          {dirtyCount > 0 && (
            <div className="shrink-0 border-b bg-surface/60 px-2.5 py-1">
              <Tabs value={activeTab} className="w-fit" onValueChange={v => setTab(v as 'commits' | 'worktree')}>
                <TabsList aria-label={t('提交与工作区视图')} className="w-fit">
                  <TabsTrigger value="commits" className="shrink-0 whitespace-nowrap">{t('提交历史')}</TabsTrigger>
                  <TabsTrigger value="worktree" className="shrink-0 whitespace-nowrap">
                    {t('未提交改动')} <span className="ms-1 tabular-nums text-muted-foreground">{dirtyCount}</span>
                  </TabsTrigger>
                </TabsList>
              </Tabs>
            </div>
          )}
          <GitScrollArea viewportProps={{ ref: history, tabIndex: -1, className: '[scrollbar-width:none]!' }} className="flex-1">
            {activeTab === 'worktree' ? (
              <GitWorktreeFileList directoryId={directoryId} refreshKey={refreshKey} selectedPath={selectedFile?.path}
                onSelect={(file, button, keyboard) => {
                  trigger.current = button
                  moveToDetails.current = keyboard
                  selectWorktreeFile(file)
                }} />
            ) : groups.map((group, groupIndex) => (
              <CommitList key={`${groupIndex}:${group.head ?? ""}:${group.exclude ?? ""}`} directoryId={directoryId} group={group}
                selectedHash={selection?.group === groupIndex ? selectedCommit?.fullHash : undefined}
                onSelect={(commit, button, keyboard) => {
                  trigger.current = button
                  moveToDetails.current = keyboard
                  select({ commit, group: groupIndex })
                }} />
            ))}
          </GitScrollArea>
        </ResizablePanel>
        {hasDetail && (
          <>
            <GitColumnHandle label={t('调整列表与详情宽度')} className="@max-[44rem]/git-history:hidden" />
            <ResizablePanel id="git-commit-detail" minSize="28rem" className="touch-auto!" style={{ overflow: 'hidden' }}>
              <div ref={details} tabIndex={-1} role="region" aria-label={selectedFile ? t('工作区文件差异') : t('选中提交的详情')}
                className="h-full min-h-0 min-w-0 bg-(--background-secondary) outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring">
                {selectedFile ? (
                  <GitWorktreeDiffPane key={selectedFile.path} directoryId={directoryId} file={selectedFile}
                    refreshKey={refreshKey} onClose={() => selectWorktreeFile(undefined)} />
                ) : selectedCommit && (
                  <GitCommitDetails key={selectedCommit.fullHash} directoryId={directoryId} commit={selectedCommit}
                    branchLabel={branchLabel} onClose={() => select(undefined)}
                    filesLayout={filesLayout} onFilesLayoutChange={onFilesLayoutChange} />
                )}
              </div>
            </ResizablePanel>
          </>
        )}
      </ResizablePanelGroup>
    </div>
  )
}
