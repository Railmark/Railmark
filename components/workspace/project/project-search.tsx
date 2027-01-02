import { Search, SlidersHorizontal, X } from 'lucide-react'
import { useRef } from 'react'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Tip } from '@/components/ui/tip'
import { t } from '@/lib/i18n'
import type { Project } from '@/lib/mygo'
import { matchesProject, projectFilters, type ProjectFilter } from './project-summary'
import type { ProjectSession } from './use-project-session'
import styles from './project-search.module.scss'

export function ProjectSearch({ projects, stats, patch, query, filter, layout = 'toolbar' }: {
  projects: Project[]
  stats?: ProjectSession['stats']
  patch: ProjectSession['patch']
  query: string
  filter: ProjectFilter
  layout?: 'toolbar' | 'directory' | 'separate'
}) {
  const input = useRef<HTMLInputElement>(null)
  const compact = layout === 'directory'
  const trigger = (
    <SelectTrigger className={styles.filterPill} data-active={filter !== 'all'}>
      <SlidersHorizontal size={13} aria-hidden />
      <SelectValue className={compact ? 'sr-only' : styles.filterValue}>{projectFilters[filter]}</SelectValue>
    </SelectTrigger>
  )
  return (
    <div className={layout === 'separate' ? styles.separate : styles.compound} data-compact={compact || undefined}>
      <label className={styles.search}>
        <Search size={14} aria-hidden />
        <input aria-label={t('搜索项目')} ref={input} value={query} placeholder={compact ? t('搜索项目或路径') : t('搜索项目、路径或校验命令')}
          onChange={event => patch({ query: event.target.value, reading: false })} />
        {query && (
          <button type="button" aria-label={t('清空项目搜索')} onClick={() => {
            patch({ query: '', reading: false })
            input.current?.focus()
          }}><X size={14} aria-hidden /></button>
        )}
      </label>
      <Select className={styles.statusSelect} aria-label={t('按项目状态筛选')} value={filter} onValueChange={key => patch({ filter: key as ProjectFilter, reading: false })}>
        {compact ? <Tip content={projectFilters[filter]}>{trigger}</Tip> : trigger}
        <SelectContent className="min-w-44" align="end">
          {Object.entries(projectFilters).map(([key, name]) => (
            <SelectItem key={key} value={key} textValue={name}>
              {name}<span className="ms-auto font-mono text-xs text-muted">{stats && projects.filter(p =>
                matchesProject(p, stats, key as ProjectFilter, query)).length}</span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}
