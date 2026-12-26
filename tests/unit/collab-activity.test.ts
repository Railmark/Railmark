import { expect, it } from 'vitest'
import { mergeActivity, piControlReady, replayCursor } from '@/lib/collab/activity-events'

function event(seq: number, runId = 'first') {
  return { seq, runId, type: 'tool.start', timestamp: '', payload: {} }
}

it('只开放当前轮次的 Pi 指令，过期的重放事件不能重新开启入口', () => {
  const ready = { ...event(1), type: 'pi.control.ready' }
  const closed = { ...event(3), type: 'pi.control.closed' }
  expect(piControlReady([ready], 'second')).toBe(false)
  expect(piControlReady([ready, event(2)], 'first')).toBe(true)
  expect(piControlReady(mergeActivity([closed], [ready]), 'first')).toBe(false)
  expect(piControlReady([ready, { ...event(2), type: 'run.failed' }], 'first')).toBe(false)
})

it('replays earlier edit and verify events after a live event from the next stage', () => {
  const live = [event(1), event(4, 'second')]
  expect(replayCursor(live)).toBe(1)
  const replay = [event(2), event(3), event(4, 'second')]
  const merged = mergeActivity(live, replay)
  expect(merged.map(e => e.seq)).toEqual([1, 2, 3, 4])
  expect(replayCursor(merged)).toBe(4)
  expect(mergeActivity(merged, replay)).toBe(merged)
})

it('recovers a cold cache whose first live event has a high sequence and retains the latest 3000 events', () => {
  const live = [event(3005, 'second')]
  expect(replayCursor(live)).toBe(0)
  const merged = mergeActivity(live, Array.from({ length: 3005 }, (_, index) => event(index + 1)))
  expect(merged).toHaveLength(3000)
  expect(merged[0].seq).toBe(6)
  expect(merged.at(-1)?.seq).toBe(3005)
})
