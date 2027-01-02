import { ScrollArea } from '@/components/ui/scroll-area'
import { ContentSkeleton } from '@/components/ui/content-skeleton'
import { t } from '@/lib/i18n'
import { Popover } from '@heroui/react/popover'
import { ArrowLeft, ArrowRight, Copy, FileCode2, GitCommitHorizontal, Info, PanelRightClose, X } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import type { Layout } from 'react-resizable-panels'
import { GitOps, type GitCommit, type GitCommitFiles } from '@/lib/mygo-git'
import { readableError } from '@/lib/utils'
import { displayDate } from '@/lib/workspace-data'
import { Button } from '@/components/ui/button'
import { ErrorLine } from '@/components/ui/form-parts'
import { ResizablePanel, ResizablePanelGroup } from '@/components/ui/resizable'
import { OverflowTip, Tip } from '@/components/ui/tip'
import { GitColumnHandle } from './git-column-handle'
import { GitFileList, GitFilePicker, type GitLineCount } from './git-commit-files'
import { GitFileDiff } from './git-file-diff'

export function GitCommitDetails({ directoryId, commit, branchLabel, onClose, onCopyHash, filesLayout, onFilesLayoutChange }: {
  directoryId: number
  commit: GitCommit
  branchLabel: string
  onClose: () => void
  onCopyHash?: (hash: string) => void
  filesLayout?: Layout
  onFilesLayoutChange: (layout: Layout) => void
}) {
  const [data, setData] = useState<GitCommitFiles>()
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [index, selectFile] = useState(0)
  // Only count patches the user has opened. Do not fetch every file in a large commit.
  const [counts, setCounts] = useState<Record<number, GitLineCount>>({})
  const recordLines = useCallback((count: GitLineCount) => {
    setCounts(current => ({ ...current, [index]: count }))
  }, [index])
  const hash = commit.fullHash
  const files = data?.files ?? []
  const file = files[index]

  useEffect(() => {
    let active = true
    setError('')
    GitOps.gitCommitFiles(directoryId, hash).then(result => {
      if (active) setData(result)
    }).catch(error => {
      if (active) setError(readableError(error))
    })
    return () => { active = false }
  }, [directoryId, hash, attempt])

  const summary = onCopyHash && (
    <header className="flex min-w-0 shrink-0 items-center gap-1.5 border-b px-3 py-1 @min-[36rem]/git-details:block">
      <div className="flex shrink-0 items-center gap-1">
        <GitCommitHorizontal aria-hidden className="size-3.5 text-muted" />
        <Tip content={hash}><code className="text-(--git-highlight)">{commit.hash}</code></Tip>
        <Button size="icon-xs" variant="ghost" title={t('复制完整哈希')} onClick={() => onCopyHash(hash)}><Copy /></Button>
      </div>
      <OverflowTip as="h3" text={commit.subject} className="truncate font-medium">{commit.subject || t('无提交说明')}</OverflowTip>
    </header>
  )
  const pathHeader = file && onCopyHash && (
    <header className="flex shrink-0 items-center gap-2 border-b py-1 px-2.5">
      <div className="min-w-0 flex-1 @min-[36rem]/git-details:hidden">
        <GitFilePicker files={files} index={index} onSelect={selectFile} />
      </div>
      <FileCode2 aria-hidden className="hidden size-3.5 shrink-0 @min-[36rem]/git-details:block" />
      <OverflowTip as="code" className="hidden min-w-0 flex-1 truncate @min-[36rem]/git-details:block">{file.path}</OverflowTip>
      {data?.parent && <span className="hidden shrink-0 items-center gap-1.5 text-muted @min-[48rem]/git-details:flex">
        {commit.parents.includes(' ') ? t('第一父提交') : t('父提交')}
        <Tip content={data.parent}><code>{data.parent.slice(0, commit.hash.length)}</code></Tip>
        <ArrowRight size={12} aria-hidden /><code className="text-(--git-highlight)">{commit.hash}</code>
      </span>}
      <CommitInfo commit={commit} parent={data?.parent} />
      <Button size="icon-xs" variant="ghost" onClick={onClose} title={t('关闭提交差异')}><X /></Button>
    </header>
  )
  return (
    <div className="@container/git-details flex h-full min-h-0 min-w-0 flex-col text-xs">
      {summary && file ? <div className="@min-[36rem]/git-details:hidden">{summary}</div> :
      <header className="flex shrink-0 items-start gap-1.5 border-b bg-surface px-2 py-1.5">
        <Button type="button" size="icon-xs" variant="ghost" onClick={onClose}
          aria-label={t('返回提交列表')} title={t('返回提交列表')} className="@min-[44rem]/git-history:order-last">
          <ArrowLeft className="@min-[44rem]/git-history:hidden" />
          <PanelRightClose className="hidden @min-[44rem]/git-history:block" />
        </Button>
        <div className="min-w-0 flex-1">
          <OverflowTip as="h3" lines={2} text={commit.subject} className="line-clamp-2 text-sm font-medium wrap-anywhere">{commit.subject || t('无提交说明')}</OverflowTip>
          <div className="mt-0.5 flex min-w-0 items-baseline gap-2 text-muted-foreground">
            <Tip content={hash}><code className="shrink-0 font-mono text-muted-foreground">{commit.hash}</code></Tip>
            <OverflowTip className="truncate">{commit.author}</OverflowTip>
            <time className="shrink-0 tabular-nums" dateTime={commit.date}>{displayDate(commit.date)}</time>
            {branchLabel && <OverflowTip className="hidden truncate font-mono @min-[25rem]/git-details:block">{branchLabel}</OverflowTip>}
          </div>
        </div>
        <CommitInfo commit={commit} parent={data?.parent} />
      </header>}
      {error && (
        <ScrollArea scrollbarSize="thin" className="min-h-0 flex-1" viewportProps={{ size: 0, className: 'space-y-2 p-2' }}>
          <ErrorLine message={error} />
          <Button type="button" size="xs" variant="outline" onClick={() => setAttempt(value => value + 1)}>{t('重试')}</Button>
        </ScrollArea>
      )}
      {!data && !error && (
        <ContentSkeleton rows={3} label={t('正在读取改动文件…')} />
      )}
      {data && files.length === 0 && <p className="p-2 text-muted-foreground">{t('此提交没有文件改动')}</p>}
      {file && (
        <ResizablePanelGroup orientation="horizontal"
          defaultLayout={filesLayout}
          onLayoutChanged={(layout, { isUserInteraction }) => {
            if (isUserInteraction) onFilesLayoutChange(layout)
          }}
          className="min-h-0 flex-1 touch-auto! @max-[36rem]/git-details:[&>#git-changed-files]:hidden!">
          <ResizablePanel id="git-changed-files" defaultSize={summary ? '26.5%' : '36%'} minSize="8rem" style={{ overflow: 'hidden' }}>
            <div className="flex h-full min-h-0 flex-col">
              {summary}
              <GitFileList files={files} index={index} onSelect={selectFile} counts={onCopyHash ? counts : undefined} />
            </div>
          </ResizablePanel>
          <GitColumnHandle label={t('调整改动文件与差异宽度')} className="@max-[36rem]/git-details:hidden" />
          <ResizablePanel id="git-file-diff" minSize="14rem" className="flex min-h-0 min-w-0 flex-col touch-auto!"
            style={{ overflow: 'hidden' }}>
            {!pathHeader && <GitFilePicker files={files} index={index} onSelect={selectFile} />}
            <GitFileDiff key={index} directoryId={directoryId} hash={hash} index={index} path={file.path} header={pathHeader}
              onCount={onCopyHash ? recordLines : undefined} />
          </ResizablePanel>
        </ResizablePanelGroup>
      )}
    </div>
  )
}

