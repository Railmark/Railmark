'use client'

import { Folder, GitBranch, Search } from 'lucide-react'
import { useState } from 'react'
import { t } from '@/lib/i18n'
import type { Directory, Project } from '@/lib/mygo'
import type { GitBranch as Branch, GitSnapshot } from '@/lib/mygo-git'
import { cn } from '@/lib/utils'
import { OverflowTip, Tip } from '@/components/ui/tip'
import { GitCreateBranchPopover, GitMergeConfirmPopover } from './git-branch-popovers'
import { GitProjectSwitcher } from './git-project-switcher'
import { GitScrollArea } from './git-scroll-area'
import styles from './git-branch-rail.module.scss'

interface GitBranchRailProps {
  projectId?: number
  projectName: string
  path: string
  remote?: string
  dirtyCount: number
  conflicted?: boolean
  projects?: Project[]
  onSelectProject?: (projectId: number) => void
  directories: Directory[]
  activeDirectoryId: number
  onDirectory: (id: number) => void
  snapshot: GitSnapshot
  selectedRef: string
  boundRef?: string
  branchPrefix?: string
  defaultStartRef: string
  hasDirtyWorktree: boolean
  onSelectBranch: (ref: string) => void
  onCheckoutBranch: (branch: Branch) => void
  onMergeBranch: (branch: Branch) => void
  onBranchCreated: (name: string, switched: boolean) => void
  disabled?: boolean
  opsDisabled?: boolean
}

export function GitBranchRail({
  projectId, projectName, path, remote, dirtyCount, conflicted, projects, onSelectProject,
  directories, activeDirectoryId, onDirectory, snapshot, selectedRef, boundRef,
  branchPrefix, defaultStartRef, hasDirtyWorktree,
  onSelectBranch, onCheckoutBranch, onMergeBranch, onBranchCreated, disabled, opsDisabled,
}: GitBranchRailProps) {
  const [query, setQuery] = useState('')
  const currentRef = snapshot.branch ? 'refs/heads/' + snapshot.branch : ''
  const activeRef = selectedRef || currentRef
  const q = query.trim().toLowerCase()
  const local = snapshot.branches.filter(b => !b.remote && (!q || b.name.toLowerCase().includes(q)))
  const remoteBranches = snapshot.branches.filter(b => b.remote && (!q || b.name.toLowerCase().includes(q)))

  return (
    <aside aria-label={t('分支与目录')} className={styles.branchRail}>
      <div className={styles.railCompoundCard}>
        <GitProjectSwitcher
          compound
          projectId={projectId}
          projectName={projectName}
          path={path}
          remote={remote}
          dirtyCount={dirtyCount}
          conflicted={conflicted}
          projects={projects}
          onSelectProject={onSelectProject}
          directories={directories}
          activeDirectoryId={activeDirectoryId}
          onDirectory={onDirectory}
          disabled={disabled}
        />

        {directories.length > 1 && (
          <div className={styles.wtCompoundList}>
            {directories.map(dir => {
              const active = dir.id === activeDirectoryId
              const normalized = dir.path.replace(/^\/(?:Users|home)\/[^/]+\//, '~/')
              const parts = normalized.split('/').filter(Boolean)
              const short = normalized.length > 26 && parts.length > 2
                ? `…/${parts.slice(-2).join('/')}`
                : normalized
              return (
                <Tip key={dir.id} content={dir.path}>
                  <button
                    type="button"
                    disabled={disabled}
                    aria-label={t('目录 {0}', dir.path)}
                    aria-pressed={active}
                    className={styles.wtItem}
                    data-active={active}
                    onClick={() => onDirectory(dir.id)}
                  >
                    <Folder size={13} aria-hidden className="shrink-0" />
                    <span className="min-w-0 flex-1 truncate font-mono">{short}</span>
                  </button>
                </Tip>
              )
            })}
          </div>
        )}

        <div className={styles.railFilterRow}>
          <div className={styles.railFilterInput}>
            <Search size={12} aria-hidden className="shrink-0 text-muted" />
            <input
              type="search"
              aria-label={t('筛选分支…')}
              placeholder={t('筛选分支…')}
              value={query}
              onChange={e => setQuery(e.target.value)}
            />
          </div>
          <span className={styles.railFilterDivider} aria-hidden="true" />
          <GitCreateBranchPopover
            compactIcon
            branches={snapshot.branches}
            currentBranch={snapshot.branch}
            defaultStartRef={defaultStartRef}
            branchPrefix={branchPrefix}
            hasDirtyWorktree={hasDirtyWorktree}
            disabled={opsDisabled}
            onCreated={onBranchCreated}
          />
        </div>
      </div>

      <GitScrollArea className="min-h-0 flex-1">
        <div className={styles.railInner}>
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
                  <div key={b.ref} className={cn('group/branch', styles.branchRow)} data-active={active}>
                    <button
                      type="button"
                      aria-label={label}
                      aria-pressed={active}
                      className={styles.branchRowBtn}
                      onClick={() => onSelectBranch(isCurrent ? '' : b.ref)}
                    >
                      <span className={cn(styles.branchDot, isCurrent && styles.branchDotHead)} aria-hidden />
                      <OverflowTip className="min-w-0 flex-1 truncate font-mono">{b.name}</OverflowTip>
                    </button>
                    {isCurrent ? (
                      <span className={styles.headTag}>{t('当前')}</span>
                    ) : (
                      <span className={styles.branchQuickOps}>
                        {isBound && <span className={styles.boundTag}>{t('绑定')}</span>}
                        <Tip content={t('检出')}>
                          <button
                            type="button"
                            disabled={opsDisabled}
                            aria-label={`${t('检出')} ${b.name}`}
                            className="h-5 rounded-full border border-border/70 bg-surface px-1.5 text-[10.5px] font-medium text-foreground transition-colors hover:border-foreground/30 disabled:opacity-40"
                            onClick={e => { e.stopPropagation(); onCheckoutBranch(b) }}
                          >
                            {t('检出')}
                          </button>
                        </Tip>
                        {snapshot.branch && (
                          <GitMergeConfirmPopover
                            source={b}
                            target={snapshot.branch}
                            disabled={opsDisabled}
                            onConfirm={() => onMergeBranch(b)}
                          />
                        )}
                      </span>
                    )}
                  </div>
                )
              })}
            </section>
          )}

          {remoteBranches.length > 0 && (
            <section className={styles.railGroup}>
              <h3 className={styles.railLabel}>
                <span>{t('远程跟踪')}</span>
                <span className="font-mono">{remoteBranches.length}</span>
              </h3>
              {remoteBranches.slice(0, 24).map(b => {
                const active = b.ref === activeRef
                return (
                  <button
                    key={b.ref}
                    type="button"
                    aria-label={t('分支 {0}', b.name)}
                    aria-pressed={active}
                    className={styles.railItem}
                    data-active={active}
                    onClick={() => onSelectBranch(b.ref)}
                  >
                    <GitBranch size={12} aria-hidden className="shrink-0 text-muted" />
                    <OverflowTip className="min-w-0 flex-1 truncate font-mono">{b.name}</OverflowTip>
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
