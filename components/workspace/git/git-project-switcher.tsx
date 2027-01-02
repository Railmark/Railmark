'use client'

import { t } from '@/lib/i18n'
import { Popover } from '@heroui/react/popover'
import { Check, ChevronDown, Folder, FolderGit2 } from 'lucide-react'
import { useState } from 'react'
import type { Directory, Project } from '@/lib/mygo'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { OverflowTip, Tip } from '@/components/ui/tip'
import styles from './git-branch-rail.module.scss'

export interface GitProjectSwitcherProps {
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
  compact?: boolean
  compound?: boolean
  disabled?: boolean
}

function shortPath(path: string): string {
  const normalized = path.replace(/^\/(?:Users|home)\/[^/]+\//, '~/')
  const parts = normalized.split('/').filter(Boolean)
  return normalized.length > 34 && parts.length > 2 ? `…/${parts.slice(-2).join('/')}` : normalized
}

export function GitProjectSwitcher({
  projectId, projectName, path, remote, dirtyCount, conflicted,
  projects, onSelectProject, directories, activeDirectoryId, onDirectory,
  compact = false, compound = false, disabled = false,
}: GitProjectSwitcherProps) {
  const [open, setOpen] = useState(false)
  const list = projects && projects.length > 0
    ? projects
    : [{ id: projectId ?? 0, name: projectName, defaultGroup: '' }]
  const hasProjects = Boolean(projects && projects.length > 1 && onSelectProject)
  const statusBadge = conflicted
    ? { label: t('冲突'), tone: 'bg-danger-soft text-danger-soft-foreground' }
    : dirtyCount > 0
      ? { label: t('{0} 项变更', dirtyCount), tone: 'bg-warning-soft text-warning-soft-foreground' }
      : { label: t('无变更'), tone: 'bg-success-soft text-success-soft-foreground' }

  return (
    <Popover isOpen={open} onOpenChange={setOpen}>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        disabled={disabled}
        aria-label={t('切换本地项目')}
        title={`${projectName} · ${path}`}
        className={compact ? styles.projectPillCompact : compound ? styles.projectSwitcherCompound : styles.projectSwitcher}
      >
        <FolderGit2
          size={compact ? 13 : 14}
          aria-hidden="true"
          className="shrink-0 text-(--board-link,var(--git-highlight))"
        />
        <span className="min-w-0 flex-1 truncate text-xs font-semibold text-foreground">{projectName}</span>
        {!compact && (
          <span className={cn('shrink-0 rounded-full px-1.5 py-0.5 text-[10.5px] font-medium whitespace-nowrap', statusBadge.tone)}>
            {statusBadge.label}
          </span>
        )}
        <ChevronDown size={compact ? 12 : 13} aria-hidden="true" className="shrink-0 text-muted" />
      </Button>

      <Popover.Content placement="bottom start" offset={6} className="w-72 max-w-[calc(100vw-1.5rem)] p-0 overflow-hidden">
        <Popover.Dialog aria-label={t('切换本地项目')} className="p-2 text-xs">
          <div className="px-2 pb-1 text-[11px] font-semibold text-muted">{t('切换本地项目')}</div>
          <ScrollArea scrollbarSize="thin" viewportProps={{ size: 0, className: 'max-h-56' }}>
            <ul className="space-y-0.5">
              {list.map(item => {
                const active = projectId !== undefined ? item.id === projectId : item.name === projectName
                return (
                  <li key={item.id || item.name}>
                    <button
                      type="button"
                      aria-pressed={active}
                      disabled={disabled || (!hasProjects && !active)}
                      className={cn(
                        'flex w-full items-center gap-2 rounded-[10px] px-2 py-1.5 text-start transition-colors',
                        active ? 'bg-(--board-selected) font-semibold text-foreground' : 'text-foreground hover:bg-(--surface-row-hover)',
                      )}
                      onClick={() => {
                        setOpen(false)
                        if (!active && onSelectProject) onSelectProject(item.id)
                      }}
                    >
                      <FolderGit2 size={13} aria-hidden="true" className="shrink-0 text-(--board-link,var(--git-highlight))" />
                      <span className="min-w-0 flex-1 truncate">{item.name}</span>
                      {item.defaultGroup && (
                        <span className="max-w-20 shrink-0 truncate rounded-full bg-surface-secondary px-1.5 py-0.5 text-[10px] text-muted">
                          {item.defaultGroup}
                        </span>
                      )}
                      {active && <Check size={13} aria-hidden="true" className="shrink-0 text-(--git-highlight)" />}
                    </button>
                  </li>
                )
              })}
            </ul>
          </ScrollArea>

          {directories.length > 1 ? (
            <div className="mt-2 border-t border-(--wb-divider,var(--border-subtle)) pt-2">
              <div className="px-2 pb-1 text-[11px] font-semibold text-muted">{t('本地目录')}</div>
              <ul className="space-y-0.5">
                {directories.map(dir => {
                  const active = dir.id === activeDirectoryId
                  return (
                    <li key={dir.id}>
                      <Tip content={dir.path}>
                        <button
                          type="button"
                          aria-label={t('目录 {0}', dir.path)}
                          aria-pressed={active}
                          className={cn(
                            'flex w-full items-center gap-2 rounded-[10px] px-2 py-1 text-start font-mono text-[11px] transition-colors',
                            active ? 'bg-(--board-selected) font-semibold text-(--git-highlight)' : 'text-muted hover:bg-(--surface-row-hover) hover:text-foreground',
                          )}
                          onClick={() => {
                            setOpen(false)
                            if (!active) onDirectory(dir.id)
                          }}
                        >
                          <Folder size={12} aria-hidden="true" className="shrink-0" />
                          <span className="min-w-0 flex-1 truncate">{shortPath(dir.path)}</span>
                          {active && <Check size={12} aria-hidden="true" className="shrink-0" />}
                        </button>
                      </Tip>
                    </li>
                  )
                })}
              </ul>
            </div>
          ) : (
            <div className="mt-2 space-y-0.5 border-t border-(--wb-divider,var(--border-subtle)) px-2 pt-2 text-[11px] text-muted">
              <OverflowTip as="div" className="truncate font-mono" text={path}>{shortPath(path)}</OverflowTip>
              {remote && <OverflowTip as="div" className="truncate font-mono opacity-80">{remote}</OverflowTip>}
            </div>
          )}
        </Popover.Dialog>
      </Popover.Content>
    </Popover>
  )
}
