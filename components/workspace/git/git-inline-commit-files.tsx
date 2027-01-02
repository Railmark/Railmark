'use client'

import { ContentSkeleton } from '@/components/ui/content-skeleton'
import { t } from '@/lib/i18n'
import { Popover } from '@heroui/react/popover'
import { ArrowRight, Copy, Info, X } from 'lucide-react'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { GitOps, type GitCommit, type GitCommitFiles } from '@/lib/mygo-git'
import { readableError } from '@/lib/utils'
import { displayDate } from '@/lib/workspace-data'
import { Button } from '@/components/ui/button'
import { ErrorLine } from '@/components/ui/form-parts'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Tip } from '@/components/ui/tip'
import { GitChangedFilesBar } from './git-changed-files-bar'
import type { GitLineCount } from './git-commit-files'
import { GitFileDiff } from './git-file-diff'
import styles from './git-workspace.module.scss'

export function useCommitFiles(directoryId: number, hash?: string) {
  const [state, setState] = useState<{
    key: string
    data?: GitCommitFiles
    error: string
    fileIndex: number
    counts: Record<number, GitLineCount>
  }>({ key: '', error: '', fileIndex: 0, counts: {} })
  const [attempt, setAttempt] = useState(0)
  const key = hash ? `${directoryId}:${hash}` : ''

  useEffect(() => {
    if (!hash) return
    let active = true
    GitOps.gitCommitFiles(directoryId, hash).then(result => {
      if (active) setState(prev => ({
        key, data: result, error: '',
        fileIndex: prev.key === key ? prev.fileIndex : 0,
        counts: prev.key === key ? prev.counts : {},
      }))
    }).catch(err => {
      if (active) setState(prev => ({
        key, data: undefined, error: readableError(err),
        fileIndex: prev.key === key ? prev.fileIndex : 0,
        counts: prev.key === key ? prev.counts : {},
      }))
    })
    return () => { active = false }
  }, [directoryId, hash, key, attempt])

  const matched = state.key === key
  const fileIndex = matched ? state.fileIndex : 0
  const selectFile = useCallback((next: number) => {
    setState(prev => ({ ...prev, key, fileIndex: next }))
  }, [key])
  const recordLines = useCallback((count: GitLineCount) => {
    setState(prev => {
      const idx = prev.key === key ? prev.fileIndex : 0
      const base = prev.key === key ? prev.counts : {}
      return { ...prev, key, counts: { ...base, [idx]: count } }
    })
  }, [key])
  const retry = useCallback(() => setAttempt(v => v + 1), [])

  return {
    data: matched ? state.data : undefined,
    error: matched ? state.error : '',
    fileIndex,
    counts: matched ? state.counts : {},
    selectFile,
    recordLines,
    retry,
  }
}

export function GitCommitDiffPane({
  directoryId, commit, data, error, onRetry, fileIndex, counts, viewType = 'unified', diffControls, onSelectFile, onCopyHash, onClose, onCount,
}: {
  directoryId: number
  commit: GitCommit
  data?: GitCommitFiles
  error: string
  onRetry: () => void
  fileIndex: number
  counts: Record<number, GitLineCount>
  viewType?: 'split' | 'unified'
  diffControls?: ReactNode
  onSelectFile: (index: number) => void
  onCopyHash: (hash: string) => void
  onClose: () => void
  onCount: (count: GitLineCount) => void
}) {
  const files = data?.files ?? []
  const activeFile = files[fileIndex]

  return (
    <div className="@container/git-details flex h-full min-h-0 min-w-0 flex-col text-xs">
      <header className={styles.diffBar}>
        <GitChangedFilesBar files={files} fileIndex={fileIndex} counts={counts} onSelectFile={onSelectFile} />

        <div className="flex shrink-0 items-center gap-1">
          {diffControls}
          <Tip content={commit.fullHash}><code className="font-mono text-[11px] text-(--git-highlight)">{commit.hash}</code></Tip>
          <Button type="button" size="icon-xs" variant="ghost" className="rounded-full"
            aria-label={t('复制完整哈希')} title={t('复制完整哈希')} onClick={() => onCopyHash(commit.fullHash)}>
            <Copy aria-hidden="true" className="size-3.5" />
          </Button>
          {data?.parent && (
            <span className="hidden shrink-0 items-center gap-1 ps-1 text-muted @min-[52rem]/git-details:flex">
              <span>{commit.parents.includes(' ') ? t('第一父提交') : t('父提交')}</span>
              <Tip content={data.parent}><code>{data.parent.slice(0, commit.hash.length)}</code></Tip>
              <ArrowRight size={11} aria-hidden="true" />
              <code className="text-(--git-highlight)">{commit.hash}</code>
            </span>
          )}
          <CommitInfoPopover commit={commit} parent={data?.parent} />
          <Button type="button" size="icon-xs" variant="ghost" className="rounded-full"
            aria-label={t('关闭提交差异')} title={t('关闭提交差异')} onClick={onClose}>
            <X aria-hidden="true" className="size-3.5" />
          </Button>
        </div>
      </header>

      {error ? (
        <ScrollArea scrollbarSize="thin" className="min-h-0 flex-1" viewportProps={{ size: 0, className: 'space-y-2 p-3' }}>
          <ErrorLine message={error} />
          <Button type="button" size="xs" variant="outline" className="rounded-full" onClick={onRetry}>{t('重试')}</Button>
        </ScrollArea>
      ) : !data ? (
        <div className="p-3"><ContentSkeleton rows={6} label={t('正在读取改动文件…')} /></div>
      ) : !activeFile ? (
        <p className="p-3 text-muted">{t('此提交没有文件改动')}</p>
      ) : (
        <GitFileDiff
          key={`${commit.fullHash}:${fileIndex}`}
          directoryId={directoryId}
          hash={commit.fullHash}
          index={fileIndex}
          path={activeFile.path}
          header={null}
          showContext
          viewType={viewType}
          onCount={onCount}
        />
      )}
    </div>
  )
}

function CommitInfoPopover({ commit, parent }: { commit: GitCommit, parent?: string }) {
  return (
    <Popover>
      <Button type="button" size="icon-xs" variant="ghost" className="rounded-full"
        aria-label={t('查看提交信息')} title={t('查看提交信息')}>
        <Info aria-hidden="true" className="size-3.5" />
      </Button>
      <Popover.Content placement="bottom end" offset={6} className="w-80 max-w-[calc(100vw-1.5rem)]">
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
