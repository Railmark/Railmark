import { t } from '@/lib/i18n'
import { ChevronDown, FolderTree, Terminal } from 'lucide-react'
import { useState } from 'react'
import { groupProjectsByParent } from '@/lib/project-directory-groups'
import { readableError } from '@/lib/utils'
import { useWorkspace } from '@/lib/workspace-store'
import type { Project } from '@/lib/mygo'
import { ErrorLine } from '@/components/ui/form-parts'
import { Toggle } from '@/components/ui/toggle'
import { ProjectRow } from './project-library-row'
import { ProjectSortableList } from './project-sortable-list'
import type { ProjectSession } from './use-project-session'
import styles from './project-library.module.scss'

export function ProjectDirectoryHeader({ session, projects, grouped }: {
  session: ProjectSession
  projects: Project[]
  grouped: boolean
}) {
  const { visible } = session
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
      <h2 className="truncate text-xs font-semibold text-muted">
        {visible.length === projects.length ? t('全部项目') : t('匹配项目')}
      </h2>
      <span className="font-mono text-xs text-muted">{visible.length}</span>
      {groups.size > 0 && (
        <Toggle size="sm" pressed={grouped} disabled={saving} aria-busy={saving}
          aria-label={t('按目录分组')} title={t('按目录分组')}
          className="ms-auto h-6 min-w-6 rounded-full px-1.5 text-xs"
          onPressedChange={value => void changeGrouping(value)}>
          <FolderTree size={13} aria-hidden />
        </Toggle>
      )}
    </div>
  )
}

export function ProjectDirectory({ session, projects, grouped, hideHeading }: {
  session: ProjectSession, projects: Project[], grouped: boolean, hideHeading?: boolean
}) {
  const { visible, stats, state, select, project } = session
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const groups = groupProjectsByParent(projects)
  const ids = new Set(visible.map(p => p.id))
  const folders = grouped ? [...groups].map(([path, items]) => ({
    path, rows: items.filter(p => ids.has(p.id)),
  })).filter(folder => folder.rows.length) : []
  const groupedIds = new Set(folders.flatMap(folder => folder.rows.map(p => p.id)))
  const remaining = visible.filter(p => !groupedIds.has(p.id))
  const missing = visible.filter(p => !p.verifyCommand.trim()).length
  const canDrag = !state.query.trim() && state.filter === 'all'

  async function changeGrouping(value: boolean) {
    if (saving) return
    setSaving(true)
    setError('')
    try {
      await useWorkspace.getState().setProjectGrouping(value)
    } catch (reason) {
      setError(t('无法保存目录分组。{0}', readableError(reason)))
    } finally {
      setSaving(false)
    }
  }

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
      {!hideHeading && (
        <div className={styles.heading}>
          <h2>{visible.length === projects.length ? t('全部项目') : t('匹配项目')}</h2>
          <span className="font-mono text-muted">{visible.length}</span>
          {groups.size > 0 && (
            <Toggle size="sm" pressed={grouped} disabled={saving} aria-busy={saving}
              className="ms-auto gap-1.5 rounded-full text-xs" onPressedChange={value => void changeGrouping(value)}>
              <FolderTree size={13} aria-hidden />{t('按目录分组')}
            </Toggle>
          )}
        </div>
      )}
      <ErrorLine message={error} />
      {folders.map(({ path, rows }) => (
        <details className={styles.folder} key={path + ':' + state.query} open>
          <summary title={path}>
            <ChevronDown size={13} aria-hidden />
            <span className="truncate font-mono">{path.replace(/^\/(?:Users|home)\/[^/]+/, '~')}</span>
            <span className="ms-auto font-mono">{rows.length}</span>
          </summary>
          <div className={styles.children}>{list(path, rows)}</div>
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
