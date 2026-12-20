import { Chip } from '@heroui/react/chip'
import { ArrowLeft, PanelRightClose } from 'lucide-react'
import { lazy, Suspense, useEffect, useState } from 'react'
import type { GitFilePatch, GitWorktreeFile } from '../../../lib/mygo-git'
import { GitOps } from '../../../lib/mygo-git'
import { readableError } from '../../../lib/utils'
import { Button } from '../../ui/button'
import { ErrorLine } from '../../ui/form-parts'
import { Spinner } from '../../ui/spinner'
import { Tabs, TabsList, TabsTrigger } from '../../ui/tabs'
import { useFileSelection } from './git-index-actions'
import { GitScrollArea } from './git-scroll-area'

const GitPatchView = lazy(() => import('./git-patch-view'))

function worktreeStatusMeta(file: GitWorktreeFile): { code: string, label: string, color: 'success' | 'warning' | 'danger' | 'accent' | 'default' } {
  if (file.conflicted) return { code: '!', label: '冲突', color: 'danger' }
  if (file.untracked) return { code: '?', label: '未跟踪', color: 'accent' }
  const code = file.worktreeStatus || file.indexStatus || 'M'
  if (code === 'A') return { code: 'A', label: '新增', color: 'success' }
  if (code === 'D') return { code: 'D', label: '删除', color: 'danger' }
  if (code === 'M') return { code: 'M', label: '修改', color: 'warning' }
  return { code, label: '改动', color: 'default' }
}

function fileName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1)
}

export function GitWorktreeFileList({ directoryId, refreshKey, selectedPath, onSelect }: {
  directoryId: number
  refreshKey: number
  selectedPath?: string
  onSelect: (file: GitWorktreeFile, button: HTMLButtonElement, keyboard: boolean) => void
}) {
  const [files, setFiles] = useState<GitWorktreeFile[]>()
  const selection=useFileSelection(files)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)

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
      setFiles([...grouped.values()])
    }).catch(problem => {
      if (active) setError(readableError(problem))
    })
    return () => { active = false }
  }, [directoryId, refreshKey, attempt])

  if (error) {
    return (
      <div className="space-y-2 p-2.5">
        <ErrorLine message={error} />
        <Button type="button" size="xs" variant="outline" onClick={() => setAttempt(v => v + 1)}>重试</Button>
      </div>
    )
  }
  if (!files) {
    return (
      <p role="status" className="flex items-center gap-1.5 p-2.5 text-xs text-muted-foreground">
        <Spinner aria-hidden="true" />正在读取工作区改动…
      </p>
    )
  }
  if (!files.length) {
    return <p className="p-2.5 text-xs text-muted-foreground">当前工作区干净，没有未提交改动</p>
  }

  return (
    <>{selection.bar}<ul className="divide-y divide-border/60 px-1.5 py-1">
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
                <span className="shrink-0 text-[11px] text-muted-foreground">暂存+工作区</span>
              )}
              {file.indexStatus && !file.worktreeStatus && (
                <span className="shrink-0 text-[11px] text-muted-foreground">已暂存</span>
              )}
            </Button>{selection.tools(file)}
          </li>
        )
      })}
    </ul></>
  )
}

export function GitWorktreeDiffPane({ directoryId, file, refreshKey, onClose }: {
  directoryId: number
  file: GitWorktreeFile
  refreshKey: number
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
            aria-label="返回未提交改动列表" title="返回列表" className="@min-[44rem]/git-history:hidden">
            <ArrowLeft aria-hidden="true" />
          </Button>
          <Chip size="sm" variant="soft" color={meta.color}>{meta.label}</Chip>
          <h3 className="min-w-0 truncate font-mono text-xs font-medium" title={file.path}>{file.path}</h3>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {hasBoth && (
            <Tabs value={stagedTab} onValueChange={v => setStagedTab(v as 'worktree' | 'staged')}>
              <TabsList aria-label="差异范围">
                <TabsTrigger value="worktree">工作区</TabsTrigger>
                <TabsTrigger value="staged">已暂存</TabsTrigger>
              </TabsList>
            </Tabs>
          )}
          <Button type="button" size="icon-xs" variant="ghost" onClick={onClose}
            aria-label="关闭差异预览" title="关闭差异预览" className="hidden @min-[44rem]/git-history:inline-flex">
            <PanelRightClose aria-hidden="true" />
          </Button>
        </div>
      </header>
      <GitScrollArea horizontal className="flex-1 select-text"
        viewportProps={{ tabIndex: 0, role: 'region', 'aria-label': '工作区文件差异' }}>
        {error && (
          <div className="space-y-2 p-2">
            <ErrorLine message={error} />
            <Button type="button" size="xs" variant="outline" onClick={() => setAttempt(v => v + 1)}>重试</Button>
          </div>
        )}
        {!data && !error && (
          <p role="status" className="flex items-center gap-1.5 p-2 text-muted-foreground">
            <Spinner aria-hidden="true" />正在读取工作区差异…
          </p>
        )}
        {data?.issue && <p className="p-2 text-muted-foreground">{data.issue}</p>}
        {data && !data.issue && (
          data.patch ? (
            <Suspense fallback={<p role="status" className="flex items-center gap-1.5 p-2 text-muted-foreground"><Spinner aria-hidden="true" />正在渲染差异…</p>}>
              <GitPatchView patch={data.patch} />
            </Suspense>
          ) : <p className="p-2 text-muted-foreground">此文件当前范围没有文本差异</p>
        )}
      </GitScrollArea>
    </div>
  )
}
