import { appLocale, t } from '@/lib/i18n'
import { Avatar } from '@heroui/react/avatar'
import { addDays, differenceInCalendarDays, format, startOfDay } from 'date-fns'
import { Box, ChevronDown, Pin, Plus } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { normalizeDirectionName, UNASSIGNED_DIRECTION } from '@/lib/business-lines'
import { useTeamStore } from '@/lib/cloud/team-store'
import type { Requirement, Version } from '@/lib/mygo'
import { topLevelRequirements } from '@/lib/workspace-data'
import { Button } from '@/components/ui/button'
import { dateLabel, summarize } from '../dashboard/dashboard-data'
import { actorInitials } from '../team/squad-actor-picker'
import { SidebarCover } from './sidebar-cover'
import styles from './insights.module.scss'

function localDay() {
  return startOfDay(new Date()).getTime()
}

export function useSidebarActivity(active: boolean, requirements: Requirement[]) {
  const [today, setToday] = useState(localDay)
  useEffect(() => {
    if (!active) return
    const update = () => setToday(localDay())
    update()
    const interval = window.setInterval(update, 60_000)
    document.addEventListener('visibilitychange', update)
    return () => {
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange', update)
    }
  }, [active])

  return useMemo(() => {
    if (!active) return
    const days = Array.from({ length: 7 }, (_, day) => format(addDays(today, day - 6), t('M月d日')))
    const hours = Array<number>(24 * days.length).fill(0)
    const pending = new Map<string, number[]>()
    const now = Date.now()
    let total = 0
    for (const req of topLevelRequirements(requirements)) {
      const updated = new Date(req.updatedAt)
      if (!Number.isFinite(updated.getTime()) || updated.getTime() > now) continue
      const day = 6 - differenceInCalendarDays(today, updated)
      if (day < 0 || day > 6) continue
      total++
      hours[day * 24 + updated.getHours()]++
      if (req.state === 'done' || req.state === 'canceled') continue
      const name = normalizeDirectionName(req.direction) || UNASSIGNED_DIRECTION
      const counts = pending.get(name) ?? Array<number>(7).fill(0)
      counts[day]++
      pending.set(name, counts)
    }
    return { days, hours, total, pending }
  }, [active, requirements, today, appLocale])
}

export function ActivityHeatmap({ activity }: { activity: NonNullable<ReturnType<typeof useSidebarActivity>> }) {
  const { days, hours, total } = activity
  const [hover, setHover] = useState<number>()
  const [open, setOpen] = useState(true)
  const peak = Math.max(...hours, 1)
  const active = hover ?? hours.lastIndexOf(peak)
  const hourLabel = (i: number) => t('{0} {1} 时 · {2} 条', days[Math.floor(i / 24)], i % 24, hours[i])
  const label = t('{0}至{1}，按本地时间统计 {2} 条主需求的最后更新时间', days[0], days[6], total)
  return (
    <section aria-label={label} className={styles.card}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(v => !v)}
        className={`${styles.caption} w-full cursor-pointer text-start focus-visible:outline-2 focus-visible:outline-focus`}>
        <span className="size-1.5 shrink-0 rounded-full bg-accent-soft-foreground" />
        <span>{t('需求最后更新')}</span>
        <small>{t('近 7 天')}</small>
        <ChevronDown aria-hidden="true" className={`size-3 shrink-0 text-muted transition-transform ${open ? '' : '-rotate-90'}`} />
      </button>
      {open && (
        <>
          <div className={styles.score}><strong>{total}</strong><small>{t('条主需求')}</small></div>
          <div className={styles.heat} role="img" aria-label={label} onPointerLeave={() => setHover(undefined)}>
            {hours.map((value, index) => (
              <span key={index} onPointerEnter={() => setHover(index)}
                style={value ? { background: `color-mix(in oklab, var(--accent-soft-foreground) ${28 + 72 * value / peak}%, var(--border))` } : undefined} />
            ))}
          </div>
          <div className="flex justify-between font-mono text-[10.5px] leading-none text-muted" aria-hidden="true">
            {['00', '06', '12', '18', '23'].map(hour => <span key={hour}>{hour}</span>)}
          </div>
          <div className="flex items-center justify-between gap-2 text-[11px] text-muted">
            {active >= 0 ? <><span className="shrink-0">{hover == null ? t('最集中时段') : t('所选时段')}</span><span className="truncate text-end tabular-nums">{hourLabel(active)}</span></> : t('近七天暂无更新')}
          </div>
        </>
      )}
    </section>
  )
}

export function VersionProgress({ version, requirements, onOpen, onCreate }: {
  version?: Version
  requirements: Requirement[]
  onOpen: (id: number) => void
  onCreate: () => void
}) {
  if (!version) {
    return (
      <Button type="button" variant="ghost" className={styles.card} onClick={onCreate}>
        <span className={styles.caption}>{t('暂无进行中版本')}<small className="flex items-center gap-1"><Plus />{t('新建版本')}</small></span>
      </Button>
    )
  }
  const { total, done } = summarize(version, topLevelRequirements(requirements).filter(item => item.versionId === version.id))
  const progress = total ? done / total : 0
  const Icon = version.pinned ? Pin : Box
  return (
    <Button variant="ghost" type="button" className={styles.card} onClick={() => onOpen(version.id)}
      aria-label={t('{0}版本 {1}，{2} 条主需求已完成 {3} 条', version.pinned ? t('置顶') : t('进行中'), version.name, total, done)}>
      <span className={styles.caption}>
        <Icon aria-hidden="true" className="text-accent-soft-foreground" />
        <span className="truncate" title={version.name}>{version.name}</span>
        <small>{version.releaseDate && t('计划 ')}{dateLabel(version.releaseDate)}</small>
      </span>
      <span className={styles.score}>
        <strong>{done}</strong>
        <span>/ {total} {t('已完成')}</span>
        <small className="font-mono">{total ? `${(progress * 100).toFixed(1)}%` : '—'}</small>
      </span>
      <span className={styles.meter} aria-hidden="true">
        {Array.from({ length: 36 }, (_, index) => <span key={index} data-filled={index < Math.round(progress * 36)} />)}
      </span>
    </Button>
  )
}

export function WorkspaceIdentity({ count }: { count?: number }) {
  const team = useTeamStore(state => state.teams.find(t => t.id === state.activeTeamId) ?? state.teams[0])
  const actors = useTeamStore(state => state.actors)
  const members = actors.filter(actor => actor.kind === 'human')
  return (
    <div>
      <div className={styles.cover} aria-hidden="true"><SidebarCover /></div>
      <div className="flex items-center gap-1 px-1 pt-2">
        <div className="grid min-w-0 flex-1 gap-0.5">
          <strong className="truncate font-semibold" title={team?.name}>{team?.name ?? t('个人研发空间')}</strong>
          <span className="text-[11px] text-muted">{count !== undefined && <>{t('{0} 个项目', count)} · </>} {t('{0} 位成员', members.length)}</span>
        </div>
        <div className="flex shrink-0 -space-x-1.5 ps-1">
          {members.slice(0, 3).map((member, index) => (
            <Avatar key={member.id} size="sm" variant="soft" color={(['accent', 'warning', 'success'] as const)[index]}
              className="size-6.5 border-2 border-background" title={member.displayName}>
              <Avatar.Fallback className="text-[11px]">{actorInitials(member.displayName)}</Avatar.Fallback>
            </Avatar>
          ))}
        </div>
      </div>
    </div>
  )
}
