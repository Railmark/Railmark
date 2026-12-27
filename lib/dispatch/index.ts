import { isDesktopRuntime } from '../cloud/runtime'
import { generation, ensureCurrent } from '../cloud/scope'
import { getSupabase } from '../cloud/supabase-client'
import { useTeamStore } from '../cloud/team-store'
import { displayError, t } from '../i18n'
import type { DispatchBudget, DispatchJob, DispatchPolicyInput, DispatchQuestion, DispatchResolution, DispatchState } from './types'

export type * from './types'

// Device credentials and execution inputs never enter the renderer. The
// desktop process owns pair, claim, reserve, start and finish.
async function call<T>(op: string, p: object): Promise<T> {
  const token = generation()
  const { activeTeamId, teams, user } = useTeamStore.getState()
  if (!user || !teams.some(team => team.id === activeTeamId && team.source === 'cloud')) {
    throw new Error(t('请重新选择团队'))
  }
  const { data, error } = await getSupabase().rpc('dispatch', { t: activeTeamId, account: user.id, op, p })
  ensureCurrent(token)
  if (error) throw new Error(dispatchMessage(error.message))
  return data as T
}

export function dispatchMessage(message: string) {
  const engine = /^执行电脑缺少指定引擎 (\S+)$/.exec(message)
  return engine ? t('执行电脑缺少指定引擎 {0}', engine[1]) : displayError(message)
}

export const dispatch = {
  state: (requirementId?: number) => call<DispatchState>('state', { requirementId }),
  prefer: (id: string) => call<boolean>('prefer', { id }),
  revoke: (id: string) => call<boolean>('revoke', { id }),
  policy: (input: DispatchPolicyInput) => call<boolean>('policy', input),
  budget: (input: DispatchBudget) => call<boolean>('budget', input),
  ask: (input: DispatchQuestion) => call<DispatchJob>('ask', {
    ...input, client: isDesktopRuntime() ? 'desktop' : 'web',
  }),
  reconcile: (input: DispatchResolution) => call<boolean>('reconcile', input),
}
