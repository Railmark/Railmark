import { t } from '@/lib/i18n'
import { GitGraph } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'react'
import type { Layout } from 'react-resizable-panels'
import type { GitCommit, GitWorktreeFile } from '@/lib/mygo-git'
import { ResizablePanel, ResizablePanelGroup } from '@/components/ui/resizable'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { GitCommitDetails } from './git-commit-details'
import { CommitList, type GitCommitGroup } from './git-commits'
import { GitRowHandle } from './git-column-handle'
import { GitScrollArea } from './git-scroll-area'
import { GitWorktreeDiffPane, GitWorktreeFileList } from './git-worktree-changes'
import type { useGitPanel } from './use-git-panel'
import styles from './git-workspace.module.scss'

type Panel = ReturnType<typeof useGitPanel>

export function GitWorkspaceHistory({ directoryId, panel, dirtyCount }: {
  directoryId: number
  panel: Panel
  dirtyCount: number
}) {
  const conflict = !panel.branch && !!dirtyCount && !!(panel.status?.conflicted || panel.status?.inProgressOp)
  const [tab, setTab] = useState(conflict ? 'worktree' : 'history')
  const [range, setRange] = useState('all')
  const worktree = !panel.branch && tab === 'worktree'
  const comparison = panel.groups.length > 1 ? panel.groups[0] : undefined
  const current = panel.groups.at(-1)!
  const label = panel.branch ? t('所选分支') : t('当前分支')
  const base = panel.mergeTarget?.remote && panel.mergeTarget.name === 'origin/' + panel.base
    ? panel.mergeTarget.name : panel.base
  const selected = range === 'extra' && comparison ? comparison : current
  useLayoutEffect(() => {
    if (conflict) setTab('worktree')
  }, [conflict])

  return <>
    <div className={styles.tabsBar}>
      <Tabs variant="secondary" value={tab} onValueChange={setTab}>
        <TabsList aria-label={t('提交与工作区视图')} className={styles.tabs}>
          <TabsTrigger value="history"><GitGraph size={14} aria-hidden />{t('提交历史')}</TabsTrigger>
          {!panel.branch && (
            <TabsTrigger value="worktree">{t('未提交改动')}
              <span className={dirtyCount ? 'text-warning-soft-foreground' : 'text-muted'}>{dirtyCount}</span>
            </TabsTrigger>
          )}
        </TabsList>
      </Tabs>
      {comparison && !worktree && (
        <div className={styles.range}>
          {comparison.commits && <span className="truncate" title={comparison.title}>
            {t('比')} {base} {t('多')} {comparison.commits.length}{comparison.more ? '+' : ''} {t('个提交')}
          </span>}
          <Select aria-label={t('提交范围')} value={range} onValueChange={setRange}>
            <SelectTrigger className={styles.selector}>
              <SelectValue className="text-xs">{range === 'extra' ? t('相对基准') : label}</SelectValue>
            </SelectTrigger>
            <SelectContent align="end" className="w-44">
              <SelectItem value="all" textValue={label}>{label}</SelectItem>
              <SelectItem value="extra" textValue={t('相对基准')}>{t('相对基准')}</SelectItem>
            </SelectContent>
          </Select>
        </div>
      )}
    </div>
    <HistoryRows key={worktree ? `worktree:${panel.refreshKey}` : `${range}:${selected.head}:${selected.exclude}`}
      panel={panel} directoryId={directoryId} group={selected} worktree={worktree}
      head={current.head} base={base} baseHash={comparison?.exclude} />
  </>
}

function HistoryRows({ panel, directoryId, group, worktree, head, base, baseHash }: {
  panel: Panel
  directoryId: number
  group: GitCommitGroup
  worktree: boolean
  head?: string
  base: string
  baseHash?: string
}) {
  const [commit, setCommit] = useState<GitCommit | undefined>(worktree ? undefined : group.commits?.[0])
  const [file, setFile] = useState<GitWorktreeFile>()
  const [layout, setLayout] = useState<Layout>()
  const [filesLayout, setFilesLayout] = useState<Layout>()
  const focusDetails = useRef(false)
  const details = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const hasDetail = Boolean(commit || file)
  const { historyViewport, branchLabel, refreshKey } = panel

  function select(item: GitCommit | GitWorktreeFile, button: HTMLButtonElement, keyboard: boolean) {
    trigger.current = button
    focusDetails.current = keyboard
    if ('fullHash' in item) setCommit(item)
    else setFile(item)
    if (keyboard && hasDetail) details.current?.focus({ preventScroll: true })
  }
  function close() {
    const list = historyViewport.current
    const button = trigger.current ?? list?.querySelector<HTMLButtonElement>('button[aria-pressed=true]')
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
    <div className="@container/git-history min-h-0 flex-1" onKeyDown={event => {
      if (!hasDetail || event.key !== 'Escape' || event.defaultPrevented || event.nativeEvent.isComposing ||
          !(event.target instanceof Node) || !event.currentTarget.contains(event.target)) return
      event.stopPropagation()
      close()
    }}>
      <ResizablePanelGroup orientation="vertical" defaultLayout={hasDetail ? layout : undefined}
        onLayoutChanged={(layout, { isUserInteraction }) => { if (isUserInteraction && hasDetail) setLayout(layout) }}>
        <ResizablePanel id="project-git-log" defaultSize={hasDetail ? (!worktree && (group.commits?.length ?? 0) <= 4 ? '32%' : '38%') : '100%'} minSize="18%" style={{ overflow: 'hidden' }}>
          <GitScrollArea viewportProps={{ ref: historyViewport, tabIndex: -1, size: 6 }} className="h-full">
            {worktree ?
              <GitWorktreeFileList directoryId={directoryId} refreshKey={refreshKey} selectedPath={file?.path} onSelect={select} /> :
              <CommitList directoryId={directoryId} group={group} selectedHash={commit?.fullHash} onSelect={select}
                graph={{ branch: branchLabel, head, remote: panel.branch?.remote, base, baseHash }} />}
          </GitScrollArea>
        </ResizablePanel>
        {hasDetail && <>
          <GitRowHandle label={t('调整差异预览高度')} />
          <ResizablePanel id="project-git-preview" minSize="9rem" style={{ overflow: 'hidden' }}>
            <div ref={details} role="region" aria-label={file ? t('工作区文件差异') : t('选中提交的详情')} tabIndex={-1}
              className={styles.diffWell}>
              {file ? <GitWorktreeDiffPane key={file.path} file={file} directoryId={directoryId} refreshKey={refreshKey} onClose={close} /> :
                commit && <GitCommitDetails key={commit.fullHash} commit={commit} directoryId={directoryId} branchLabel={branchLabel}
                  onClose={close} onCopyHash={panel.copyBranch} filesLayout={filesLayout} onFilesLayoutChange={setFilesLayout} />}
            </div>
          </ResizablePanel>
        </>}
      </ResizablePanelGroup>
    </div>
  )
}
