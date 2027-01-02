import { t } from '@/lib/i18n'
import { usePlatform } from '@/lib/platform'
import { FolderGit2, FolderOpen, GitBranch, Maximize2, Minimize2, RefreshCw, X } from 'lucide-react'
import type { Ref } from 'react'
import { cn } from '@/lib/utils'
import { OverflowTip, Tip } from '@/components/ui/tip'
import { ProjectIconAction } from '../shared/project-icon-action'

export function GitPanelFooter({ heading, name, path, status, loading, busy, maximized, onMaximize, onProject, onRefresh, onDirectory, onClose }: {
  heading: Ref<HTMLHeadingElement>
  name: string
  path: string
  status: string
  loading: boolean
  busy: boolean
  maximized: boolean
  onMaximize: () => void
  onProject?: () => void
  onRefresh: () => void
  onDirectory: () => void
  onClose: () => void
}) {
  const { openFolder } = usePlatform()
  return (
    <footer className="flex min-h-9 shrink-0 items-center justify-between gap-2 rounded-b-[16px] bg-surface px-3 py-1 shadow-[inset_0_1px_0_var(--table-cell-divider)]"
      onDoubleClick={event => {
        if (event.target instanceof Element && event.target.closest('button, a, input, [role="group"]')) return
        window.getSelection()?.removeAllRanges()
        onMaximize()
      }}>
      <div className="flex min-w-0 items-center gap-2 text-xs">
        <Tip content={path}>
          <h2 id="git-panel-title" ref={heading} tabIndex={-1} className="flex min-w-0 items-center gap-1.5 font-medium outline-none"
            aria-label={t('Git 面板，{0}', name)}>
            <GitBranch aria-hidden="true" className="size-3 shrink-0 text-muted-foreground" />
            <span className="truncate">Git · {name}</span>
          </h2>
        </Tip>
        {status && <span aria-hidden="true" className="text-muted/60">·</span>}
        <OverflowTip role="status" className="min-w-0 truncate text-muted-foreground" text={status || undefined}>{status}</OverflowTip>
      </div>
      <div role="group" aria-label={t('Git 面板操作')} className="flex shrink-0 items-center gap-0.5">
        {onProject && (
          <ProjectIconAction id="git-view-project" label={t('查看项目')} size="icon-xs" onClick={onProject}>
            <FolderGit2 aria-hidden="true" />
          </ProjectIconAction>
        )}
        <ProjectIconAction label={t('刷新 Git')} size="icon-xs" onClick={onRefresh} disabled={loading || busy}>
          <RefreshCw aria-hidden="true" className={cn(loading && 'motion-safe:animate-spin')} />
        </ProjectIconAction>
        <ProjectIconAction label={openFolder} size="icon-xs" onClick={onDirectory}>
          <FolderOpen aria-hidden="true" />
        </ProjectIconAction>
        <div className="ms-1 flex items-center gap-0.5 border-s ps-1">
          <ProjectIconAction label={maximized ? t('还原 Git 面板') : t('最大化 Git 面板')} size="icon-xs" onClick={onMaximize}>
            {maximized ? <Minimize2 aria-hidden="true" /> : <Maximize2 aria-hidden="true" />}
          </ProjectIconAction>
          <ProjectIconAction label={t('关闭 Git 面板')} size="icon-xs" onClick={onClose}>
            <X aria-hidden="true" />
          </ProjectIconAction>
        </div>
      </div>
    </footer>
  )
}
