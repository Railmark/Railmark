import { t } from '@/lib/i18n'
import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { TriangleAlert } from 'lucide-react'
import type { Version } from '@/lib/mygo'
import { outside } from '@/lib/planning/workspace'
import { Button } from '@/components/ui/button'
import { Toggle } from '@/components/ui/toggle'
import { OverflowTip, Tip } from '@/components/ui/tip'
import { Health, Person, useOwner } from '../dashboard/dashboard-parts'
import { timeScale, type Method } from './planning'
import styles from './timeline.module.scss'

const md = (date: string) => date.slice(5).replace('-', '/')
const choices = { get keep() { return t('保留并标记') }, get clear() { return t('清空越界日期') }, get clamp() { return t('移到最近边界') } } as const

function VersionDetails({ version, id }: { version: Version, id: string }) {
  const owner = useOwner(version)
  return <span id={id} className={styles.details}>
    <span className={styles.owner}><span>{t('负责人')}</span><Person name={owner} /></span>
    <Health version={version} />
  </span>
}

export function ConflictLink() {
  return <Button type="button" size="xs" variant="ghost" className="me-auto text-warning-soft-foreground"
    onClick={e => {
      const group = e.currentTarget.closest('section')?.querySelector<HTMLElement>('[data-date-policy]')
      group?.parentElement?.scrollIntoView({ block: 'center' })
      group?.querySelector('button')?.focus({ preventScroll: true })
    }}><TriangleAlert aria-hidden />{t('查看越界选项')}</Button>
}

export function DateConflict({ version, items, method, choose, disabled }: {
  version?: Version, items: { key: string, plannedDate?: string }[], method: Method,
  choose: (method: Method) => void, disabled?: boolean
}) {
  if (!version) return null
  const conflicts = items.filter(item => outside(item.plannedDate || '', version))
  if (!conflicts.length) return null
  const { key, plannedDate: date = '' } = conflicts[0]
  const limit = date < version.startDate ? t('早于开始日期 ') + version.startDate : t('晚于发布日期 ') + version.releaseDate
  return <div className={styles.warning}>
    <span><TriangleAlert size={14} aria-hidden />
      {conflicts.length === 1 ? t('{0} 的计划日 {1} {2}', key, date, limit) : t('{0} 条计划日超出版本窗口', conflicts.length)}
    </span>
    <div data-date-policy role="group" aria-label={t('越界日期处理方式')}>
      {Object.entries(choices).map(([key, label]) => <Toggle key={key} size="sm" pressed={method === key} disabled={disabled}
        onPressedChange={() => choose(key as Method)}>{label}</Toggle>)}
    </div>
  </div>
}

export function Timeline({ versions, value, plans, onChange, disabled, reset, reader = false }: {
  versions: Version[], value: number, plans: string[], onChange: (id: number) => void, disabled?: boolean, reset?: ReactNode, reader?: boolean
}) {
  const graph = useRef<HTMLSpanElement>(null)
  const detailsId = useId()
  const [width, setWidth] = useState(350)
  const open = versions.filter(v => v.state === 'open')
  const selected = open.find(v => v.id === value)
  const { points, ticks, label, position, period } = timeScale(open, plans, width)
  useLayoutEffect(() => {
    if (!graph.current) return
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width))
    observer.observe(graph.current)
    return () => observer.disconnect()
  }, [open.length, reader])
  if (!open.length) return <p className="py-3 text-muted">{t('当前没有进行中的版本。')}</p>
  return <section className={styles.chart} data-reader={reader} aria-label={t('安排版本')}>
    <header>
      <h3 className="me-auto">{reader ? t('入版排期') : t('安排版本')}</h3>
      {!selected && <span className="text-muted">{reset ? t('未入版') : t('可选')}</span>}
      {reset}
    </header>
    {!reader && <div className={styles.row} aria-hidden>
      <span>{t('目标版本')}</span><span className={styles.rangeHeading}>{t('起止日期')}</span>
      <span className={styles.track} ref={graph}>{ticks.map(day =>
        <span key={day} className={styles.tick} data-plan={points.includes(day)} style={{ left: position(day) + '%' }}>{label(day)}</span>)}</span>
    </div>}
    {open.map(v => {
      const { startDate, releaseDate } = v
      const start = startDate || releaseDate
      const end = releaseDate || startDate
      const range = startDate && releaseDate ? md(startDate) + ' – ' + md(releaseDate)
        : startDate ? md(startDate) + t(' 开始') : releaseDate ? md(releaseDate) + t(' 发布') : t('未定日期')
      return <button key={v.id} className={styles.row} type="button" aria-pressed={value === v.id} disabled={disabled}
        aria-label={t('选择 {0}，{1} 至 {2}', v.name, startDate || t('未定开始日期'), releaseDate || t('未定发布日期'))}
        aria-describedby={`${detailsId}-${v.id}`}
        onClick={() => onChange(v.id)}>
        <span className={styles.version}><i /><OverflowTip className="truncate">{v.name}</OverflowTip></span>
        <Tip content={[startDate, releaseDate].filter(Boolean).join(' – ')} disabled={!startDate && !releaseDate}>
          <span className={styles.range}>{range}</span>
        </Tip>
        <VersionDetails version={v} id={`${detailsId}-${v.id}`} />
        {!reader && <span className={styles.track} aria-hidden>
          {ticks.map(day => <span key={day} className={styles.guide} style={{ left: position(day) + '%' }} />)}
          {start && <span className={styles.period} style={{ left: position(start) + '%', right: 100 - position(end) + '%' }} />}
          {start && points.map(day => <Tip key={day} content={t('计划日 ') + day}>
            <span className={styles.point} data-outside={outside(day, v)} style={{ left: position(day) + '%' }} />
          </Tip>)}
        </span>}
      </button>
    })}
    {!reader && period && <div className={styles.legend}><span className="me-auto">{period}</span>
      <span><i className={styles.period} />{t('版本周期')}</span>
      <span><i className={styles.point} />{t('计划日')}</span><span><i className={styles.point} data-outside />{t('越界计划日')}</span>
    </div>}
  </section>
}
