import { ContentSkeleton } from '@/components/ui/content-skeleton'
import type React from 'react'
import { t } from '@/lib/i18n'
import { Chip } from '@heroui/react/chip'
import { ArrowLeft, CheckCircle2, PanelRightClose } from 'lucide-react'
import { lazy, Suspense, useEffect, useState } from 'react'
import type { GitFilePatch, GitWorktreeFile } from '@/lib/mygo-git'
import { GitOps } from '@/lib/mygo-git'
import { readableError } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { ErrorLine } from '@/components/ui/form-parts'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { OverflowTip } from '@/components/ui/tip'
import { EmptyPanel } from '../shared/empty-panel'
import { useFileSelection } from './git-index-actions'
import { GitScrollArea } from './git-scroll-area'

const GitPatchView = lazy(() => import('./git-patch-view'))

function worktreeStatusMeta(file: GitWorktreeFile): { code: string, label: string, color: 'success' | 'warning' | 'danger' | 'accent' | 'default' } {
  if (file.conflicted) return { code: '!', label: t('冲突'), color: 'danger' }
  if (file.untracked) return { code: '?', label: t('未跟踪'), color: 'accent' }
  const code = file.worktreeStatus || file.indexStatus || 'M'
  if (code === 'A') return { code: 'A', label: t('新增'), color: 'success' }
  if (code === 'D') return { code: 'D', label: t('删除'), color: 'danger' }
  if (code === 'M') return { code: 'M', label: t('修改'), color: 'warning' }
  return { code, label: t('改动'), color: 'default' }
}

function fileName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1)
}

export function GitWorktreeFileList({ directoryId, refreshKey, selectedPath, hideBar, onFilesLoaded, onSelectionChange, onSelect }: {
  directoryId: number
  refreshKey: number
  selectedPath?: string
  hideBar?: boolean
  onFilesLoaded?: (files: GitWorktreeFile[]) => void
  onSelectionChange?: (paths: string[]) => void
  onSelect: (file: GitWorktreeFile, button: HTMLButtonElement, keyboard: boolean) => void
}) {
  const [files, setFiles] = useState<GitWorktreeFile[]>()
  const selection = useFileSelection(files)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    onSelectionChange?.(selection.selected)
  }, [selection.selected, onSelectionChange])

  useEffect(() => {
    let active = true
    setError('')
    setFiles(undefined)
    GitOps.worktreeFiles(directoryId).then(items => {
      if (!active)return
      // A staged deletion followed by a new untracked file has two porcelain records at one path.
      const grouped=new Map<string,GitWorktreeFile>()
      for(const item of items){
        const prior=grouped.get(item.path)
        grouped.set(item.path,prior?{...item,indexStatus:prior.indexStatus||item.indexStatus,
          worktreeStatus:prior.worktreeStatus||item.worktreeStatus,untracked:prior.untracked||item.untracked}:item)
      }
      const list = [...grouped.values()]
      setFiles(list)
      onFilesLoaded?.(list)
    }).catch(problem => {
      if (active) setError(readableError(problem))
    })
    return () => { active = false }
  }, [directoryId, refreshKey, attempt])

  if (error) {
    return (
      <div className="space-y-2 p-2.5">
        <ErrorLine message={error} />
        <Button type="button" size="xs" variant="outline" onClick={() => setAttempt(v => v + 1)}>{t('重试')}</Button>
      </div>
    )
  }
  if (!files) {
    return (
      <ContentSkeleton rows={3} label={t('正在读取工作区改动…')} />
    )
  }
  if (!files.length) {
    return (
      <div className="flex h-full min-h-40 items-center justify-center p-4">
        <EmptyPanel variant="inline" icon={<CheckCircle2 size={16} />}
          title={t('无未提交变更')} body={t('当前工作区无未提交或未跟踪的变更')} />
      </div>
    )
  }

  return (
    <>{!hideBar && selection.bar}<ul className="divide-y divide-border/60 px-1.5 py-1">
      {files.map(file => {
        const meta = worktreeStatusMeta(file)
        const selected = selectedPath === file.path
        const folder = file.path.includes('/') ? file.path.slice(0, file.path.lastIndexOf('/')) : ''
        return (
          <li key={file.path} className="flex min-w-0 items-center gap-1 py-0.5">{selection.checkbox(file.path)}
            <Button type="button" size="sm" variant={selected ? 'secondary' : 'ghost'}
              className="h-auto min-h-9 min-w-0 flex-1 justify-start gap-2 px-2 py-1 text-start text-xs"
              aria-pressed={selected} aria-label={`${meta.label} ${file.path}`} title={`${meta.label} · ${file.path}`}
              onClick={event => onSelect(file, event.currentTarget, event.detail === 0)}>
              <Chip size="sm" variant="soft" color={meta.color} aria-hidden="true">{meta.code}</Chip>
              <span className="min-w-0 flex-1 font-mono">
                <span className="block truncate font-medium">{fileName(file.path)}</span>
                {folder && <span className="block truncate text-[11px] font-normal text-muted-foreground">{folder}</span>}
              </span>
              {file.indexStatus && file.worktreeStatus && (
                <span className="shrink-0 text-[11px] text-muted-foreground">{t('暂存+工作区')}</span>
              )}
              {file.indexStatus && !file.worktreeStatus && (
                <span className="shrink-0 text-[11px] text-muted-foreground">{t('已暂存')}</span>
              )}
            </Button>{selection.tools(file)}
          </li>
        )
      })}
    </ul></>
  )
}

