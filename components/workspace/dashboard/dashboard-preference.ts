import { scopeKey } from '../../../lib/cloud/scope'
import { useTeamStore } from '../../../lib/cloud/team-store'
import { views, type BoardView } from './dashboard-data'

export function useDashboardKey() {
  return useTeamStore(state => `railmark.dashboard.view.v1:${scopeKey(state)}:${state.user?.id ?? 'local'}`)
}

export function readDashboardView(key: string): BoardView {
  try {
    const stored = localStorage.getItem(key)
    if (stored && Object.hasOwn(views, stored)) return stored as BoardView
  } catch { /* Storage can be unavailable in a restricted WebView. */ }
  return 'schedule'
}
