'use client'

import { renderScrollViewport } from '@/components/ui/scroll-area'
import { t } from '@/lib/i18n'
import { Dropdown } from '@heroui/react/dropdown'
import { Check, Copy, Ellipsis, FolderGit2, FolderMinus, Settings2, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { displayRemote } from '@/lib/cloud/git-remote'
import { copyToClipboard } from '@/lib/cloud/runtime'
import type { Project, Requirement, Version } from '@/lib/mygo'
import type { GitRequest } from '@/lib/types'
import { isLocalGitAvailable } from '@/lib/workspace-adapter'
import { Button } from '@/components/ui/button'
import { ProjectDetailIsland } from './project-detail-island'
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
      <span className="min-w-0 select-text font-mono wrap-anywhere">{remote}</span>
      <Button size="icon-xs" variant="ghost" className="rounded-full" title={t('复制仓库地址')} onClick={() => void copy()}>
        {notice === t('已复制') ? <Check aria-hidden /> : <Copy aria-hidden />}
      </Button>
      <span role="status">{notice}</span>
    </div>
  )
}

function ProjectActions({ project, onRename }: Pick<ProjectDetailProps, 'project' | 'onRename'>) {
  const [removing, setRemoving] = useState<RemoveTarget>()
  const opener = useRef<HTMLButtonElement>(null)
  const removable = isLocalGitAvailable() && project.directories.length > 1 ? project.directories : []
  return (
    <div role="group" aria-label={t('项目操作')} className="flex items-center gap-1 text-muted">
      <Button type="button" size="xs" variant="ghost" className="rounded-full text-muted hover:text-foreground" onClick={onRename}>
        <Settings2 aria-hidden />{t('项目设置')}
      </Button>
      <Dropdown>
        <Button ref={opener} type="button" size="icon-xs" variant="ghost" className="rounded-full" aria-label={t('更多项目操作')}>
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
  const { project, requirements, versions, activeDirectoryId, onRename, onAddDirectory, onRequirement, onGit, importing, listToggle } = props
  const remote = displayRemote(project.canonicalRemote ?? project.directories[0]?.remote ?? '')
  return (
    <article key={project.id} className={styles.detail} aria-labelledby="project-detail-heading">
      <header className={styles.heading}>
        <div className={styles.headingLeft}>
          {listToggle}
          <span className={styles.repoBadge} aria-hidden>
            <FolderGit2 size={15} />
          </span>
          <div className="min-w-0">
            <h1 data-detail-heading id="project-detail-heading" tabIndex={-1}>{project.name}</h1>
            {remote && <ProjectRemote key={remote} remote={remote} />}
          </div>
        </div>
        <ProjectActions project={project} onRename={onRename} />
      </header>
      <div className={styles.studioBody}>
        <div className={styles.stream}>
          <ProjectDetailRequirements
            projectId={project.id}
            requirements={requirements}
            versions={versions}
            onRequirement={onRequirement}
          />
        </div>
        <ProjectDetailIsland
          project={project}
          remote={remote}
          activeDirectoryId={activeDirectoryId}
          onAddDirectory={onAddDirectory}
          onGit={onGit}
          importing={importing}
        />
      </div>
    </article>
  )
}
