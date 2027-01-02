import { t } from '@/lib/i18n'
import { ChevronDown, FolderTree, Terminal } from 'lucide-react'
import { useState } from 'react'
import { groupProjectsByParent } from '@/lib/project-directory-groups'
import { readableError } from '@/lib/utils'
import { useWorkspace } from '@/lib/workspace-store'
import type { Project } from '@/lib/mygo'
import { Toggle } from '@/components/ui/toggle'
import { Tip } from '@/components/ui/tip'
import { ProjectRow } from './project-library-row'
import { ProjectSearch } from './project-search'
import { ProjectSortableList } from './project-sortable-list'
import { useInspectProjects } from './use-inspect-projects'
import type { ProjectSession } from './use-project-session'
import styles from './project-library.module.scss'

export function ProjectDirectoryHeader({ session, projects, grouped }: {
  session: ProjectSession
  projects: Project[]
  grouped: boolean
}) {
  const { state, stats, patch } = session
  const [saving, setSaving] = useState(false)
  const groups = groupProjectsByParent(projects)

  async function changeGrouping(value: boolean) {
    if (saving) return
    setSaving(true)
    try {
      await useWorkspace.getState().setProjectGrouping(value)
    } catch (reason) {
      useWorkspace.setState({ error: t('无法保存目录分组。{0}', readableError(reason)) })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className={styles.seamlessListHead}>
      <ProjectSearch layout="directory" projects={projects} stats={stats} query={state.query} filter={state.filter} patch={patch} />
      {groups.size > 0 && (
        <Tip content={t('按目录分组')}>
          <Toggle size="sm" pressed={grouped} disabled={saving} aria-busy={saving}
            aria-label={t('按目录分组')}
            className="ms-auto h-6 min-w-6 rounded-full px-1.5 text-xs"
            onPressedChange={value => void changeGrouping(value)}>
            <FolderTree size={13} aria-hidden />
          </Toggle>
        </Tip>
      )}
    </div>
  )
}

// Keep labels stable when a search temporarily hides a namesake.
function folderLabel(path: string, paths: string[]) {
  const parts = path.split('/')
  for (let i = parts.length - 1; i > 0; i--) {
    const suffix = parts.slice(i).join('/')
    if (suffix && !paths.some(other => other !== path && other.endsWith('/' + suffix))) return suffix
  }
  return path
}

export function ProjectDirectory({ session, projects, grouped }: {
  session: ProjectSession, projects: Project[], grouped: boolean
}) {
  useInspectProjects(projects)
  const { visible, stats, state, select, project } = session
  const groups = groupProjectsByParent(projects)
  const paths = [...groups.keys()]
  const ids = new Set(visible.map(p => p.id))
  const folders = grouped ? [...groups].map(([path, items]) => ({
    path, rows: items.filter(p => ids.has(p.id)),
  })).filter(folder => folder.rows.length) : []
  const groupedIds = new Set(folders.flatMap(folder => folder.rows.map(p => p.id)))
  const remaining = visible.filter(p => !groupedIds.has(p.id))
  const missing = visible.filter(p => !p.verifyCommand.trim()).length
  const canDrag = !state.query.trim() && state.filter === 'all'

  function list(label: string, rows: Project[]) {
    return (
      <ProjectSortableList label={label} projects={projects} groupProjects={rows} selectedId={state.reading ? project?.id : undefined}
        canDrag={canDrag} onOpen={id => select(id, 'directory')}>
        {p => <ProjectRow key={p.id} current={project?.id === p.id} project={p} count={stats.get(p.id)?.versions.size ?? 0} />}
      </ProjectSortableList>
    )
  }

  return (
    <aside aria-label={t('项目导航')} className={styles.directory}>
      {!folders.length && visible.length > 0 && (
        <div className={styles.dirSectionHead}>
          <span>{t('本地仓库')}</span>
          <span className="font-mono tabular-nums">{visible.length}</span>
        </div>
      )}
      {folders.map(({ path, rows }) => (
        <details className={styles.folder} key={path} open>
          <Tip content={path}>
            <summary>
              <ChevronDown size={13} aria-hidden />
              <span className="truncate font-mono">{folderLabel(path, paths)}</span>
              <span className="ms-auto font-mono">{rows.length}</span>
            </summary>
          </Tip>
          {list(path, rows)}
        </details>
      ))}
      {remaining.length > 0 && list(t('项目列表'), remaining)}
      {missing > 0 && (
        <div className={styles.legend}>
          <Terminal size={13} aria-hidden className="text-warning-soft-foreground shrink-0" />
          {t('未配置校验命令')}<span className="ms-auto font-mono">{t('{0} 个项目', missing)}</span>
        </div>
      )}
    </aside>
  )
}
