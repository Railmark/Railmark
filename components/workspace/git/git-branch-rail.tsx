'use client'

import { Folder, GitBranch } from 'lucide-react'
import { t } from '@/lib/i18n'
import type { Directory } from '@/lib/mygo'
import type { GitSnapshot } from '@/lib/mygo-git'
import { GitScrollArea } from './git-scroll-area'
import styles from './git-workspace.module.scss'

interface GitBranchRailProps {
  directories: Directory[]
  activeDirectoryId: number
  onDirectory: (id: number) => void
  snapshot: GitSnapshot
  selectedRef: string
  boundRef?: string
  onSelectBranch: (ref: string) => void
  disabled?: boolean
}

export function GitBranchRail({
  directories, activeDirectoryId, onDirectory, snapshot, selectedRef, boundRef, onSelectBranch, disabled,
}: GitBranchRailProps) {
  const currentRef = snapshot.branch ? 'refs/heads/' + snapshot.branch : ''
  const activeRef = selectedRef || currentRef
  const local = snapshot.branches.filter(b => !b.remote)
  const remote = snapshot.branches.filter(b => b.remote)

  return (
    <aside aria-label={t('分支与目录')} className={styles.branchRail}>
      <GitScrollArea className="flex-1">
        <div className={styles.railInner}>
          <section className={styles.railGroup}>
            <h3 className={styles.railLabel}>{t('目录与 Worktree')}</h3>
            {directories.map(dir => {
              const active = dir.id === activeDirectoryId
              const short = dir.path.replace(/^\/(?:Users|home)\/[^/]+\//, '~/')
              return (
                <button
                  key={dir.id}
                  type="button"
                  disabled={disabled}
                  aria-label={t('目录 {0}', dir.path)}
                  aria-pressed={active}
                  title={dir.path}
                  className={styles.railItem}
                  data-active={active}
                  onClick={() => onDirectory(dir.id)}
                >
                  <Folder size={13} aria-hidden className="shrink-0" />
                  <span className="min-w-0 flex-1 truncate font-mono">{short}</span>
                </button>
              )
            })}
          </section>

          {local.length > 0 && (
            <section className={styles.railGroup}>
              <h3 className={styles.railLabel}>
                <span>{t('本地分支')}</span>
                <span className="font-mono">{local.length}</span>
              </h3>
              {local.map(b => {
                const active = b.ref === activeRef
                const isCurrent = b.ref === currentRef
                const isBound = b.ref === boundRef
                const label = isCurrent
                  ? t('本地检出 · {0}', b.name)
                  : isBound ? t('需求绑定 · {0}', b.name) : t('分支 {0}', b.name)
                return (
                  <button
                    key={b.ref}
                    type="button"
                    aria-label={label}
                    aria-pressed={active}
                    title={b.name}
                    className={styles.railItem}
                    data-active={active}
                    onClick={() => onSelectBranch(isCurrent ? '' : b.ref)}
                  >
                    <GitBranch size={12} aria-hidden className={isCurrent ? 'shrink-0 text-(--git-highlight)' : 'shrink-0 text-muted'} />
                    <span className="min-w-0 flex-1 truncate font-mono">{b.name}</span>
                    {isCurrent && <span className={styles.railDot} aria-hidden />}
                  </button>
                )
              })}
            </section>
          )}

          {remote.length > 0 && (
            <section className={styles.railGroup}>
              <h3 className={styles.railLabel}>
                <span>{t('远程跟踪')}</span>
                <span className="font-mono">{remote.length}</span>
              </h3>
              {remote.slice(0, 24).map(b => {
                const active = b.ref === activeRef
                return (
                  <button
                    key={b.ref}
                    type="button"
                    aria-label={t('分支 {0}', b.name)}
                    aria-pressed={active}
                    title={b.name}
                    className={styles.railItem}
                    data-active={active}
                    onClick={() => onSelectBranch(b.ref)}
                  >
                    <GitBranch size={12} aria-hidden className="shrink-0 text-muted" />
                    <span className="min-w-0 flex-1 truncate font-mono">{b.name}</span>
                  </button>
                )
              })}
            </section>
          )}
        </div>
      </GitScrollArea>
    </aside>
  )
}
