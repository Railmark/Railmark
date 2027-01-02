'use client'

import { ScrollArea } from '@/components/ui/scroll-area'
import { t } from '@/lib/i18n'
import { GitBranchPlus, Table2 } from 'lucide-react'
import { useLayoutEffect, useMemo, useRef, type CSSProperties, type KeyboardEvent } from 'react'
import type { Project, Requirement, Version } from '@/lib/mygo'
import type { GitRequest } from '@/lib/types'
import { useWorkspace } from '@/lib/workspace-store'
import { OverflowTip, Tip } from '@/components/ui/tip'
import { Meter } from '../dashboard/dashboard-parts'
import { EmptyPanel } from '../shared/empty-panel'
import { matrixSchedule, projectMatrixData, selectedCell, type MatrixCell } from './project-matrix-data'
import { MatrixDetail } from './project-matrix-detail'
import { projectGroup } from './project-summary'
import styles from './project-matrix.module.scss'

export interface MatrixProps {
  projects: Project[]
  versions: Version[]
  requirements: Requirement[]
  project: Project
  versionId?: number
  directoryId?: number
  onDirectory?: (id: number) => void
  onSelect: (projectId: number, versionId: number) => void
  onVersion: (id: number) => void
  onEdit: (project: Project) => void
  onRequirement: (item: Requirement) => void
  onGit: (request: GitRequest) => void
  onProject: (id: number) => void
}

function Repository({ project, onProject }: Pick<MatrixProps, 'project' | 'onProject'>) {
  const { directories, name, id } = project
  const path = directories.length > 1 ? t('{0} 个目录', directories.length) : directories[0]?.path || t('未绑定目录')
  return (
    <button type="button" id={`project-link-${id}`} onClick={() => onProject(id)}
      aria-label={t('查看项目 {0}', name)} className={styles.repository}>
      <span className="flex items-center gap-1.5">
        <OverflowTip as="strong" className="grow truncate">{name}</OverflowTip>
        <span className={styles.repoGroup}>{projectGroup(project.defaultGroup)}</span>
      </span>
      <span className="flex min-w-0 items-center gap-1 text-muted">
        <span className={styles.groupMobile}>{projectGroup(project.defaultGroup)}</span>
        <OverflowTip className="min-w-0 truncate font-mono" text={path}>
          {path.replace(/^\/(?:Users|home)\/[^/]+/, '~')}
        </OverflowTip>
      </span>
    </button>
  )
}

function ProgressCell({ cell, selected, project, onSelect }: Pick<MatrixProps, 'project' | 'onSelect'> & {
  cell: MatrixCell, selected: boolean
}) {
  const { version, done, total, missing } = cell
  const label = t('{0} · {1}，已完成 {2} 条，共 {3} 条', project.name, version.name, done, total)
    + (missing.length ? t('，{0} 条分支待绑定', missing.length) : '')
  return (
    <button type="button" className={styles.progress} aria-label={label} aria-pressed={selected}
      data-complete={done === total && total > 0} onClick={() => onSelect(project.id, version.id)}>
      <span className={styles.amount} data-complete={done === total}>
        <Meter done={done} total={total} />
        <span className="shrink-0 font-mono">{done}<span className="text-muted">/</span>{total}</span>
        {missing.length > 0 && (
          <Tip content={missing.map(item => item.key).join('、') + t(' 分支待绑定')}>
            <span className={styles.warning}>
              <GitBranchPlus size={13} aria-hidden />
            </span>
          </Tip>
        )}
      </span>
    </button>
  )
}

// Skip empty intersections while moving between the buttons in a row or column.
function moveFocus(event: KeyboardEvent<HTMLTableElement>) {
  if (event.altKey || event.ctrlKey || event.metaKey || !(event.target instanceof HTMLButtonElement)) return
  const dx = Number(event.key === 'ArrowRight') - Number(event.key === 'ArrowLeft')
  const dy = Number(event.key === 'ArrowDown') - Number(event.key === 'ArrowUp')
  if (!dx && !dy) return
  const from = event.target.closest('td,th') as HTMLTableCellElement
  const rows = event.currentTarget.rows
  let y = from.closest('tr')!.rowIndex + dy, x = from.cellIndex + dx
  while (rows[y]?.cells[x]) {
    const next = rows[y].cells[x].querySelector('button')
    if (next) {
      event.preventDefault()
      next.focus()
      break
    }
    x += dx
    y += dy
  }
}

