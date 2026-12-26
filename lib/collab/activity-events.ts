import type { ActivityEvent } from './types'

const limit = 3000

export function piControlReady(events: ActivityEvent[] | undefined, runId: string | undefined) {
  return !!runId && events?.findLast(event => event.runId === runId &&
    (event.type.startsWith('pi.control.') || event.type.startsWith('run.')))?.type === 'pi.control.ready'
}

// Edit and verify use the replay buffer. The next model turn may emit a higher
// sequence on the live channel before those earlier events have been fetched.
export function mergeActivity(previous: ActivityEvent[], incoming: ActivityEvent[]) {
  if (!incoming.length) return previous
  if (incoming.length === 1 && incoming[0].seq > (previous.at(-1)?.seq ?? 0)) {
    return [...previous.slice(1 - limit), incoming[0]]
  }
  const bySeq = new Map(previous.map(event => [event.seq, event]))
  for (const event of incoming) bySeq.set(event.seq, event)
  if (bySeq.size === previous.length) return previous
  return Array.from(bySeq.values()).sort((a, b) => a.seq - b.seq).slice(-limit)
}

export function replayCursor(events: ActivityEvent[]) {
  let seq = 0
  for (const event of events) {
    if (event.seq !== seq + 1) break
    seq = event.seq
  }
  return seq
}
