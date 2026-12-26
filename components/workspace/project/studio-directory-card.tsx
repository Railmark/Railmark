'use client'

import { ArrowUpRight, Check, ChevronDown, Copy, FolderGit2, FolderOpen } from 'lucide-react'
import { useEffect, useId, useState } from 'react'
import { Button } from '@/components/ui/button'
import { ErrorLine } from '@/components/ui/form-parts'
import { displayRemote } from '@/lib/cloud/git-remote'
import { copyToClipboard } from '@/lib/cloud/runtime'
import { t } from '@/lib/i18n'
import type { Directory, Project } from '@/lib/mygo'
import { parentDirectory } from '@/lib/project-directory-groups'
import type { GitRequest } from '@/lib/types'
import { hasBoundLocalGit } from '@/lib/workspace-adapter'
import { useDirectoryOpener } from './project-directory-path'
import { ProjectDetailBranch } from './project-detail-branch'
import styles from './studio-directory-card.module.scss'

interface Props {
  project: Project
  directory: Directory
  remote: string
  active: boolean
  onGit: (request: GitRequest) => void
}

function DirectoryLabel({ path }: { path: string }) {
  const pathId = useId()
  const [expanded, setExpanded] = useState(false)
  const [notice, setNotice] = useState<'copied' | 'failed'>()
  const parts = path.split(/[\\/]/).filter(Boolean)
  const name = parts.at(-1) || path
  const parent = parentDirectory(path)
  const hint = parts.length > 2 ? '…/' + parts.at(-2) + '/' : parent && parent !== '/' ? parent + '/' : parent
  useEffect(() => {
    if (notice !== 'copied') return
    const timer = window.setTimeout(() => setNotice(undefined), 2000)
    return () => window.clearTimeout(timer)
  }, [notice])

  async function copy() {
    try {
      await copyToClipboard(path)
      setNotice('copied')
    } catch {
      setExpanded(true)
      setNotice('failed')
    }
  }

  return (
    <>
      <div className={styles.label}>
        <Button variant="ghost" size="xs" className={styles.name} aria-controls={pathId} aria-expanded={expanded}
          aria-label={expanded ? t('{0}，收起完整路径', name) : t('{0}，展开完整路径', name)}
          onClick={() => { setExpanded(!expanded); setNotice(undefined) }}>
          <FolderGit2 aria-hidden />
          <span className={styles.title}><span>{name}</span><ChevronDown aria-hidden /></span>
          {!expanded && hint && <span className={styles.parent}>{hint}</span>}
        </Button>
        <Button variant="ghost" size="icon-xs" className={styles.copy} tooltip={t('复制路径')} onClick={copy}>
          {notice === 'copied' ? <Check aria-hidden className="text-success" /> : <Copy aria-hidden />}
        </Button>
      </div>
      <div id={pathId} className={styles.full} hidden={!expanded}>{path}</div>
      <span role="status" className={notice === 'failed' ? 'text-danger-soft-foreground' : 'sr-only'}>
        {notice === 'failed' ? t('复制失败，请手动复制') : notice === 'copied' ? t('已复制') : ''}
      </span>
    </>
  )
}

export function StudioDirectoryCard({ project, directory, remote, active, onGit }: Props) {
  const { id, path } = directory
  const canInspect = id > 0 && hasBoundLocalGit([directory])
  const origin = displayRemote(directory.remote)
  const opener = useDirectoryOpener(project, directory)
  return (
    <li className={styles.card}>
      {canInspect && path ? <DirectoryLabel path={path} /> : (
        <div className="flex items-center gap-1.5 wrap-anywhere">
          <FolderGit2 size={14} aria-hidden />{path === remote ? t('云端仓库') : path}
        </div>
      )}
      {origin && origin !== remote && path !== origin && <p className="text-muted wrap-anywhere select-text">{origin}</p>}
      <div className={styles.actions}>
        <div className={styles.branch}>
          <ProjectDetailBranch project={project} directory={directory} />
        </div>
        {canInspect && (
          <div className={styles.links}>
            {opener.allowed && (
              <Button variant="ghost" size="xs" tooltip={opener.label} isPending={opener.opening}
                onClick={opener.open} data-long={opener.label.length > 7}>
                <span className={styles.actionLabel}>
                  <FolderOpen aria-hidden /><span className={styles.openText}>{opener.label}</span>
                </span>
              </Button>
            )}
            <Button variant="ghost" size="xs" aria-expanded={active} aria-controls={active ? 'git-panel' : undefined}
              onClick={event => {
                const panel = active && document.getElementById('git-panel-title')
                if (panel) return panel.focus({ preventScroll: true })
                event.currentTarget.focus({ preventScroll: true })
                onGit({ projectId: project.id, directoryId: id, name: project.name, path })
              }}>
              <span className={styles.actionLabel}>
                <span>{active ? t('Git 面板') : t('查看 Git')}</span>{!active && <ArrowUpRight aria-hidden />}
              </span>
            </Button>
          </div>
        )}
      </div>
      <ErrorLine message={opener.error} />
    </li>
  )
}
