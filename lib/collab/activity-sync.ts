import { useEffect } from 'react'
import { useTeamStore } from '../cloud/team-store'
import { generation, scopeKey } from '../cloud/scope'
import { isDesktopRuntime } from '../cloud/runtime'
import { Automation } from '../mygo-automation'
import { mergeActivity, replayCursor } from './activity-events'
import { currentMember } from './plan'
import { useCollab } from './store'
import type { ActivityEvent } from './types'

export function updateEvents(id: string, batch: ActivityEvent[]) {
  const events = useCollab.getState().events
  const before = events[id] ?? []
  const next = mergeActivity(before, batch)
  if (next !== before) useCollab.setState({ events: { ...events, [id]: next } })
}

export function useActivity(id?: string) {
  const key = useTeamStore(scopeKey)
  useEffect(() => {
    if (!id || !isDesktopRuntime()) return
    const { team, cloud } = currentMember()
    const scope = cloud ? key : team?.spaceKey ?? ''
    const epoch = generation()
    let cursor = replayCursor(useCollab.getState().events[id] ?? [])
    let reading = false
    let alive = true
    const read = async () => {
      if (reading || !alive || generation() !== epoch) return
      reading = true
      try {
        const batch = await Automation.agentEvents(scope, id, cursor)
        if (!alive || generation() !== epoch || !batch?.length) return
        updateEvents(id, batch)
        cursor = batch.at(-1)!.seq
      } finally {
        reading = false
      }
    }
    void read().catch(() => {})
    const timer = setInterval(() => void read().catch(() => {}), 2000)
    return () => { alive = false; clearInterval(timer) }
  }, [id, key])
}