export function GitWorktreeDiffPane({ directoryId, file, refreshKey, viewType = 'unified', diffControls, onClose }: {
  directoryId: number
  file: GitWorktreeFile
  refreshKey: number
  viewType?: 'split' | 'unified'
  diffControls?: React.ReactNode
  onClose: () => void
}) {
  const hasBoth = Boolean(file.indexStatus && (file.worktreeStatus || file.untracked))
  const defaultStaged = Boolean(file.indexStatus && !file.worktreeStatus && !file.untracked)
  const [stagedTab, setStagedTab] = useState<'worktree' | 'staged'>(defaultStaged ? 'staged' : 'worktree')
  const staged = hasBoth ? stagedTab === 'staged' : defaultStaged
  const [data, setData] = useState<GitFilePatch>()
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const meta = worktreeStatusMeta(file)

  useEffect(() => {
    setStagedTab(defaultStaged ? 'staged' : 'worktree')
  }, [file.path, defaultStaged])

  useEffect(() => {
    let active = true
    setError('')
    setData(undefined)
    GitOps.worktreeFilePatch(directoryId, file.path, !staged && file.untracked, staged).then(result => {
      if (active) setData(result)
    }).catch(problem => {
      if (active) setError(readableError(problem))
    })
    return () => { active = false }
  }, [directoryId, file.path, file.untracked, staged, refreshKey, attempt])

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-col text-xs">
      <header className="flex shrink-0 items-center justify-between gap-2 border-b bg-surface px-2 py-1.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <Button type="button" size="icon-xs" variant="ghost" onClick={onClose}
            aria-label={t('返回未提交改动列表')} title={t('返回列表')} className="@min-[44rem]/git-history:hidden">
            <ArrowLeft aria-hidden="true" />
          </Button>
          <Chip size="sm" variant="soft" color={meta.color}>{meta.label}</Chip>
          <OverflowTip as="h3" className="min-w-0 truncate font-mono text-xs font-medium">{file.path}</OverflowTip>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {diffControls}
          {hasBoth && (
            <Tabs value={stagedTab} onValueChange={v => setStagedTab(v as 'worktree' | 'staged')}>
              <TabsList aria-label={t('差异范围')}>
                <TabsTrigger value="worktree">{t('工作区')}</TabsTrigger>
                <TabsTrigger value="staged">{t('已暂存')}</TabsTrigger>
              </TabsList>
            </Tabs>
          )}
          <Button type="button" size="icon-xs" variant="ghost" onClick={onClose}
            aria-label={t('关闭差异预览')} title={t('关闭差异预览')} className="hidden @min-[44rem]/git-history:inline-flex">
            <PanelRightClose aria-hidden="true" />
          </Button>
        </div>
      </header>
      <GitScrollArea horizontal className="flex-1 select-text"
        viewportProps={{ tabIndex: 0, role: 'region', 'aria-label': t('工作区文件差异') }}>
        {error && (
          <div className="space-y-2 p-2">
            <ErrorLine message={error} />
            <Button type="button" size="xs" variant="outline" onClick={() => setAttempt(v => v + 1)}>{t('重试')}</Button>
          </div>
        )}
        {!data && !error && (
          <ContentSkeleton rows={8} label={t('正在读取工作区差异…')} />
        )}
        {data?.issue && <p className="p-2 text-muted-foreground">{data.issue}</p>}
        {data && !data.issue && (
          data.patch ? (
            <Suspense fallback={<ContentSkeleton rows={8} label={t('正在渲染差异…')} />}>
              <GitPatchView patch={data.patch} viewType={viewType} />
            </Suspense>
          ) : <p className="p-2 text-muted-foreground">{t('此文件当前范围没有文本差异')}</p>
        )}
      </GitScrollArea>
    </div>
  )
}
