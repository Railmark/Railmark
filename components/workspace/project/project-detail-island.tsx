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
import styles from './project-detail-island.module.scss'

interface IslandProps {
  project: Project
  remote: string
  activeDirectoryId?: number
  onAddDirectory: () => void
  onGit: (request: GitRequest) => void
  onSaved?: (projectId: number) => void
  importing: boolean
  folded?: boolean
}

export function ProjectDetailIsland({
  project, remote, activeDirectoryId, onAddDirectory, onGit, onSaved, importing, folded,
}: IslandProps) {
  const local = isLocalGitAvailable()
  const bridge = isDesktopRuntime() && isCloudWorkspaceActive()
  const showDirectories = !bridge || !!project.gitBinding?.match

  return (
    <aside className={styles.island} data-folded={folded || undefined} inert={folded || undefined} aria-label={t('项目信息')}>
      <div className={styles.tray}>
        <div className={styles.trayHead}>
          <h2 id="project-directories">
            {local ? t('本地目录') : t('仓库绑定')}
            {local && <span className={styles.count}>{project.directories.length}</span>}
          </h2>
          {local && (
            <Button type="button" size="xs" variant="ghost" className={styles.addBtn}
              onClick={onAddDirectory} disabled={importing} isPending={importing}>
              <FolderPlus aria-hidden size={12} />{importing ? t('添加中…') : t('添加目录')}
            </Button>
          )}
        </div>
        <div className={styles.card}>
          <section aria-labelledby="project-directories" className={styles.section}>
            {showDirectories && (project.directories.length ? (
              <ul className={styles.directories}>
                {project.directories.map(dir => (
                  <StudioDirectoryCard key={dir.id + ':' + dir.path} project={project} directory={dir}
                    remote={remote} active={activeDirectoryId === dir.id} onGit={onGit} />
                ))}
              </ul>
            ) : <p className={styles.emptyDir}>{local ? t('还没有添加本地目录。') : t('未连接本机')}</p>)}
            {bridge && <CloudLocalBindCard project={project} />}
          </section>
          <section className={styles.section}>
            <ProjectConventionsCard project={project} onSaved={onSaved} />
          </section>
        </div>
      </div>
    </aside>
  )
}
