'use client'

import { ArrowUpRight, Check, Copy, FolderGit2, FolderOpen } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { ErrorLine } from '@/components/ui/form-parts'
import { OverflowTip, Tip } from '@/components/ui/tip'
import { displayRemote } from '@/lib/cloud/git-remote'
import { copyToClipboard } from '@/lib/cloud/runtime'
import { t } from '@/lib/i18n'
import type { Directory, Project } from '@/lib/mygo'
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

export function formatDirectoryPath(path: string): string {
  const normalized = path.replaceAll('\\', '/').replace(/\/+$/, '') || path
  const tilde = normalized
    .replace(/^\/(?:Users|home)\/[^/]+(?=\/|$)/, '~')
    .replace(/^[A-Za-z]:\/Users\/[^/]+(?=\/|$)/, '~')
  if (tilde.length <= 33) return tilde
  const parts = tilde.split('/').filter(Boolean)
  if (parts.length <= 2) return tilde
  const prefix = tilde.startsWith('~/') ? '~/' : normalized.startsWith('/') ? '/' : ''
  const withParent = `${prefix}…/${parts.slice(-2).join('/')}`
  if (withParent.length <= 33) return withParent
  const root = tilde.startsWith('~/') ? `~/${parts[1]}` : `${prefix}${parts[0]}`
  return `${root}/…/${parts.at(-1)}`
}

function DirectoryLabel({ path }: { path: string }) {
  const [notice, setNotice] = useState<'copied' | 'failed'>()
  const parts = path.split(/[\\/]/).filter(Boolean)
  const name = parts.at(-1) || path
  const readablePath = formatDirectoryPath(path)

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
      setNotice('failed')
    }
  }

  return (
    <>
      <div className={styles.label}>
        <div className={styles.name}>
          <FolderGit2 aria-hidden size={14} className={styles.folderIcon} />
          <OverflowTip as="span" className={styles.titleText} text={name} />
        </div>
        <div className={styles.labelRight}>
          <span role="status" className={notice === 'failed' ? styles.copyError : 'sr-only'}>
            {notice === 'failed' ? t('复制失败') : notice === 'copied' ? t('已复制') : ''}
          </span>
          <Tip content={notice === 'copied' ? t('已复制') : t('复制路径')}>
            <button type="button" aria-label={t('复制路径')} className={styles.copy} onClick={() => void copy()}>
              {notice === 'copied' ? <Check aria-hidden size={13} className="text-success" /> : <Copy aria-hidden size={12.5} />}
            </button>
          </Tip>
        </div>
      </div>
      <div className={styles.pathRow}>
        {notice === 'failed' ? (
          <span className={styles.pathRaw}>{path}</span>
        ) : (
          <Tip content={path} side="top" align="start" delay={220}>
            <span className={styles.pathText}>{readablePath}</span>
          </Tip>
        )}
      </div>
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
      {origin && origin !== remote && path !== origin && <p className={styles.originText}>{origin}</p>}
      <div className={styles.actions}>
        <div className={styles.branch}>
          <ProjectDetailBranch project={project} directory={directory} />
        </div>
        {canInspect && (
          <div className={styles.links}>
            {opener.allowed && (
              <Button variant="ghost" size="xs" tooltip={opener.label} isPending={opener.opening}
                className={styles.finderBtn} onClick={opener.open} data-long={opener.label.length > 7}>
                <span className={styles.actionLabel}>
                  <FolderOpen aria-hidden size={12.5} /><span className={styles.openText}>{opener.label}</span>
                </span>
              </Button>
            )}
            <Button variant="ghost" size="xs" aria-expanded={active} aria-controls={active ? 'git-panel' : undefined}
              className={styles.gitBtn}
              onClick={event => {
                const panel = active && document.getElementById('git-panel-title')
                if (panel) return panel.focus({ preventScroll: true })
                event.currentTarget.focus({ preventScroll: true })
                onGit({ projectId: project.id, directoryId: id, name: project.name, path })
              }}>
              <span className={styles.actionLabel}>
                <span>{active ? t('Git 面板') : t('查看 Git')}</span>{!active && <ArrowUpRight aria-hidden size={12} />}
              </span>
            </Button>
          </div>
        )}
      </div>
      <ErrorLine message={opener.error} />
    </li>
  )
}
