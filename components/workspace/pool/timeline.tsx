import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { TriangleAlert } from 'lucide-react'
import type { Version } from '../../../lib/mygo'
import { outside } from '../../../lib/planning/workspace'
import { Button } from '../../ui/button'
import { Toggle } from '../../ui/toggle'
import { Health, Person, useOwner } from '../dashboard/dashboard-parts'
import { timeScale, type Method } from './planning'
import styles from './timeline.module.scss'

const md = (date: string) => date.slice(5).replace('-', '/')
const choices = { keep: '保留并标记', clear: '清空越界日期', clamp: '移到最近边界' } as const

function SelectedVersion({ version }: { version: Version }) {
  const owner = useOwner(version)
  return <div className={styles.selected}>
    <span className="truncate" title={version.name}>{version.name.split(' ')[0]}</span>
    <Health version={version} />
    {owner && <><span className="border-s border-separator ps-3">版本负责人</span><Person name={owner} /></>}
  </div>
}

export function ConflictLink() {
  return <Button type="button" size="xs" variant="ghost" className="me-auto text-warning-soft-foreground"
    onClick={e => {
      const group = e.currentTarget.closest('section')?.querySelector<HTMLElement>('[aria-label="越界日期处理方式"]')
      group?.parentElement?.scrollIntoView({ block: 'center' })
      group?.querySelector('button')?.focus({ preventScroll: true })
    }}><TriangleAlert aria-hidden />查看越界选项</Button>
}

export function DateConflict({ version, items, method, choose, disabled }: {
  version?: Version, items: { key: string, plannedDate?: string }[], method: Method,
  choose: (method: Method) => void, disabled?: boolean
}) {
  if (!version) return null
  const conflicts = items.filter(item => outside(item.plannedDate || '', version))
  if (!conflicts.length) return null
  const { key, plannedDate: date = '' } = conflicts[0]
  const limit = date < version.startDate ? '早于开始日期 ' + version.startDate : '晚于发布日期 ' + version.releaseDate
  return <div className={styles.warning}>
    <span><TriangleAlert size={14} aria-hidden />
      {conflicts.length === 1 ? `${key} 的计划日 ${date} ${limit}` : `${conflicts.length} 条计划日超出版本窗口`}
    </span>
    <div role="group" aria-label="越界日期处理方式">
      {Object.entries(choices).map(([key, label]) => <Toggle key={key} size="sm" pressed={method === key} disabled={disabled}
        onPressedChange={() => choose(key as Method)}>{label}</Toggle>)}
    </div>
  </div>
}

export function Timeline({ versions, value, plans, onChange, disabled, reset }: {
  versions: Version[], value: number, plans: string[], onChange: (id: number) => void, disabled?: boolean, reset?: ReactNode
}) {
  const graph = useRef<HTMLSpanElement>(null)
  const [width, setWidth] = useState(350)
  const open = versions.filter(v => v.state === 'open')
  const selected = open.find(v => v.id === value)
  const { points, ticks, label, position, period } = timeScale(open, plans, width)
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width))
    if (graph.current) observer.observe(graph.current)
    return () => observer.disconnect()
  }, [open.length])
  if (!open.length) return <p className="py-3 text-muted">暂无进行中版本，可以先保留在待排期队列。</p>
  return <section className={styles.chart} aria-label="安排版本">
    <header><h3 className="me-auto">安排版本</h3>{selected ? <SelectedVersion version={selected} /> :
      <span className="text-muted">{reset ? '待排期' : '可选'}</span>}{reset}</header>
    <div className={styles.row} aria-hidden>
      <span>目标版本</span><span>起止日期</span>
      <span className={styles.track} ref={graph}>{ticks.map(day =>
        <span key={day} className={styles.tick} data-plan={points.includes(day)} style={{ left: position(day) + '%' }}>{label(day)}</span>)}</span>
    </div>
    {open.map(v => {
      const { startDate, releaseDate } = v
      const start = startDate || releaseDate
      const end = releaseDate || startDate
      const range = startDate && releaseDate ? md(startDate) + ' – ' + md(releaseDate)
        : startDate ? md(startDate) + ' 开始' : releaseDate ? md(releaseDate) + ' 发布' : '未定日期'
      return <button key={v.id} className={styles.row} type="button" aria-pressed={value === v.id} disabled={disabled}
        aria-label={`选择 ${v.name}，${startDate || '未定开始日期'} 至 ${releaseDate || '未定发布日期'}`}
        onClick={() => onChange(v.id)}>
        <span className={styles.version}><i /><span className="truncate" title={v.name}>{v.name}</span></span>
        <span title={[startDate, releaseDate].filter(Boolean).join(' – ')}>{range}</span>
        <span className={styles.track} aria-hidden>
          {ticks.map(day => <span key={day} className={styles.guide} style={{ left: position(day) + '%' }} />)}
          {start && <span className={styles.period} style={{ left: position(start) + '%', right: 100 - position(end) + '%' }} />}
          {start && points.map(day => <span key={day} className={styles.point} data-outside={outside(day, v)}
            title={'计划日 ' + day} style={{ left: position(day) + '%' }} />)}
        </span>
      </button>
    })}
    {period && <div className={styles.legend}><span className="me-auto">{period}</span>
      <span><i className={styles.period} />版本周期</span>
      <span><i className={styles.point} />计划日</span><span><i className={styles.point} data-outside />越界计划日</span>
    </div>}
  </section>
}