export function ProjectMatrix(props: MatrixProps) {
  const { projects, versions, requirements, project, versionId, onSelect, onProject } = props
  const mode = useWorkspace(s => s.data?.versionSortMode ?? 'custom')
  const { columns, rows } = useMemo(() => projectMatrixData(projects, versions, requirements, mode),
    [projects, versions, requirements, mode])
  const selected = selectedCell(rows, project.id, versionId)
  const frame = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const viewport = frame.current
    const button = viewport?.querySelector<HTMLButtonElement>('button[aria-pressed=true]')
    const rowHeader = button?.closest('tr')?.querySelector('th')
    if (!viewport || !button || !rowHeader) return
    button.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    // Resizing or opening the sidebar can hide the selected column behind the frozen one.
    const observer = new ResizeObserver(() => {
      if (!viewport.clientWidth) return
      const cell = button.getBoundingClientRect()
      const left = rowHeader.getBoundingClientRect().right
      const right = viewport.getBoundingClientRect().left + viewport.clientLeft + viewport.clientWidth
      if (cell.left < left) viewport.scrollLeft -= Math.ceil(left - cell.left)
      else if (cell.right > right) viewport.scrollLeft += Math.ceil(cell.right - right)
    })
    observer.observe(viewport)
    return () => observer.disconnect()
  }, [project.id, selected?.version.id, mode])

  if (!columns.length) {
    return (
      <EmptyPanel icon={<Table2 size={18} />} title={t('暂无进行中版本')}
        body={t('新建或重开版本后，可在这里按项目查看需求进度。')} />
    )
  }

  return (
    <div className={styles.wrap}>
      <div className={styles.grid} data-has-inspector={Boolean(selected)}>
        <div className={`table-root--primary ${styles.tray}`}>
          <ScrollArea bothAxes scrollbarSize="thin" className={styles.frameScroll}
            viewportProps={{ ref: frame, size: 0, className: styles.frame }}>
            <table aria-label={t('仓库在各进行中版本的需求完成进度')} onKeyDown={moveFocus}
              style={{ '--columns': columns.length } as CSSProperties}>
              <colgroup><col className={styles.first} /><col span={columns.length} /></colgroup>
              <thead>
                <tr>
                  <th scope="col" className={styles.guide} aria-label={t('仓库与分组')}>
                    <strong>{t('仓库与分组')}</strong>
                    <span className={styles.legend}>
                      <span>{t('已完成 / 总数')}</span><span>{t('— 未关联')}</span>
                      <span className="inline-flex items-center gap-1">
                        <GitBranchPlus size={13} aria-hidden />{t('分支待绑定')}
                      </span>
                    </span>
                  </th>
                  {columns.map(version => (
                    <th key={version.id} scope="col" data-active={version.id === selected?.version.id}>
                      <OverflowTip as="strong" className="block truncate px-2">{version.name}</OverflowTip>
                      <span className={styles.schedule} data-late={version.health === 'off_track'}>
                        {matrixSchedule(version)}
                      </span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {projects.map(item => {
                  const row = rows.get(item.id)!
                  return (
                    <tr key={item.id} data-active={item.id === project.id}>
                      <th scope="row"><Repository project={item} onProject={onProject} /></th>
                      {columns.map(version => {
                        const cell = row.get(version.id)
                        return (
                          <td key={version.id} data-active={version.id === selected?.version.id}>
                            {cell ? (
                              <ProgressCell project={item} cell={cell} selected={cell === selected} onSelect={onSelect} />
                            ) : (
                              <span className="text-muted">
                                <span aria-hidden>—</span><span className="sr-only">{t('未关联')}</span>
                              </span>
                            )}
                          </td>
                        )
                      })}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </ScrollArea>
        </div>
        {selected ? (
          <div className={styles.inspector}>
            <MatrixDetail {...props} key={project.id} cell={selected} />
          </div>
        ) : (
          <div className={styles.inspector}>
            <div className={styles.emptyInspector}>
              <p role="status" className="text-xs text-muted wrap-anywhere">
                {project.name} {t('暂未关联进行中版本的需求')}
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
