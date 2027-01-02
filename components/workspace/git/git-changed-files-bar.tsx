'use client'

import { t } from '@/lib/i18n'
import { Popover } from '@heroui/react/popover'
import { Check, ChevronDown, ChevronLeft, ChevronRight, Search } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { GitCommitFiles } from '@/lib/mygo-git'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Tip } from '@/components/ui/tip'
import type { GitLineCount } from './git-commit-files'
import styles from './git-workspace.module.scss'

type ChangedFile = GitCommitFiles['files'][number]

const statusLabel: Record<string, string> = {
  get A() { return t('新增') }, get D() { return t('删除') }, get M() { return t('修改') },
  get R() { return t('重命名') }, get C() { return t('复制') }, get T() { return t('类型变化') },
}
const statusTone: Record<string, string> = {
  A: 'text-success-soft-foreground',
  D: 'text-danger-soft-foreground',
  M: 'text-warning-soft-foreground',
  R: 'text-accent-soft-foreground',
}

function fullPath({ oldPath, path }: ChangedFile): string {
  return oldPath ? `${oldPath} → ${path}` : path
}

function fileName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1)
}

function folderOf(path: string): string {
  const sep = path.lastIndexOf('/')
  return sep >= 0 ? path.slice(0, sep) : ''
}

function FileChanges({ count }: { count: GitLineCount }) {
  return (
    <span className="inline-flex shrink-0 gap-1 font-mono text-[10.5px]">
      <span className="text-success-soft-foreground">+{count.added}</span>
      <span className="text-danger-soft-foreground">−{count.deleted}</span>
    </span>
  )
}

