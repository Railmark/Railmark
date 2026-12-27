import { useLayoutEffect, useMemo, useSyncExternalStore } from 'react'
import { readyFiles } from '@/lib/collab/composer-files'
import { useSession } from './context'

export function useComposerFiles(dock: boolean) {
  const { room, roomData, session, fileDrafts } = useSession()
  const allowed = !!(roomData && room?.isMember && !room.readOnly)
  const queue = useMemo(() => fileDrafts.get(session.id, dock), [fileDrafts, session.id, dock])
  const state = useSyncExternalStore(queue.subscribe, queue.snapshot, queue.snapshot)

  useLayoutEffect(() => fileDrafts.track(session.id, dock, queue), [fileDrafts, session.id, dock, queue])
  useLayoutEffect(() => {
    queue.setSender(allowed ? (file, signal) => roomData!.sendPreparedFile(session.id, file, signal) : undefined)
  }, [queue, allowed, roomData, session.id])

  const ready = allowed && !state.busy && readyFiles(state.items)
  return { ...state, allowed, ready, add: queue.add, remove: queue.remove, send: queue.send }
}

export type ComposerFiles = ReturnType<typeof useComposerFiles>
