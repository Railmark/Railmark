import { t } from '@/lib/i18n'
import { Archive, ArrowDownWideNarrow, ChevronDown, CircleAlert, CircleDot, FolderGit2, Package, Pin } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { dateLabel, dueLabel, needsAttention, type Preview, type Row } from './dashboard-data'
import { Directions, Fold, Health, IssueColumns, IssueRow, Meter, Person, previewLimit, useOwner } from './dashboard-parts'
import styles from './dashboard-versions.module.scss'

interface Props {
  rows: Row[]
  today: string
  selected: number
  byDate: boolean
  ongoing: boolean
  archived: boolean
  expanded: boolean
  showAll: boolean
  onSort: () => void
  onOngoing: () => void
  onArchive: () => void
  onToggle: (id: number) => void
  preview: (target: Preview) => void
  onVersion: (id: number) => void
}

function VersionItem({ row, today, selected, expanded, onToggle, onVersion, preview }:
  Pick<Props, 'today' | 'selected' | 'expanded' | 'onToggle' | 'onVersion' | 'preview'> & { row: Row }) {
  const { version, pending, items, done, total, projects } = row
  const { id, name } = version
  const owner = useOwner(version)
  const active = selected === id
  const open = expanded && active && total > 0
  const Icon = version.pinned ? Pin : version.health === 'off_track' ? CircleAlert : Package
  return <li className={styles.release} data-active={active}>
    <div className={styles.date}><strong>{dateLabel(version.releaseDate)}</strong>{dueLabel(version, today)}</div>
    <span className={styles.node}><Icon size={14} aria-hidden /></span>
    <div className="min-w-0">
      <div className={styles.summary}>
        <button type="button" className="min-w-0 flex-1 text-start" aria-label={name} data-version={id} onClick={() => onVersion(id)}>
          <span className={`${styles.rowBody} grid w-full min-w-0 items-center`}>
            <span className="min-w-0">
              <span className={styles.title}>
                <span title={name} className={styles.versionName}>{name}</span>
                {(needsAttention(row) || version.state === 'released') && <Health version={version} />}
              </span>
              <span className={styles.meta} data-empty={!total}>
                <span>{dateLabel(version.releaseDate)}</span><Directions row={row} />
                {projects.size > 0 && (
                  <Tooltip delayDuration={220}>
                    <TooltipTrigger asChild>
                      <span className="min-w-0 truncate" title={[...projects.values()].join(' · ')}>{[...projects.values()].join(' · ')}</span>
                    </TooltipTrigger>
                    <TooltipContent side="bottom" align="start" sideOffset={6} collisionPadding={12} showArrow={false} className="max-w-80">
                      <div className="space-y-1 py-0.5 text-xs">
                        <p className="text-[11px] font-medium text-muted-foreground">{t('本地项目')} · {projects.size}</p>
                        <ul className="space-y-0.5 font-mono">
                          {[...projects.values()].map(repo => <li key={repo} className="break-all">{repo}</li>)}
                        </ul>
                      </div>
                    </TooltipContent>
                  </Tooltip>
                )}
              </span>
            </span>
            <span className={styles.amount} data-progress>
              {total ? <><span><span>{t('已完成')}</span><span className="font-mono">{done} / {total}</span></span><Meter done={done} total={total} /></> : t('暂无需求')}
            </span>
            <Person name={owner} compact />
          </span>
        </button>
        {total > 0 ? <Button size="icon-xs" variant="ghost" aria-expanded={open} aria-controls={`version-preview-${id}`}
          aria-label={t('{0} {1} 需求预览', open ? t('收起') : t('展开'), name)} onClick={() => onToggle(id)}>
          <ChevronDown aria-hidden className={`rm-chevron ${open ? '' : '-rotate-90'}`} />
        </Button> : <span aria-hidden />}
      </div>
      {total > 0 && <Fold open={open} id={`version-preview-${id}`}>
        <div className={styles.preview}>
          <IssueColumns row={row} preview={preview} />
          {(pending.length ? pending : items).slice(0, previewLimit).map(item => <IssueRow key={item.id}
            source="list" item={item} onClick={() => preview({ versionId: id, issueId: item.id })} />)}
        </div>
      </Fold>}
    </div>
  </li>
}

function GroupToggle({ released, count, open, toggle }: {
  released?: boolean, count: number, open: boolean, toggle: () => void
}) {
  const Icon = released ? Archive : CircleDot
  return <div className={styles.groupHeader}>
    <button type="button" className={styles.groupToggle} aria-expanded={open}
      aria-controls={released ? 'dashboard-released' : 'dashboard-ongoing'} onClick={toggle}>
      <Icon size={14} aria-hidden />
      {released ? t('已发布版本') : t('进行中版本')} <span className="font-mono">{count}</span>
      <ChevronDown size={14} aria-hidden className={`rm-chevron ${open ? '' : '-rotate-90'}`} />
    </button>
  </div>
}

export function DashboardVersions(props: Props) {
  const { rows, byDate, showAll, ongoing, archived, onOngoing, onArchive, onSort } = props
  const sorted = byDate ? [...rows].sort((a, b) =>
    (a.version.releaseDate || 'z').localeCompare(b.version.releaseDate || 'z')) : rows
  const past = sorted.filter(row => row.version.state === 'released')
  const grouped = showAll && past.length > 0 && past.length < rows.length
  const current = grouped ? sorted.filter(row => row.version.state === 'open') : sorted
  const render = (row: Row) => <VersionItem key={row.version.id} {...props} row={row} />
  return <Card variant="default" role="region" aria-label={t('版本进度')} className={styles.progress}>
    <div className={styles.heading}>
      <h2>{t('版本进度')}</h2><span className="flex-1 font-mono text-muted">{rows.length}</span>
      <Button size="xs" variant="ghost" onClick={onSort} aria-pressed={byDate}>
        <ArrowDownWideNarrow />{byDate ? t('按发布日期') : t('跟随侧栏排序')}
      </Button>
    </div>
    {grouped && <GroupToggle count={current.length} open={ongoing} toggle={onOngoing} />}
    <Fold open={!grouped || ongoing} id="dashboard-ongoing">
      <ol aria-label={t('版本进度时间线')}>{current.map(render)}</ol>
    </Fold>
    {grouped && <>
      <GroupToggle released count={past.length} open={archived} toggle={onArchive} />
      <Fold open={archived} id="dashboard-released"><ol aria-label={t('已发布版本')}>{past.map(render)}</ol></Fold>
    </>}
  </Card>
}

export function DashboardGuide({ onProjects, onPickProject, projectCount }: {
  onProjects: () => void, onPickProject?: () => void, projectCount: number
}) {
  return <ol className={styles.guide} aria-label={t('版本启航时间线')}>
    <li><Package aria-hidden size={18} /><div className="flex-1"><h2>{t('新建迭代版本')}</h2>{t('设定发布日期，集中管理需求与交付进度。')}</div></li>
    <li><FolderGit2 aria-hidden size={18} /><div className="flex-1"><h2>{projectCount ? t('本地项目已就绪') : t('暂无本地项目')}</h2>{t('关联 Git 目录后，可为需求选择交付仓库。')}</div>
      <Button size="xs" variant="outline" onClick={projectCount ? onProjects : onPickProject ?? onProjects}>{projectCount ? t('查看项目库') : t('导入项目目录')}</Button></li>
  </ol>
}
