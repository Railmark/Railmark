import { expect, it, vi } from 'vitest'
import { createLocalTeam, selectLocalTeam } from '../../lib/cloud/local-team-store'

vi.mock('mygo-runtime', () => ({ isMyGo: () => true }))

it('restores the last local desktop workspace after the WebView session ends', () => {
  sessionStorage.clear()
  const { teamId } = createLocalTeam('研发 A', 'DEV')
  selectLocalTeam(teamId)
  sessionStorage.clear()
  expect(selectLocalTeam().activeTeamId).toBe(teamId)
})
