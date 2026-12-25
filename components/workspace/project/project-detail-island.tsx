'use client'

import { FolderGit2, FolderPlus } from 'lucide-react'
import { t } from '@/lib/i18n'
import type { Project } from '@/lib/mygo'
import type { GitRequest } from '@/lib/types'
import { displayRemote } from '@/lib/cloud/git-remote'
import { isDesktopRuntime } from '@/lib/cloud/runtime'
import { hasBoundLocalGit, isCloudWorkspaceActive, isLocalGitAvailable } from '@/lib/workspace-adapter'
import { Button } from '@/components/ui/button'
import { CloudLocalBindCard } from './cloud-local-bind-card'
import { ProjectConventionsCard } from './project-conventions-card'
import { ProjectDetailBranch } from './project-detail-branch'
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
            {project.directories.map(dir => {
              const active = activeDirectoryId === dir.id
              const canInspect = dir.id > 0 && hasBoundLocalGit([dir])
              const origin = displayRemote(dir.remote)
              return (
                <li key={dir.id || dir.path} className={styles.wtCard}>
                  <span className={styles.path}>
                    <FolderGit2 aria-hidden size={14} className="text-muted shrink-0" />
                    <span className="min-w-0 select-text font-mono wrap-anywhere" title={dir.path}>
                      {!canInspect && dir.path === remote ? t('云端仓库') : dir.path.replace(/^\/Users\/[^/]+\//, '~/')}
                      {origin && origin !== remote && dir.path !== origin && (
                        <span className="block text-muted">{origin}</span>
                      )}
                    </span>
                  </span>
                  <div className={styles.wtFooter}>
                    <div className="min-w-0 flex-1">
                      <ProjectDetailBranch project={project} directory={dir} />
                    </div>
                    {canInspect && (
                      <Button type="button" size="xs" variant="ghost"
                        className="h-6 shrink-0 rounded-full px-2 text-accent-soft-foreground"
                        aria-expanded={active} aria-controls={active ? 'git-panel' : undefined}
                        onClick={event => {
                          const panel = active && document.getElementById('git-panel-title')
                          if (panel) return panel.focus({ preventScroll: true })
                          event.currentTarget.focus({ preventScroll: true })
                          onGit({ projectId: project.id, directoryId: dir.id, name: project.name, path: dir.path })
                        }}>
                        {active ? t('Git 面板') : t('查看 Git')}
                      </Button>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        ) : <p className="text-muted">{local ? t('还没有添加本地目录。') : t('未连接本机')}</p>)}
        {bridge && <CloudLocalBindCard project={project} />}
      </section>
      <section className={styles.islandSec}>
        <div className={styles.sectionHeading}>
          <h2>{t('交付约定')}</h2>
        </div>
        <ProjectConventionsCard project={project} />
      </section>
    </aside>
  )
}