export function GitChangedFilesBar({ files, fileIndex, counts, onSelectFile }: {
  files: ChangedFile[]
  fileIndex: number
  counts: Record<number, GitLineCount>
  onSelectFile: (index: number) => void
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [fade, setFade] = useState<{ left: boolean; right: boolean }>({ left: false, right: false })
  const stripRef = useRef<HTMLDivElement>(null)

  const byName = Map.groupBy(files, file => fileName(file.path))
  const total = files.length > 0 && files.every((_, i) => counts[i])
    ? Object.values(counts).reduce((a, b) => ({ added: a.added + b.added, deleted: a.deleted + b.deleted }), { added: 0, deleted: 0 })
    : undefined

  const measureFade = useCallback(() => {
    const el = stripRef.current
    if (!el) return
    const left = el.scrollLeft > 2
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 2
    setFade(prev => (prev.left === left && prev.right === right ? prev : { left, right }))
  }, [])

  useEffect(() => {
    const el = stripRef.current
    if (!el) return
    measureFade()
    const observer = new ResizeObserver(measureFade)
    observer.observe(el)
    return () => observer.disconnect()
  }, [files.length, measureFade])

  useEffect(() => {
    const el = stripRef.current
    if (!el) return
    el.querySelector<HTMLElement>('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    measureFade()
  }, [fileIndex, files.length, measureFade])

  const q = query.trim().toLowerCase()
  const filtered = files
    .map((file, idx) => ({ file, idx }))
    .filter(({ file }) => !q || fullPath(file).toLowerCase().includes(q))
  const fadeState = fade.left && fade.right ? 'both' : fade.left ? 'left' : fade.right ? 'right' : 'none'
  const showStepper = files.length > 1 && (fade.left || fade.right || files.length > 4)

  return (
    <>
      <h4 className="m-0 flex shrink-0 items-center">
        <Popover isOpen={open} onOpenChange={next => { setOpen(next); if (!next) setQuery('') }}>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            aria-label={t('浏览全部改动文件')}
            className={styles.filesSummaryBtn}
          >
            <span>{t('改动文件')}</span>
            <span className="tabular-nums">{files.length}</span>
            {total && <FileChanges count={total} />}
            <ChevronDown size={11.5} aria-hidden="true" className="opacity-70" />
          </Button>
          <Popover.Content placement="bottom start" offset={6} className="w-80 max-w-[calc(100vw-1.5rem)] p-2">
            <Popover.Dialog aria-label={t('浏览全部改动文件')} className="p-0 text-xs">
              <div className="mb-1.5 flex items-center gap-1.5 rounded-full border border-(--wb-border,var(--border-subtle)) bg-(--wb-well,var(--surface-lane)) px-2.5 h-7">
                <Search size={12} aria-hidden="true" className="shrink-0 text-muted" />
                <input
                  type="search"
                  value={query}
                  onChange={e => setQuery(e.target.value)}
                  aria-label={t('搜索改动文件…')}
                  placeholder={t('搜索改动文件…')}
                  className="w-0 flex-1 bg-transparent text-xs text-foreground outline-none placeholder:text-muted"
                />
              </div>
              <ScrollArea scrollbarSize="thin" viewportProps={{ size: 0, className: 'max-h-60' }}>
                {filtered.length === 0 ? (
                  <p className="px-2 py-3 text-center text-[11px] text-muted">{t('没有匹配的文件')}</p>
                ) : (
                  <ul className="space-y-0.5">
                    {filtered.map(({ file, idx }) => {
                      const active = idx === fileIndex
                      const folder = folderOf(file.path)
                      return (
                        <li key={file.path}>
                          <button
                            type="button"
                            aria-pressed={active}
                            className={cn(
                              'flex w-full items-center gap-1.5 rounded-lg px-2 py-1.5 text-start transition-colors',
                              active ? 'bg-(--board-selected) font-semibold text-foreground' : 'text-foreground hover:bg-(--surface-row-hover)',
                            )}
                            onClick={() => { onSelectFile(idx); setOpen(false); setQuery('') }}
                          >
                            <span aria-hidden="true" className={cn('w-3 shrink-0 text-center font-mono text-[10.5px] font-bold', statusTone[file.status] ?? 'text-muted')}>
                              {file.status}
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate font-mono text-[11.5px]">{fileName(file.path)}</span>
                              {folder && <span className="block truncate font-mono text-[10.5px] font-normal text-muted">{folder}</span>}
                            </span>
                            {counts[idx] && <FileChanges count={counts[idx]} />}
                            {active && <Check size={12.5} aria-hidden="true" className="shrink-0 text-(--git-highlight)" />}
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                )}
              </ScrollArea>
            </Popover.Dialog>
          </Popover.Content>
        </Popover>
      </h4>

      <div
        ref={stripRef}
        data-git-file-strip
        data-fade={fadeState}
        onScroll={measureFade}
        className={styles.filePillStrip}
      >
        {files.map((file, idx) => {
          const active = idx === fileIndex
          const folder = folderOf(file.path)
          const showFolder = (byName.get(fileName(file.path))?.length ?? 0) > 1
          return (
            <Tip key={file.path} content={`${statusLabel[file.status] ?? t('改动')} · ${fullPath(file)}`}>
              <button
                type="button"
                aria-pressed={active}
                aria-label={`${statusLabel[file.status] ?? t('改动')} ${fullPath(file)}`}
                className={cn(styles.filePill, active && styles.filePillActive)}
                onClick={() => onSelectFile(idx)}
              >
                <span aria-hidden="true" className={cn('font-mono text-[10px] font-bold', statusTone[file.status] ?? 'text-muted')}>
                  {file.status}
                </span>
                <span className={styles.filePillName}>{fileName(file.path)}</span>
                {showFolder && folder && <span aria-hidden="true" className={styles.filePillFolder}>{folder}</span>}
                {counts[idx] && <FileChanges count={counts[idx]} />}
              </button>
            </Tip>
          )
        })}
      </div>

      {showStepper && (
        <div className={styles.fileStepper} role="group" aria-label={t('改动文件')}>
          <Tip content={t('上一个文件')}>
            <button
              type="button"
              aria-label={t('上一个文件')}
              disabled={fileIndex <= 0}
              className={styles.fileStepperBtn}
              onClick={() => onSelectFile(Math.max(0, fileIndex - 1))}
            >
              <ChevronLeft size={12} aria-hidden="true" />
            </button>
          </Tip>
          <span className={styles.fileStepperCount}>{fileIndex + 1}/{files.length}</span>
          <Tip content={t('下一个文件')}>
            <button
              type="button"
              aria-label={t('下一个文件')}
              disabled={fileIndex >= files.length - 1}
              className={styles.fileStepperBtn}
              onClick={() => onSelectFile(Math.min(files.length - 1, fileIndex + 1))}
            >
              <ChevronRight size={12} aria-hidden="true" />
            </button>
          </Tip>
        </div>
      )}
    </>
  )
}
