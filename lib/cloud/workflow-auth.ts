'use client'

import { Automation } from '../mygo-automation'
import { isDesktopRuntime } from './runtime'
import { ensureCurrent, generation } from './scope'
import { getSupabase, isSupabaseConfigured } from './supabase-client'

export async function syncCloudExecutionSession(
  gitScope: string,
  cloudTeamId: number,
  expectedToken = generation(),
): Promise<void> {
  if (!isDesktopRuntime()) return
  ensureCurrent(expectedToken)
  if (!gitScope || cloudTeamId <= 0 || !isSupabaseConfigured()) {
    await clearCloudExecutionSession()
    throw Error('缺少有效云端执行配置')
  }
  const endpoint = process.env.NEXT_PUBLIC_SUPABASE_URL ?? ''
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? ''
  const { data, error } = await getSupabase().auth.getSession()
  ensureCurrent(expectedToken)
  const accessToken = !error ? data.session?.access_token ?? '' : ''
  if (!accessToken) {
    await clearCloudExecutionSession()
    throw new Error('云端登录状态已失效，请重新登录后重试')
  }
  await Automation.configureCloudSession({
    gitScope,
    cloudTeamId,
    endpoint,
    publishableKey,
    accessToken,
  })
  ensureCurrent(expectedToken)
}

export async function clearCloudExecutionSession(): Promise<void> {
  if (!isDesktopRuntime()) return
  await Automation.configureCloudSession({
    gitScope: '',
    cloudTeamId: 0,
    endpoint: '',
    publishableKey: '',
    accessToken: '',
  }).catch(() => {})
}
