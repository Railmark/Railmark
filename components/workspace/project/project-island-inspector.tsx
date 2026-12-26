'use client'

import { FolderGit2, FolderPlus, GitBranch, Layers, Settings2, Terminal } from 'lucide-react'
import { t } from '@/lib/i18n'
import { displayRemote } from '@/lib/cloud/git-remote'
import type { Directory, Project, Requirement, Version } from '@/lib/mygo'
import type { GitRequest } from '@/lib/types'
import { hasBoundLocalGit, isLocalGitAvailable } from '@/lib/workspace-adapter'
import { useGitChecks } from '@/lib/git-checks'
import { Button } from '@/components/ui/button'
import { FloatingInspectorTray } from '../shared/floating-island-tray'
import { IssueKeyBadge } from '../shared/issue-key-badge'
import { IssueState } from '../dashboard/dashboard-parts'
import { ProjectDetailBranch } from './project-detail-branch'
import { projectGroup } from './project-summary'
import styles from './project-island.module.scss'

interface InspectorProps {
  project: Project
  requirements: Requirement[]
  versions: Version[]
  onEdit: (project: Project) => void
  onAddDirectory: (project: Project) => void
  onRequirement: (req: Requirement) => void
  onGit: (request: GitRequest) => void
  onMatrix?: () => void
  importing: boolean
}

function worktreeStatusPill(project: Project, dir: Directory, dirtyMap: Partial<Record<number, { status?: { staged: number, unstaged: number, untracked: number, conflicted: number, issue?: string } }>>) {
  const status = dirtyMap[dir.id]?.status
  if (!hasBoundLocalGit([dir])) return { label: t('未连接本机'), tone: 'default' as const }
  if (status?.issue) return { label: t('目录离线'), tone: 'danger' as const }
  const count = status ? status.staged + status.unstaged + status.untracked + status.conflicted : 0
  if (status?.conflicted) return { label: t('{0} 项变更', count), tone: 'danger' as const }
  if (count > 0) return { label: t('{0} 项变更', count), tone: 'warning' as const }
  if (status) return { label: t('干净'), tone: 'success' as const }
  if (project.gitBinding?.state === 'stale') return { label: t('目录离线'), tone: 'danger' as const }
  return null
}

