'use client'

import { renderScrollViewport } from '@/components/ui/scroll-area'
import { t } from '@/lib/i18n'
import { Dropdown } from '@heroui/react/dropdown'
import { ArrowUpRight, Check, Copy, Ellipsis, FolderGit2, FolderMinus, FolderPlus, Settings2, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { displayRemote } from '@/lib/cloud/git-remote'
import { copyToClipboard, isDesktopRuntime } from '@/lib/cloud/runtime'
import type { Project, Requirement, Version } from '@/lib/mygo'
import type { GitRequest } from '@/lib/types'
import { hasBoundLocalGit, isCloudWorkspaceActive, isLocalGitAvailable } from '@/lib/workspace-adapter'
import { Button } from '@/components/ui/button'
import { CloudLocalBindCard } from './cloud-local-bind-card'
import { ProjectConventionsCard } from './project-conventions-card'
import { ProjectDetailBranch } from './project-detail-branch'
import { ProjectDetailRequirements } from './project-detail-requirements'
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
  importing: boolean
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
  return <div className={styles.remote}>
    <span className="min-w-0 select-text font-mono wrap-anywhere">{remote}</span>
    <Button size="icon-xs" variant="ghost" title={t('复制仓库地址')} onClick={() => void copy()}>
      {notice === t('已复制') ? <Check aria-hidden /> : <Copy aria-hidden />}
    </Button>
    <span role="status">{notice}</span>
  </div>
}

function ProjectActions({ project, onRename }: Pick<ProjectDetailProps, 'project' | 'onRename'>) {
  const [removing, setRemoving] = useState<RemoveTarget>()
  const opener = useRef<HTMLButtonElement>(null)
  const removable = isLocalGitAvailable() && project.directories.length > 1 ? project.directories : []
  return (
    <div role="group" aria-label={t('项目操作')} className="flex items-center text-muted">
      <Button type="button" size="xs" variant="ghost" className="text-muted hover:text-foreground" onClick={onRename}>
        <Settings2 aria-hidden />{t('项目设置')}
      </Button>
      <Dropdown>
        <Button ref={opener} type="button" size="icon-xs" variant="ghost" aria-label={t('更多项目操作')}>
          <Ellipsis aria-hidden />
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
      {removing && <RemoveProjectDialog target={removing} onClose={() => setRemoving(undefined)}
        restoreFocus={() => {
          if (opener.current?.isConnected) opener.current.focus({ preventScroll: true })
          else document.querySelector<HTMLElement>('[data-detail-heading]')?.focus({ preventScroll: true })
        }} />}
    </div>
  )
}

function ProjectDirectories({ project, activeDirectoryId, onAddDirectory, importing, onGit, remote }:
  Pick<ProjectDetailProps, 'project' | 'activeDirectoryId' | 'onAddDirectory' | 'importing' | 'onGit'> & { remote: string }) {
  const local = isLocalGitAvailable()
  const bridge = isDesktopRuntime() && isCloudWorkspaceActive()
  const showDirectories = !bridge || !!project.gitBinding?.match
  return (
    <section aria-labelledby="project-directories">
      <div className={styles.sectionHeading}>
        <h2 id="project-directories">{local ? t('本地目录') : t('仓库绑定')}
          {local && <span>{project.directories.length}</span>}
        </h2>
        {local && <Button type="button" size="xs" variant="ghost" className="text-accent-soft-foreground"
          onClick={onAddDirectory} disabled={importing} isPending={importing}>
          <FolderPlus aria-hidden />{importing ? t('添加中…') : t('添加目录')}
        </Button>}
      </div>
      {showDirectories && (project.directories.length ? (
        <ul className={styles.directories}>
          {project.directories.map(dir => {
            const active = activeDirectoryId === dir.id
            const canInspect = dir.id > 0 && hasBoundLocalGit([dir])
            const origin = displayRemote(dir.remote)
            return (
              <li key={dir.id || dir.path}>
                <span className={styles.path}>
                  <FolderGit2 aria-hidden size={15} className="text-muted" />
                  <span className="min-w-0 select-text font-mono wrap-anywhere" title={dir.path}>
                    {!canInspect && dir.path === remote ? t('云端仓库') : dir.path.replace(/^\/Users\/[^/]+\//, '~/')}
                    {origin && origin !== remote && dir.path !== origin && <span className="block text-muted">{origin}</span>}
                  </span>
                </span>
                <ProjectDetailBranch project={project} directory={dir} />
                {canInspect && <Button type="button" size="xs" variant="ghost" className="text-accent-soft-foreground"
                  aria-expanded={active} aria-controls={active ? 'git-panel' : undefined}
                  onClick={event => {
                    const panel = active && document.getElementById('git-panel-title')
                    if (panel) return panel.focus({ preventScroll: true })
                    event.currentTarget.focus({ preventScroll: true })
                    onGit({ projectId: project.id, directoryId: dir.id, name: project.name, path: dir.path })
                  }}>
                  {active ? t('Git 面板') : t('查看 Git')}<ArrowUpRight aria-hidden />
                </Button>}
              </li>
            )
          })}
        </ul>
      ) : <p className="text-muted">{local ? t('还没有添加本地目录。') : t('未连接本机')}</p>)}
      {bridge && <CloudLocalBindCard project={project} />}
    </section>
  )
}

export function ProjectDetail(props: ProjectDetailProps) {
  const { project, requirements, versions, onRename, onRequirement } = props
  const remote = displayRemote(project.canonicalRemote ?? project.directories[0]?.remote ?? '')
  return (
    <article key={project.id} className={styles.detail} aria-labelledby="project-detail-heading">
      <header className={styles.heading}>
        <div className="min-w-0">
          <h1 data-detail-heading id="project-detail-heading" tabIndex={-1}>
            <FolderGit2 size={19} aria-hidden className="text-accent-soft-foreground" />{project.name}
          </h1>
          {remote && <ProjectRemote key={remote} remote={remote} />}
        </div>
        <ProjectActions project={project} onRename={onRename} />
      </header>
      <ProjectConventionsCard project={project} />
      <ProjectDirectories {...props} remote={remote} />
      <ProjectDetailRequirements projectId={project.id} requirements={requirements} versions={versions}
        onRequirement={onRequirement} />
    </article>
  )
}
