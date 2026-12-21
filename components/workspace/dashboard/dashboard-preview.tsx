import { ScrollViewport } from '@/components/ui/scroll-area'
import { t } from '@/lib/i18n'
import { ArrowLeft, ArrowUpRight, ChartNoAxesGantt, GitCommitVertical } from 'lucide-react'
import { useRef, useState } from 'react'
import { priorityLabel } from '@/lib/constants'
import { generation } from '@/lib/cloud/scope'
import type { Requirement } from '@/lib/mygo'
import { Button } from '@/components/ui/button'
import { SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { directionOf, directionTitle, type BoardView, type Preview, type Row } from './dashboard-data'
import { Direction, Health, IssueState, Person, useOwner } from './dashboard-parts'
import styles from './dashboard.module.scss'

interface Props {
  target: Preview
  row?: Row
  change: (target?: Preview) => void
  locate: (id: number, view: BoardView) => void
  onVersion: (id: number) => void
  onRequirement?: (item: Requirement) => void
}

export function DashboardPreview({ target, row, change, locate, onVersion, onRequirement }: Props) {
  const [open, setOpen] = useState(true)
  const after = useRef<() => void>(undefined)
  const close = (action?: () => void) => {
    const token = generation()
    after.current = action && (() => { if (generation() === token) action() })
    setOpen(false)
  }
  return <SheetContent className="flex min-h-0 w-[min(26rem,96vw)] flex-col"
    overlayState={{ isOpen: open, onOpenChange: next => { if (!next && open) close() } }}
    onCloseAutoFocus={() => {
      if (open) return
      change()
      const action = after.current
      after.current = undefined
      if (action) requestAnimationFrame(action)
    }}>
    <SheetHeader><SheetTitle>{target.issueId ? t('需求预览') : target.list === 'pending' ? t('未完成需求')
      : target.list === 'all' ? t('全部需求') : t('版本详情')}</SheetTitle></SheetHeader>
    {row ? <PreviewBody row={row} target={target} change={change}
      open={item => close(() => item && onRequirement ? onRequirement(item) : onVersion(row.version.id))}
      locate={view => close(() => locate(row.version.id, view))} />
      : <p role="status" className="p-4 text-xs">{t('版本已移出当前范围，请关闭后重新选择。')}</p>}
  </SheetContent>
}

function PreviewBody({ row, target, change, open, locate }: {
  row: Row, target: Preview, change: Props['change'], open: (item?: Requirement) => void, locate: (view: BoardView) => void
}) {
  const { version, items, pending } = row
  const owner = useOwner(version)
  const item = items.find(r => r.id === target.issueId)
  const scope = target.direction ? directionTitle(target.direction) : t('全部业务')
  const issues = target.list === 'pending' ? pending : [...pending, ...items.filter(r => r.state === 'done' || r.state === 'canceled')]
  if (target.issueId && !item) return <p role="status" className="p-4 text-xs">{t('需求已移出当前范围。')}</p>
  return <ScrollViewport key={item ? `issue-${item.id}` : target.list ?? 'version'} className={styles.preview}>
    {item ? <>
      <div className="flex items-center gap-3"><span className="font-mono">{item.key}</span><IssueState item={item} /></div>
      <h2>{item.title}</h2>
      <dl>
        <dt>{t('所属版本')}</dt><dd>{version.name}</dd>
        <dt>{t('业务线')}</dt><dd><Direction name={directionOf(item)} /></dd>
        <dt>{t('优先级')}</dt><dd>{priorityLabel(item.priority)}</dd>
        <dt>{t('经办人')}</dt><dd><Person name={item.assignee} /></dd>
        <dt>{t('关联项目')}</dt><dd>{[...new Set(item.projects.map(p => p.projectName))].join('、') || t('未关联')}</dd>
      </dl>
      {item.background && <p>{item.background}</p>}
      <div className="flex flex-wrap gap-2">
        <Button size="xs" variant="secondary" onClick={() => change({ ...target, issueId: undefined })}>
          <ArrowLeft />{target.list ? t('返回清单') : t('所属版本')}
        </Button>
        <Button size="xs" variant="outline" onClick={() => locate('schedule')}>{t('定位排期')}</Button>
        <Button size="xs" onClick={() => open(item)}>{t('打开需求详情')}<ArrowUpRight /></Button>
      </div>
    </> : target.list ? <>
      <h2>{version.name}</h2>
      <div className="mb-3 flex flex-wrap items-center gap-2 text-muted">
        <span>{scope}</span><span>{t('共')} {issues.length} {t('项')}</span>
        <Button size="xs" variant="ghost" className="ms-auto" onClick={() => change({ ...target, list: undefined })}>
          {t('版本详情')}<ArrowUpRight />
        </Button>
      </div>
      {!issues.length && <p role="status">{t('当前范围内没有符合条件的需求。')}</p>}
    </> : <>
      <Health version={version} />
      <h2>{version.name}</h2>
      {version.description && <p>{version.description}</p>}
      <dl>
        <dt>{t('版本负责人')}</dt><dd><Person name={owner} /></dd>
        <dt>{t('开始日期')}</dt><dd>{version.startDate || t('未定')}</dd>
        <dt>{t('计划发布')}</dt><dd>{version.releaseDate || t('未定')}</dd>
        <dt>{t('需求范围')}</dt><dd>{scope}</dd>
        <dt>{t('已完成')}</dt><dd>{row.done} / {row.total}</dd>
      </dl>
      <div className="flex flex-wrap gap-2">
        <Button size="xs" variant="secondary" onClick={() => locate('schedule')}><ChartNoAxesGantt />{t('定位排期')}</Button>
        <Button size="xs" variant="secondary" onClick={() => locate('list')}><GitCommitVertical />{t('在列表中查看')}</Button>
        <Button size="xs" onClick={() => open()}>{t('进入版本')}<ArrowUpRight /></Button>
      </div>
      <h3>{t('需求')} {items.length} {t('· 未完成')} {pending.length}</h3>
    </>}
    {!item && issues.map(issue =>
      <button key={issue.id} type="button" onClick={() => change({ ...target, issueId: issue.id })}>
        <span className="font-mono text-muted">{issue.key}</span><span className="min-w-0 flex-1">{issue.title}</span>
        <IssueState item={issue} />
      </button>)}
  </ScrollViewport>
}