function CommitInfo({ commit, parent }: { commit: GitCommit, parent?: string }) {
  return (
    <Popover>
      <Button type="button" size="icon-xs" variant="ghost" aria-label={t('查看提交信息')} title={t('查看提交信息')}>
        <Info aria-hidden="true" />
      </Button>
      <Popover.Content placement="top end" offset={6} className="w-80 max-w-[calc(100vw-1.5rem)]">
        <Popover.Dialog aria-label={t('提交信息')}>
          <ScrollArea scrollbarSize="thin" viewportProps={{ size: 0, className: 'max-h-[min(22rem,var(--available-height,22rem))] space-y-3 text-xs wrap-anywhere select-text' }}>
          <Popover.Heading className="text-sm">{commit.subject || t('无提交说明')}</Popover.Heading>
          {commit.body && <p className="whitespace-pre-wrap">{commit.body}</p>}
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1.5 border-t pt-2">
            <dt className="text-muted-foreground">{t('提交哈希')}</dt><dd className="font-mono">{commit.fullHash}</dd>
            <dt className="text-muted-foreground">{t('作者')}</dt><dd>{commit.author}</dd>
            <dt className="text-muted-foreground">{t('时间')}</dt><dd><time dateTime={commit.date}>{displayDate(commit.date, 'time')}</time></dd>
            {parent && (
              <>
                <dt className="text-muted-foreground">{commit.parents.includes(' ') ? t('对比第一父提交') : t('对比父提交')}</dt>
                <dd className="font-mono">{parent}</dd>
              </>
            )}
          </dl>
          </ScrollArea>
        </Popover.Dialog>
      </Popover.Content>
    </Popover>
  )
}
