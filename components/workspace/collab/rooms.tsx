import { createContext, useContext, useSyncExternalStore, type ReactNode } from 'react'
import { currentMember } from '@/lib/collab/plan'
import { useRooms } from '@/lib/collab/room-sync'
import { useCollabList } from '@/lib/collab/store'
import { useTeamStore } from '@/lib/cloud/team-store'
import { noticeKey, readNoticeSettings, type NoticeSettings } from '@/lib/collab/settings'

export type RoomData = ReturnType<typeof useRooms>
export type Room = RoomData['rooms'][string]
export type RoomMessage = Room['messages'][number]
const Rooms = createContext<RoomData | undefined>(undefined)

export function RoomProvider({ children }: { children: ReactNode }) {
  const sessions = useCollabList()
  const actors = useTeamStore(state => state.actors)
  const myActorId = useTeamStore(state => currentMember(state).member?.id ?? 0)
  const data = useRooms({ sessions, actors, myActorId })
  return <Rooms.Provider value={data}>{children}</Rooms.Provider>
}

export function useRoomData() {
  return useContext(Rooms)
}

const changed = 'railmark:collab-notices'
function subscribe(notify: () => void) {
  window.addEventListener(changed, notify)
  window.addEventListener('storage', notify)
  return () => {
    window.removeEventListener(changed, notify)
    window.removeEventListener('storage', notify)
  }
}

export function useNoticeSettings(actorId: number) {
  const key = noticeKey(actorId)
  const value = useSyncExternalStore(subscribe, () => JSON.stringify(readNoticeSettings(key)), () => '{}')
  const settings: NoticeSettings = JSON.parse(value)
  function save(change: Partial<NoticeSettings>) {
    try {
      localStorage.setItem(key, JSON.stringify({ ...settings, ...change }))
      window.dispatchEvent(new Event(changed))
      return true
    } catch { return false }
  }
  return { settings, save }
}

export function useSeenStatus(actorId: number) {
  const key = noticeKey(actorId) + '.seen'
  function stored() {
    try { return localStorage.getItem(key) ?? '{}' }
    catch { return '{}' }
  }
  const raw = useSyncExternalStore(subscribe, stored, () => '{}')
  let seen: Record<string, string> = {}
  try {
    const data = JSON.parse(raw)
    if (data && typeof data === 'object' && !Array.isArray(data)) seen = data
  } catch {}
  function mark(id: string, messageId: string) {
    try {
      localStorage.setItem(key, JSON.stringify({ ...seen, [id]: messageId }))
      window.dispatchEvent(new Event(changed))
    } catch {}
  }
  return { seen, mark }
}
