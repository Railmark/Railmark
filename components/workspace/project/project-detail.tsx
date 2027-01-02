'use client'

import { renderScrollViewport } from '@/components/ui/scroll-area'
import { Tip } from '@/components/ui/tip'
import { t } from '@/lib/i18n'
import { Dropdown } from '@heroui/react/dropdown'
import {
  ArrowUpRight, Check, Copy, Ellipsis, FolderMinus, GitBranch,
  PanelRightClose, PanelRightOpen, Settings2, Trash2,
} from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { displayRemote } from '@/lib/cloud/git-remote'
import { copyToClipboard } from '@/lib/cloud/runtime'
import type { Project, Requirement, Version } from '@/lib/mygo'
import type { GitRequest } from '@/lib/types'
import { hasBoundLocalGit, isLocalGitAvailable } from '@/lib/workspace-adapter'
import { Button } from '@/components/ui/button'
import { ProjectDetailIsland } from './project-detail-island'
import { ProjectDetailRequirements } from './project-detail-requirements'
import { projectGroup } from './project-summary'
import { RemoveProjectDialog, type RemoveTarget } from './remove-project-dialog'
import styles from './project-detail.module.scss'

interface ProjectDetailProps {
  project: Project
  requirements: Requirement[]
  versions: Version[]
  onBack: () => void
  backLabel: string
  activeDirectoryId?: number
  onRename: () => void
  onAddDirectory: () => void
  onRequirement: (req: Requirement) => void
  onGit: (request: GitRequest) => void
  onVersion?: (id: number) => void
  onSaved?: (projectId: number) => void
  selectedVersionId?: number
  onSelectVersion?: (id?: number) => void
  onOpenGitTab?: () => void
  importing: boolean
  listToggle?: ReactNode
}

function ProjectRemote({ remote }: { remote: string }) {
  const [notice, setNotice] = useState('')
  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(''), 2000)
    return () => window.clearTimeout(timer)
  }, [notice])
  async function copy() {
    try {
      await copyToClipboard(remote)
      setNotice(t('已复制'))
    } catch {
      setNotice(t('复制失败，请手动复制'))
    }
  }
  return (
    <div className={styles.remote}>
      <span className="min-w-0 truncate select-text font-mono">{remote}</span>
      <Tip content={t('复制仓库地址')}>
        <Button size="icon-xs" variant="ghost" className="shrink-0 rounded-full" aria-label={t('复制仓库地址')} onClick={() => void copy()}>
          {notice === t('已复制') ? <Check aria-hidden size={13} /> : <Copy aria-hidden size={13} />}
        </Button>
      </Tip>
      {notice && <span role="status" className={notice === t('已复制') ? 'text-success-soft-foreground' : 'text-danger-soft-foreground'}>{notice}</span>}
    </div>
  )
}

