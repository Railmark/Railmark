'use client'

import { Popover } from '@heroui/react/popover'
import { ChevronDown, GitBranch, Search } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Tip } from '@/components/ui/tip'
import { useGitChecks } from '@/lib/git-checks'
import { t } from '@/lib/i18n'
import type { Project } from '@/lib/mygo'
import { hasBoundLocalGit } from '@/lib/workspace-adapter'
import styles from './project-repo-rail.module.scss'

interface ProjectRepoRailProps {
  projects: Project[]
  selectedId?: number
  onSelect: (projectId: number) => void
}

function repoStatusMeta(project: Project, checks: ReturnType<typeof useGitChecks.getState>['checks']) {
  const dir = project.directories[0]
  if (!dir || dir.id <= 0 || !hasBoundLocalGit([dir])) {
    return { kind: 'clean' as const, label: t('未连接'), branch: project.defaultBaseBranch || '', dirty: 0, ahead: 0 }
  }
  const status = checks[dir.id]?.status
  if (!status) {
    return { kind: 'clean' as const, label: '', branch: project.defaultBaseBranch || '', dirty: 0, ahead: 0 }
  }
  const dirty = status.staged + status.unstaged + status.untracked + status.conflicted
  if (dirty > 0) {
    return { kind: 'dirty' as const, label: t('{0} 改动', dirty), branch: status.branch || '', dirty, ahead: status.ahead }
  }
  if (status.ahead > 0) {
    return { kind: 'ahead' as const, label: `↑${status.ahead}`, branch: status.branch || '', dirty: 0, ahead: status.ahead }
  }
  return { kind: 'clean' as const, label: t('干净'), branch: status.branch || '', dirty: 0, ahead: 0 }
}

export function ProjectRepoRail({ projects, selectedId, onSelect }: ProjectRepoRailProps) {
  const checks = useGitChecks(s => s.checks)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')

  const filtered = useMemo(() => {
    const kw = query.trim().toLowerCase()
    if (!kw) return projects
    return projects.filter(p => {
      const meta = repoStatusMeta(p, checks)
      return `${p.name} ${meta.branch} ${p.defaultGroup}`.toLowerCase().includes(kw)
    })
  }, [projects, checks, query])

  if (!projects.length) return null

  return (
    <div className={styles.rail} role="group" aria-label={t('切换本地仓库')}>
      <div className={styles.pills}>
        {projects.map(project => {
          const meta = repoStatusMeta(project, checks)
          const active = project.id === selectedId
          const tip = [project.name, meta.branch, meta.label].filter(Boolean).join(' · ')
          return (
            <Tip key={project.id} content={tip}>
              <button
                type="button"
                className={styles.pill}
                aria-pressed={active}
                data-dirty={meta.dirty > 0 || undefined}
                onClick={() => onSelect(project.id)}
              >
                <span className={styles.dot} data-kind={meta.kind} aria-hidden="true" />
                <span className={styles.name}>{project.name}</span>
                {meta.label && <span className={styles.meta}>{meta.label}</span>}
              </button>
            </Tip>
          )
        })}
      </div>

      <Popover isOpen={open} onOpenChange={next => { setOpen(next); if (!next) setQuery('') }}>
        <Button type="button" size="xs" variant="ghost" className={styles.allBtn} aria-haspopup="dialog">
          <Search aria-hidden="true" size={12} />
          <span>{t('全部仓库')}</span>
          <ChevronDown aria-hidden="true" size={12} />
        </Button>
        <Popover.Content placement="bottom end" offset={6} className={styles.popover}>
          <Popover.Dialog aria-label={t('全部仓库')} className={styles.dialog}>
            <label className={styles.searchWrap}>
              <Search aria-hidden="true" size={13} className="shrink-0 text-muted" />
              <input
                type="search"
                value={query}
                autoFocus
                placeholder={t('搜索仓库或分支…')}
                aria-label={t('搜索仓库或分支')}
                className={styles.searchInput}
                onChange={e => setQuery(e.target.value)}
              />
            </label>
            <ScrollArea scrollbarSize="thin" viewportProps={{ size: 0, className: styles.popScroll }}>
              <div className={styles.popList}>
                {filtered.map(project => {
                  const meta = repoStatusMeta(project, checks)
                  const active = project.id === selectedId
                  return (
                    <button
                      key={project.id}
                      type="button"
                      className={styles.popItem}
                      data-active={active || undefined}
                      onClick={() => { onSelect(project.id); setOpen(false); setQuery('') }}
                    >
                      <span className={styles.popItemMain}>
                        <span className={styles.popItemName}>{project.name}</span>
                        {meta.branch && (
                          <span className={styles.popItemBranch}>
                            <GitBranch aria-hidden="true" size={11} />
                            <span>{meta.branch}</span>
                          </span>
                        )}
                      </span>
                      <span className={styles.popItemMeta} data-dirty={meta.dirty > 0 || undefined}>
                        {meta.label || t('干净')}
                      </span>
                    </button>
                  )
                })}
                {!filtered.length && <p className={styles.popEmpty}>{t('无匹配项目')}</p>}
              </div>
            </ScrollArea>
          </Popover.Dialog>
        </Popover.Content>
      </Popover>
    </div>
  )
}
