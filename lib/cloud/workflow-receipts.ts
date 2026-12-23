import type { TrustedReceipt } from '../orchestration/acceptance'
import { ensureCurrent, generation } from './scope'
import { getSupabase } from './supabase-client'

export async function fetchCloudTrustedReceipts(teamId: number, recordKey: string, expectedToken?: number): Promise<TrustedReceipt[]> {
  const token = expectedToken ?? generation()
  ensureCurrent(token)
  const { data, error } = await getSupabase().rpc('workflow_current_receipts', { p_team_id: teamId, p_key: recordKey })
  ensureCurrent(token)
  if (error) throw new Error('无法读取服务端可信回执：' + error.message)
  if (!Array.isArray(data)) throw new Error('服务端可信回执响应无效')
  return data as TrustedReceipt[]
}