function ProjectActions({ project, onRename, onJumpGit, railFolded, onToggleRail }: Pick<ProjectDetailProps, 'project' | 'onRename'> & {
  onJumpGit?: () => void
  railFolded: boolean
  onToggleRail: () => void
}) {
  const [removing, setRemoving] = useState<RemoveTarget>()
  const opener = useRef<HTMLButtonElement>(null)
  const removable = isLocalGitAvailable() && project.directories.length > 1 ? project.directories : []
  const railLabel = railFolded ? t('展开仓库与约定') : t('收起仓库与约定')
  return (
    <div role="group" aria-label={t('项目操作')} className={styles.headActions}>
      {onJumpGit && (
        <Button type="button" size="xs" variant="ghost" className={styles.gitJumpBtn} onClick={onJumpGit}>
          <GitBranch aria-hidden size={13} /><span>{t('Git 工作区')}</span><ArrowUpRight aria-hidden size={12} />
        </Button>
      )}
      <Button type="button" size="xs" variant="ghost" className="rounded-full text-muted hover:text-foreground" onClick={onRename}>
        <Settings2 aria-hidden size={13} />{t('项目设置')}
      </Button>
      {removable.length === 0 ? (
        <Button ref={opener} type="button" size="icon-xs" variant="ghost" tooltip={t('移除项目')}
          className="rounded-full text-muted hover:bg-danger-soft hover:text-danger-soft-foreground focus-visible:text-danger-soft-foreground"
          onClick={() => setRemoving({ project })}>
          <Trash2 aria-hidden size={13.5} />
        </Button>
      ) : (
        <Dropdown>
          <Button ref={opener} type="button" size="icon-xs" variant="ghost" className="rounded-full" aria-label={t('更多项目操作')}>
            <Ellipsis aria-hidden size={14} />
          </Button>
          <Dropdown.Popover placement="bottom end" className="max-w-[min(90vw,26rem)]">
            <Dropdown.Menu render={renderScrollViewport} aria-label={t('更多项目操作')}>
              {removable.map(directory => (
                <Dropdown.Item key={directory.id} id={directory.id} textValue={t('移除目录 ') + directory.path}
                  onAction={() => setRemoving({ project, directory })}>
                  <FolderMinus aria-hidden className="size-3.5 shrink-0" />
                  <span className="min-w-0 wrap-anywhere">{t('移除目录')} <span className="font-mono">{directory.path}</span></span>
                </Dropdown.Item>
              ))}
              <Dropdown.Item id="remove" textValue={t('移除项目')} variant="danger" onAction={() => setRemoving({ project })}>
                <Trash2 aria-hidden className="size-3.5" />{t('移除项目')}
              </Dropdown.Item>
            </Dropdown.Menu>
          </Dropdown.Popover>
        </Dropdown>
      )}
      <Tip content={railLabel}>
        <Button
          type="button"
          size="icon-xs"
          variant="ghost"
          className={styles.railToggleBtn}
          aria-label={railLabel}
          aria-expanded={!railFolded}
          onClick={onToggleRail}
        >
          {railFolded ? <PanelRightOpen aria-hidden size={14} /> : <PanelRightClose aria-hidden size={14} />}
        </Button>
      </Tip>
      {removing && (
        <RemoveProjectDialog
          target={removing}
          onClose={() => setRemoving(undefined)}
          restoreFocus={() => {
            if (opener.current?.isConnected) opener.current.focus({ preventScroll: true })
            else document.querySelector<HTMLElement>('[data-detail-heading]')?.focus({ preventScroll: true })
          }}
        />
      )}
    </div>
  )
}

export function ProjectDetail(props: ProjectDetailProps) {
  const {
    project, requirements, versions, activeDirectoryId, onRename, onAddDirectory,
    onRequirement, onGit, onVersion, onSaved, selectedVersionId, onSelectVersion, onOpenGitTab, importing, listToggle,
  } = props
  const [railFolded, setRailFolded] = useState(false)
  const [railToggled, setRailToggled] = useState(false)
  const remote = displayRemote(project.canonicalRemote ?? project.directories[0]?.remote ?? '')
  const boundDir = project.directories.find(dir => dir.id > 0 && hasBoundLocalGit([dir]))
  const onJumpGit = onOpenGitTab
    ? onOpenGitTab
    : boundDir
      ? () => onGit({ projectId: project.id, directoryId: boundDir.id, name: project.name, path: boundDir.path })
      : undefined

  return (
    <article
      key={project.id}
      className={styles.detail}
      data-rail-folded={railFolded || undefined}
      data-rail-toggled={railToggled || undefined}
      aria-labelledby="project-detail-heading"
    >
      <header className={styles.heading}>
        <div className={styles.headingLeft}>
          {listToggle}
          <div className={styles.titleRow}>
            <h1 data-detail-heading id="project-detail-heading" tabIndex={-1}>{project.name}</h1>
            {project.defaultGroup && (
              <span className={styles.groupPill}>{projectGroup(project.defaultGroup)}</span>
            )}
            {remote && <ProjectRemote key={remote} remote={remote} />}
          </div>
        </div>
        <ProjectActions
          project={project}
          onRename={onRename}
          onJumpGit={onJumpGit}
          railFolded={railFolded}
          onToggleRail={() => { setRailToggled(true); setRailFolded(prev => !prev) }}
        />
      </header>
      <div className={styles.studioBody}>
        <div className={styles.stream}>
          <ProjectDetailRequirements
            projectId={project.id}
            directories={project.directories}
            requirements={requirements}
            versions={versions}
            onRequirement={onRequirement}
            onVersion={onVersion}
            selectedVersionId={selectedVersionId}
            onSelectVersion={onSelectVersion}
          />
        </div>
        <ProjectDetailIsland
          project={project}
          remote={remote}
          activeDirectoryId={activeDirectoryId}
          onAddDirectory={onAddDirectory}
          onGit={onGit}
          onSaved={onSaved}
          importing={importing}
          folded={railFolded}
        />
      </div>
    </article>
  )
}
