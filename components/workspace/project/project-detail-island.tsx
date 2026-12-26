'use client'

import { FolderPlus } from 'lucide-react'
import { t } from '@/lib/i18n'
import type { Project } from '@/lib/mygo'
import type { GitRequest } from '@/lib/types'
import { isDesktopRuntime } from '@/lib/cloud/runtime'
import { isCloudWorkspaceActive, isLocalGitAvailable } from '@/lib/workspace-adapter'
import { Button } from '@/components/ui/button'
import { CloudLocalBindCard } from './cloud-local-bind-card'
import { ProjectConventionsCard } from './project-conventions-card'
import { StudioDirectoryCard } from './studio-directory-card'
import styles from './project-detail.module.scss'

interface IslandProps {
  project: Project
  remote: string
  activeDirectoryId?: number
  onAddDirectory: () => void
  onGit: (request: GitRequest) => void
  importing: boolean
}

export function ProjectDetailIsland({
  project, remote, activeDirectoryId, onAddDirectory, onGit, importing,
}: IslandProps) {
  const local = isLocalGitAvailable()
  const bridge = isDesktopRuntime() && isCloudWorkspaceActive()
  const showDirectories = !bridge || !!project.gitBinding?.match

  return (
    <aside className={styles.island} aria-label={t('项目信息')}>
      <section aria-labelledby="project-directories" className={styles.islandSec}>
        <div className={styles.sectionHeading}>
          <h2 id="project-directories">
            {local ? t('本地目录') : t('仓库绑定')}
            {local && <span>{project.directories.length}</span>}
          </h2>
          {local && (
            <Button type="button" size="xs" variant="ghost" className="rounded-full text-accent-soft-foreground"
              onClick={onAddDirectory} disabled={importing} isPending={importing}>
              <FolderPlus aria-hidden />{importing ? t('添加中…') : t('添加目录')}
            </Button>
          )}
        </div>
        {showDirectories && (project.directories.length ? (
          <ul className={styles.directories}>
            {project.directories.map(dir => (
              <StudioDirectoryCard key={dir.id + ':' + dir.path} project={project} directory={dir}
                remote={remote} active={activeDirectoryId === dir.id} onGit={onGit} />
            ))}
          </ul>
        ) : <p className="text-muted">{local ? t('还没有添加本地目录。') : t('未连接本机')}</p>)}
        {bridge && <CloudLocalBindCard project={project} />}
      </section>
      <section className={styles.islandSec}>
        <div className={styles.sectionHeading}>
          <h2>{t('交付约定')}</h2>
        </div>
        <div className={styles.convSurface}>
          <ProjectConventionsCard project={project} />
        </div>
      </section>
    </aside>
  )
}
