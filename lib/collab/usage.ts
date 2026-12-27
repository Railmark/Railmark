import type { Usage } from '../mygo-automation'
import type { ActivityEvent } from './types'

type Dimension = 'session' | 'actor' | 'stage' | 'model'
type Counter = 'input' | 'output' | 'total' | 'cached'
type UsageEntry = Record<Dimension, string> & { usage?: Usage }
export const counters: Counter[] = ['input', 'output', 'cached', 'total']

export function usageEntries(events: Record<string, ActivityEvent[]>) {
  const entries: UsageEntry[] = []
  for (const [session, timeline] of Object.entries(events)) {
    const runs = new Map<string, UsageEntry>()
    const pending = new Map<string, UsageEntry>()
    const seen = new Set<number>()
    for (const event of timeline) {
      if (seen.has(event.seq)) continue
      seen.add(event.seq)
      const data = event.payload as { usage?: Usage, stage?: string, stageId?: string }
      const actor = event.actorId ?? ''
      if (event.type === 'run.started') {
        const start = { session, actor, stage: data.stageId || data.stage || '', model: '' }
        runs.set(event.runId, start)
        if (!data.stageId) pending.set(event.runId, start)
      }
      if (event.type === 'model.invoked') {
        const previous = pending.get(event.runId)
        if (previous) entries.push(previous)
        pending.set(event.runId, { session, actor, stage: data.stageId || data.stage || '', model: '' })
      }
      if (event.type !== 'model.usage' || !data?.usage) continue
      const base = runs.get(event.runId)
      const usage = data.usage
      if (counters.some(field => usage[field] !== undefined && (!Number.isSafeInteger(usage[field]) || usage[field]! < 0))) continue
      entries.push({ session, actor: actor || base?.actor || '', stage: data.stageId || base?.stage || '', model: usage.model ?? '', usage })
      pending.delete(event.runId)
    }
    entries.push(...pending.values())
  }
  return entries
}

export function usageRange(events: Record<string, ActivityEvent[]>) {
  let from = Infinity
  let to = -Infinity
  for (const timeline of Object.values(events)) {
    for (const event of timeline) {
      if (event.type !== 'model.usage' && event.type !== 'model.invoked' && event.type !== 'run.started') continue
      const time = Date.parse(event.timestamp)
      if (!Number.isFinite(time)) continue
      from = Math.min(from, time)
      to = Math.max(to, time)
    }
  }
  return from <= to ? { from, to } : undefined
}

export function aggregateUsage(entries: UsageEntry[], group: Dimension) {
  const totals = new Map<string, { sums: Partial<Record<Counter, number>>, incomplete: Set<Counter> }>()
  for (const entry of entries) {
    const key = entry[group]
    const current = totals.get(key) ?? { sums: {}, incomplete: new Set<Counter>() }
    for (const field of counters) {
      const value = entry.usage?.[field]
      if (value === undefined) current.incomplete.add(field)
      else current.sums[field] = (current.sums[field] ?? 0) + value
    }
    totals.set(key, current)
  }
  return Array.from(totals, ([key, result]) => ({ key, ...result }))
}
