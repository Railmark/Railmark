import { t } from '../i18n'
import { onProfileChange } from './desktop-profile'
import { isDesktopRuntime } from './runtime'
import { useTeamStore } from './team-store'

export function scopeKey(state = useTeamStore.getState()) {
  const team = state.teams.find((item) => item.id === state.activeTeamId)
  return team?.source === 'cloud'
    ? [process.env.NEXT_PUBLIC_SUPABASE_URL, state.user?.id, state.activeTeamId].join(':')
    : team?.spaceKey ? 'desktop:' + team.spaceKey : [isDesktopRuntime() ? 'desktop' : 'web', state.activeTeamId].join(':')
}

let epoch = 0
const listeners = new Set<() => void>()

function advanceScope() {
  epoch++
  for (const listener of listeners) listener()
}

export function subscribeScope(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

onProfileChange(advanceScope)
useTeamStore.subscribe((next, prev) => {
  if (scopeKey(next) !== scopeKey(prev) || next.user?.id !== prev.user?.id) advanceScope()
})
export const generation = () => epoch
export function ensureCurrent(token: number) {
  if (epoch !== token) throw new Error(t('工作区已切换，已取消旧操作'))
}
