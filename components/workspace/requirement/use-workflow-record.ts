import { useState, useEffect } from 'react'
import { Automation } from '@/lib/mygo-automation'
import { openJournal, type Journal } from '@/lib/orchestration/journal'
import { pendingJob } from '@/lib/orchestration/queue'
import { readableError } from '@/lib/utils'

export function useWorkflowRecord(storage: string, business: string, space: string) {
  const [journals, set] = useState<{ req: Journal, line?: Journal }>()
  const [error, fail] = useState('')
  useEffect(() => {
    let alive = true
    let loading = false
    let loaded: typeof journals
    async function refresh() {
      if (!alive || loading || document.hidden || pendingJob(storage)) return
      loading = true
      const before = loaded?.req.current()
      const defaults = loaded?.line?.current()
      const unchanged = () => alive && !pendingJob(storage) && before === loaded?.req.current() && defaults === loaded?.line?.current()
      try {
        if (loaded && !await loaded.req.changed() && !await loaded.line?.changed()) {
          if (unchanged()) fail('')
          return
        }
        if (!unchanged()) return
        const req = await openJournal(localStorage, storage, space, Automation.workflowRecord)
        const line = business ? await openJournal(localStorage, business, space, Automation.workflowRecord, true) : undefined
        if (!unchanged()) return
        loaded = { req, line }
        fail('')
        set(loaded)
      } catch (e) {
        if (unchanged()) fail(readableError(e))
      } finally { loading = false }
    }
    // An already queued local job publishes its own snapshots. Wait for it
    // before the first read when navigating back to this requirement.
    void Promise.resolve(pendingJob(storage)).then(refresh, refresh)
    const timer = space ? setInterval(refresh, 5000) : undefined
    window.addEventListener('focus', refresh)
    window.addEventListener('storage', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      alive = false
      clearInterval(timer)
      window.removeEventListener('focus', refresh)
      window.removeEventListener('storage', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [storage, business, space])
  return { journals, error }
}