export function ProjectIslandInspector({
  project, requirements, versions, onEdit, onAddDirectory, onRequirement, onGit, onMatrix, importing,
}: InspectorProps) {
  const checks = useGitChecks(s => s.checks)
  const local = isLocalGitAvailable()
  const remote = displayRemote(project.canonicalRemote ?? project.directories[0]?.remote ?? '')
  const openVersionIds = new Set(versions.filter(v => v.state === 'open').map(v => v.id))
  const linked = requirements.filter(r => !r.parentId && r.projects.some(link => link.projectId === project.id))
  const pending = linked.filter(r => r.state !== 'done' && r.state !== 'canceled')
  const activeCount = new Set(linked.filter(r => openVersionIds.has(r.versionId)).map(r => r.versionId)).size
  const firstInspectable = project.directories.find(dir => dir.id > 0 && hasBoundLocalGit([dir]))

  return (
    <FloatingInspectorTray
      ariaLabel={t('项目检视')}
      flush
      header={(
        <div className={styles.inspHeader}>
          <div className={styles.inspTitle}>
            <span className={styles.repoIcon}><FolderGit2 size={14} aria-hidden /></span>
            <h2 title={project.name}>{project.name}</h2>
            <span className={styles.pill}>{projectGroup(project.defaultGroup)}</span>
          </div>
          <Button size="xs" variant="ghost" className="rounded-full shrink-0" onClick={() => onEdit(project)}>
            <Settings2 aria-hidden />{t('项目设置')}
          </Button>
        </div>
      )}
      footer={(
        <>
          <span className="text-xs text-muted tabular-nums">
            {t('目录')} {project.directories.length} · {t('版本')} {activeCount}
          </span>
          <span className="text-xs text-muted tabular-nums">
            {t('待办')} {pending.length}
          </span>
        </>
      )}
    >
      <div className={styles.inspBody}>
        <div className={styles.inspActions}>
          {firstInspectable && (
            <Button size="xs" variant="secondary" className="rounded-full"
              onClick={() => onGit({ projectId: project.id, directoryId: firstInspectable.id, name: project.name, path: firstInspectable.path })}>
              <GitBranch aria-hidden />{t('进入 Git 工作区')}
            </Button>
          )}
          {local && (
            <Button size="xs" variant="outline" className="rounded-full" disabled={importing}
              onClick={() => onAddDirectory(project)}>
              <FolderPlus aria-hidden />{t('添加目录')}
            </Button>
          )}
          {onMatrix && (
            <Button size="xs" variant="ghost" className="rounded-full" onClick={onMatrix}>
              <Layers aria-hidden />{t('版本矩阵')}
            </Button>
          )}
        </div>

        <section className={styles.inspSec}>
          <div className={styles.inspSecHead}>
            <h3><FolderGit2 size={13} aria-hidden />{t('目录与 Worktree')}</h3>
            <span className="font-mono text-xs text-muted">{project.directories.length}</span>
          </div>
          {project.directories.length ? (
            <div className={styles.wtList}>
              {project.directories.map(dir => {
                const canInspect = dir.id > 0 && hasBoundLocalGit([dir])
                const pill = worktreeStatusPill(project, dir, checks)
                return (
                  <div key={dir.id || dir.path} className={styles.wtCard}>
                    <div className={styles.wtTop}>
                      <span className={styles.wtPath} title={dir.path}>
                        {!canInspect && dir.path === remote ? t('云端仓库') : dir.path.replace(/^\/(?:Users|home)\/[^/]+\//, '~/')}
                      </span>
                      {pill && <span className={styles.pill} data-tone={pill.tone}>{pill.label}</span>}
                    </div>
                    <div className={styles.wtBot}>
                      <div className="min-w-0 text-xs">
                        <ProjectDetailBranch project={project} directory={dir} />
                      </div>
                      {canInspect && (
                        <Button size="xs" variant="ghost" className="h-6 rounded-full px-2 text-xs text-accent-soft-foreground shrink-0"
                          onClick={() => onGit({ projectId: project.id, directoryId: dir.id, name: project.name, path: dir.path })}>
                          {t('查看 Git')}
                        </Button>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          ) : <p className="text-xs text-muted">{t('未绑定目录')}</p>}
        </section>

        <section className={styles.inspSec}>
          <div className={styles.inspSecHead}>
            <h3><Terminal size={13} aria-hidden />{t('交付约定')}</h3>
          </div>
          <dl className={styles.kvList}>
            <div className={styles.kvRow}>
              <dt>{t('默认分组')}</dt>
              <dd>{project.defaultGroup ? projectGroup(project.defaultGroup) : t('不指定')}</dd>
            </div>
            <div className={styles.kvRow}>
              <dt>{t('基准分支')}</dt>
              <dd className="font-mono">{project.defaultBaseBranch || t('未设置')}</dd>
            </div>
            <div className={styles.kvRow}>
              <dt>{t('分支前缀')}</dt>
              <dd className="font-mono">{project.branchPrefix || t('未设置')}</dd>
            </div>
          </dl>
          <div className={styles.codeWell}>
            <Terminal size={12} aria-hidden className="shrink-0 text-muted" />
            <span className="min-w-0 flex-1">{project.verifyCommand || t('未配置校验命令')}</span>
          </div>
        </section>

        <section className={styles.inspSec}>
          <div className={styles.inspSecHead}>
            <h3><Layers size={13} aria-hidden />{t('关联需求摘要')}</h3>
            <span className="font-mono text-xs text-muted">{pending.length}</span>
          </div>
          {pending.length ? (
            <div className={styles.reqList}>
              {pending.slice(0, 6).map(item => (
                <button key={item.id} type="button" className={styles.reqItem} onClick={() => onRequirement(item)}>
                  <IssueKeyBadge issueKey={item.key || `#${item.id}`} className="shrink-0 font-normal" />
                  <span className="min-w-0 flex-1 truncate">{item.title}</span>
                  <IssueState item={item} />
                </button>
              ))}
            </div>
          ) : <p className="text-xs text-muted">{t('暂无待办需求')}</p>}
        </section>
      </div>
    </FloatingInspectorTray>
  )
}
