import { t } from '../i18n'
import { deleteLocalWorkflow, setLocalDefaultWorkflow } from './local-team-store'
import { deleteCloudWorkflow, setCloudDefaultWorkflow } from './team-repository'
import { loadCloudTeamDetails } from './team-repository'
import { useTeamStore } from './team-store'
import type { LocalTeamSnapshot } from './local-team-store'
import type { TeamStoreState } from './team-state'

export async function changeWorkflow(
  id: number,
  kind: 'default' | 'delete',
  publishLocal: (snap: LocalTeamSnapshot, set: (state: Partial<TeamStoreState>) => void, get: () => TeamStoreState) => Promise<void>,
  currentSelection: () => number,
) {
  const { workflows, teams } = useTeamStore.getState()
  const workflow = workflows.find(w => w.id === id)
  if (!workflow || (kind === 'default' && workflow.isDefault)) return
  if (kind === 'delete' && workflow.isDefault) throw new Error(t('默认编排流不能删除'))
  const team = teams.find(t => t.id === workflow.teamId)
  if (team?.source !== 'cloud') return publishLocal(kind === 'delete' ? deleteLocalWorkflow(id) : setLocalDefaultWorkflow(id), patch => useTeamStore.setState(patch), useTeamStore.getState)
  const epoch = currentSelection()
  if (kind === 'delete') await deleteCloudWorkflow(workflow.teamId, id)
  else await setCloudDefaultWorkflow(workflow.teamId, id)
  const details = await loadCloudTeamDetails(workflow.teamId, team.role)
  if (epoch === currentSelection() && workflow.teamId === useTeamStore.getState().activeTeamId) useTeamStore.setState(details)
}
