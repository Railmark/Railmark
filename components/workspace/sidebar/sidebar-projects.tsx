import { t } from '@/lib/i18n'
import { Braces, ChevronRight, FileText, FolderGit2, PanelsTopLeft, Server } from 'lucide-react'
import { useEffect, useId, useState } from 'react'
import type { Project, Requirement } from '@/lib/mygo'
import { groupProjectsByParent } from '@/lib/project-directory-groups'
import { Button } from '@/components/ui/button'
import { SidebarMenuButton, SidebarMenuItem } from '@/components/ui/sidebar-items'
import { projectGroup } from '../project/project-summary'
import styles from './sidebar.module.scss'

interface ProjectLinks {
  projects: Project[]
  current: number
  onOpen: (id: number) => void
}

export function SidebarProjects({ projects, current, active, tree, onOpen, onProjects }: ProjectLinks & {
  active: boolean
  tree: boolean
  onProjects: () => void
}) {
  const [expanded, setExpanded] = useState(true)
  const id = useId()
  const showTree = tree && projects.length > 0
  useEffect(() => {
    if (active) setExpanded(true)
  }, [active, current])

  return (
    <SidebarMenuItem>
      <div className={styles.projectRoot}>
        <SidebarMenuButton tooltip={t('本地项目')} isActive={active} aria-current={active && !(showTree && current && expanded) ? 'page' : undefined}
          aria-label={t('本地项目')} className={showTree ? 'pe-8' : undefined} onClick={onProjects}>
          <FolderGit2 /><span>{t('本地项目')}</span>
          <span className={styles.counter} title={t('{0} 个项目', projects.length)}>{projects.length}</span>
        </SidebarMenuButton>
        {showTree && (
          <Button type="button" size="icon-xs" variant="ghost" aria-expanded={expanded} aria-controls={id}
            aria-label={t('项目目录树')} onClick={() => setExpanded(open => !open)}>
            <ChevronRight className={expanded ? 'rotate-90' : undefined} />
          </Button>
        )}
      </div>
      {showTree && <div id={id} hidden={!expanded}>
        {expanded && <ProjectTree projects={projects} current={current} onOpen={onOpen} />}
      </div>}
    </SidebarMenuItem>
  )
}

function ProjectTree({ projects, current, onOpen }: ProjectLinks) {
  const groups = groupProjectsByParent(projects)
  const groupedIds = new Set([...groups.values()].flatMap(group => group.map(project => project.id)))
  const entries = Array.from(groups)
  const singleSynthetic = entries.length === 1 && /mock|tmp|temp/i.test(entries[0][0])
  return (
    <ul className={styles.tree}>
      {entries.map(([parent, children]) => (
        <ProjectFolder key={parent} parent={parent} label={singleSynthetic ? t('本地仓库') : undefined}
          defaultExpanded={entries.length === 1} projects={children} current={current} onOpen={onOpen} />
      ))}
      {projects.filter(project => !groupedIds.has(project.id)).map(project => (
        <ProjectLeaf key={project.id} project={project} active={project.id === current} onOpen={onOpen} />
      ))}
    </ul>
  )
}

function ProjectFolder({ parent, label, defaultExpanded = false, projects, current, onOpen }: ProjectLinks & { parent: string, label?: string, defaultExpanded?: boolean }) {
  const id = useId()
  const selected = projects.some(project => project.id === current)
  const [expanded, setExpanded] = useState(selected || defaultExpanded)
  useEffect(() => {
    if (selected) setExpanded(true)
  }, [current, selected])

  const folderName = label || parent.split('/').at(-1) || parent
  return (
    <li>
      <SidebarMenuButton aria-expanded={expanded} aria-controls={id} isActive={selected && !expanded}
        onClick={() => setExpanded(open => !open)}>
        <span className="truncate" title={parent}>{folderName}</span>
        <span className={styles.counter}>{projects.length}</span>
        <ChevronRight className={expanded ? 'rotate-90' : undefined} />
      </SidebarMenuButton>
      <ul id={id} hidden={!expanded} className={styles.tree}>
        {expanded && projects.map(project => (
          <ProjectLeaf key={project.id} project={project} active={project.id === current} onOpen={onOpen} />
        ))}
      </ul>
    </li>
  )
}

function ProjectLeaf({ project, active, onOpen }: { project: Project, active: boolean, onOpen: (id: number) => void }) {
  return (
    <li>
      <SidebarMenuButton tooltip={t('本地项目')} isActive={active} aria-label={t('打开项目 {0}', project.name)} aria-current={active ? 'page' : undefined}
        onClick={() => onOpen(project.id)}>
        <span className="truncate" title={project.name}>{project.name}</span>
        <span className={styles.counter} title={t('目录数')}>{project.directories.length}</span>
      </SidebarMenuButton>
    </li>
  )
}

const groupIcons = new Map([['frontend', PanelsTopLeft], ['backend', Server], ['docs', FileText]])

export function QuickProjects({ projects, current, onOpen, requirements, onProjects }: ProjectLinks & {
  requirements: Requirement[]
  onProjects: () => void
}) {
  const [all, setAll] = useState(false)
  if (!projects.length) {
    return <Button type="button" variant="ghost" size="sm" className="w-full text-xs text-muted" onClick={onProjects}>
      <FolderGit2 />{t('前往本地项目')}
    </Button>
  }

  const stats = new Map(projects.map(item => [item.id, { item, latest: 0, pending: 0 }]))
  for (const issue of requirements) {
    if (issue.parentId) continue
    for (const id of new Set(issue.projects.map(link => link.projectId))) {
      const summary = stats.get(id)
      if (!summary) continue
      summary.latest = Math.max(summary.latest, Date.parse(issue.updatedAt) || 0)
      if (issue.state !== 'done' && issue.state !== 'canceled') summary.pending++
    }
  }
  const rows = [...stats.values()].sort((a, b) => b.latest - a.latest)
  const visible = all ? rows : rows.slice(0, 4)
  const selected = stats.get(current)
  if (!all && selected && !visible.includes(selected)) visible[3] = selected

  return (
    <div className="grid min-w-0 gap-0.5">
      {visible.map(({ item, pending }) => {
        const Icon = groupIcons.get(item.defaultGroup) ?? Braces
        return (
          <SidebarMenuButton key={item.id} className={styles.quickProject} isActive={current === item.id}
            aria-label={t('打开项目 {0}', item.name)} aria-current={current === item.id ? 'page' : undefined}
            onClick={() => onOpen(item.id)}>
            <span className="grid size-8 shrink-0 place-items-center rounded-lg border border-border bg-surface">
              <Icon className="size-4" />
            </span>
            <span className="grid min-w-0 flex-1 gap-0.5 text-start">
              <strong className="truncate font-medium text-foreground" title={item.name}>{item.name}</strong>
              <span className="truncate text-[11px] text-muted">{projectGroup(item.defaultGroup)} · {t('{0} 个目录', item.directories.length)}</span>
            </span>
            <span className="shrink-0 text-[11px] text-muted">{pending} {t('项未完成')}</span>
          </SidebarMenuButton>
        )
      })}
      {rows.length > 4 && (
        <Button type="button" variant="ghost" size="xs" aria-expanded={all} className="text-muted" onClick={() => setAll(!all)}>
          {all ? t('收起项目') : t('显示全部 {0} 个项目', rows.length)}
        </Button>
      )}
    </div>
  )
}
