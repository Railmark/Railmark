import type { TeamActor } from '@/lib/cloud/types'
import { t } from '@/lib/i18n'
import type { Version, Workspace } from '@/lib/mygo'

export interface ActorWorkload {
  percent: number
  peak: number
  overloaded: boolean
  breakdown: string
  byVersion: { version: Version; percent: number }[]
}

interface DatedInterval {
  start: string
  end: string
  percent: number
}

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10)
}

function peakOverlap(intervals: DatedInterval[]): number {
  if (!intervals.length) return 0
  const points = new Set<string>()
  for (const item of intervals) points.add(item.start)
  let best = 0
  for (const pt of points) {
    let sum = 0
    for (const item of intervals) {
      if (item.start <= pt && pt <= item.end) sum += item.percent
    }
    if (sum > best) best = sum
  }
  return best
}

export function computeActorWorkloads(
  data: Workspace | null | undefined,
  today = todayIsoDate(),
): Map<number, ActorWorkload> {
  const result = new Map<number, ActorWorkload>()
  if (!data?.planning?.assignments?.length) return result

  const openVersions = new Map<number, Version>()
  for (const v of data.versions) {
    if (v.state === 'open') openVersions.set(v.id, v)
  }

  const byActor = new Map<number, {
    dated: DatedInterval[]
    undatedSum: number
    perVersion: Map<number, number>
  }>()

  for (const row of data.planning.assignments) {
    if (!row.percent || row.percent <= 0) continue
    const version = openVersions.get(row.versionId)
    if (!version) continue

    let bucket = byActor.get(row.actorId)
    if (!bucket) {
      bucket = { dated: [], undatedSum: 0, perVersion: new Map() }
      byActor.set(row.actorId, bucket)
    }
    bucket.perVersion.set(version.id, (bucket.perVersion.get(version.id) ?? 0) + row.percent)

    const rawStart = row.startDate || version.startDate || ''
    const rawEnd = row.endDate || version.releaseDate || ''
    const start = rawStart || rawEnd
    const end = rawEnd || rawStart
    if (start && end && start <= end) {
      bucket.dated.push({ start, end, percent: row.percent })
    } else {
      bucket.undatedSum += row.percent
    }
  }

  for (const [actorId, bucket] of byActor) {
    let todaySum = 0
    let todayCovered = false
    for (const item of bucket.dated) {
      if (item.start <= today && today <= item.end) {
        todayCovered = true
        todaySum += item.percent
      }
    }
    const peak = bucket.undatedSum + peakOverlap(bucket.dated)
    const percent = todayCovered ? bucket.undatedSum + todaySum : peak
    const byVersion = [...bucket.perVersion.entries()]
      .map(([vId, pct]) => ({ version: openVersions.get(vId)!, percent: pct }))
      .filter(entry => Boolean(entry.version))
      .sort((a, b) => (a.version.startDate || '').localeCompare(b.version.startDate || ''))

    const detail = byVersion.map(entry => `${entry.version.name} ${entry.percent}%`).join(' · ')
    const head = todayCovered
      ? t('当前并发负荷 {0}%', percent)
      : t('当前峰值并发 {0}%', percent)
    const breakdown = detail ? `${head}（${detail}）` : head

    result.set(actorId, {
      percent,
      peak,
      overloaded: percent > 100,
      breakdown,
      byVersion,
    })
  }

  return result
}

export function computeSquadAvgLoad(
  humans: TeamActor[],
  workloads: Map<number, ActorWorkload>,
): { avg: number; breakdown: string } {
  if (!humans.length) return { avg: 0, breakdown: '' }
  const total = humans.reduce((sum, m) => sum + (workloads.get(m.id)?.percent ?? 0), 0)
  const avg = Math.round(total / humans.length)
  const active = humans
    .map(m => ({ name: m.displayName, pct: workloads.get(m.id)?.percent ?? 0 }))
    .filter(item => item.pct > 0)
  const detail = active.slice(0, 4).map(item => `${item.name} ${item.pct}%`).join(' · ')
  const suffix = active.length > 4 ? ` …` : ''
  return {
    avg,
    breakdown: detail ? `${t('成员并发均值 {0}%', avg)}（${detail}${suffix}）` : t('成员并发均值 {0}%', avg),
  }
}
