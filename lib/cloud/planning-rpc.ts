import { t } from '../i18n'
import { getSupabase } from './supabase-client'

export async function command(teamId: number, cmd: object, expected?: number, key: string = crypto.randomUUID()) {
  const { data, error } = await getSupabase().rpc('workspace_command', {
    p_team_id: teamId,
    p_expected: expected ?? null,
    p_key: key,
    p_cmd: cmd,
  })
  if (error) {
    if (error.code === '23505') throw new Error(t('版本名称已存在或规划项重复'))
    throw new Error(error.message)
  }
  return Number(data)
}
