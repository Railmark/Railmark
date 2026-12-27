import { useEffect, useState } from 'react'
import { generation, scopeKey } from '../cloud/scope'
import { isDesktopRuntime } from '../cloud/runtime'
import { Automation } from '../mygo-automation'
import { currentMember } from './plan'
import type { ActivityEvent, CollabSession } from './types'

type Timelines = Record<string, ActivityEvent[]>
type UsageHistory = { key: string, records: Timelines, failed: number }

function usageEvent(event: ActivityEvent) {
  return event.type === 'run.started' || event.type === 'model.usage' || event.type === 'model.invoked'
}

// Fetch retained statistics from the desktop process, including sessions that
// have never been opened. No agent text or tool activity is copied to storage.
export async function loadUsage(scope: string, ids: string[], epoch: number) {
  const records: Timelines = {}
  let failed = 0
  for (const id of ids) {
    if (generation() !== epoch) break
    try {
      const events = await Automation.agentEvents(scope, id, 0)
      records[id] = events.filter(usageEvent)
    } catch { failed++ }
  }
  return { records, failed }
}

export function useUsageHistory(sessions: CollabSession[], live: Timelines, enabled: boolean) {
  const epoch = generation()
  const ids = JSON.stringify(sessions.map(s => s.id).sort())
  const key = JSON.stringify([epoch, ids])
  const [history, setHistory] = useState<UsageHistory>()
  useEffect(() => {
    if (!enabled || !isDesktopRuntime()) return
    const { team, cloud } = currentMember()
    const scope = cloud ? scopeKey() : team?.spaceKey ?? ''
    if (!scope) {
      setHistory({ key, records: {}, failed: sessions.length })
      return
    }
    let active = true
    void loadUsage(scope, JSON.parse(ids), epoch).then(result => {
      if (active && generation() === epoch) setHistory({ key, ...result })
    })
    return () => { active = false }
  }, [enabled, epoch, key, ids])
  const known = history?.key === key ? history : undefined
  const records: Timelines = {}
  for (const { id } of sessions) {
    const retained = known?.records[id] ?? []
    const seq = retained.at(-1)?.seq ?? 0
    records[id] = [...retained, ...(live[id] ?? []).filter(e => e.seq > seq && usageEvent(e))]
  }
  return { records, loading: enabled && isDesktopRuntime() && !known, failed: known?.failed ?? 0 }
}
