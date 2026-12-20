'use client'

import { t } from '../i18n'
import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js'
import type { CloudUser } from './types'

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? ''
const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? ''

let client: SupabaseClient | null = null

export function isSupabaseConfigured(): boolean {
  return Boolean(supabaseUrl && supabaseKey)
}

export function getSupabase(): SupabaseClient {
  if (!isSupabaseConfigured()) {
    throw new Error(t('尚未配置 Supabase 环境变量（NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY）'))
  }
  if (!client) {
    client = createClient(supabaseUrl, supabaseKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  }
  return client
}

export function mapAuthUser(user: User | null | undefined): CloudUser | null {
  if (!user) return null
  const meta = user.user_metadata as Record<string, unknown> | undefined
  const rawName = typeof meta?.full_name === 'string'
    ? meta.full_name
    : typeof meta?.name === 'string'
      ? meta.name
      : typeof meta?.user_name === 'string'
        ? meta.user_name
        : ''
  const email = user.email ?? ''
  return {
    id: user.id,
    email,
    name: rawName.trim() || email.split('@')[0] || t('研发成员'),
  }
}

export async function signInWithEmail(email: string, password: string): Promise<CloudUser> {
  const { data, error } = await getSupabase().auth.signInWithPassword({ email, password })
  if (error) throw error
  const mapped = mapAuthUser(data.user)
  if (!mapped) throw new Error(t('登录未返回用户信息'))
  return mapped
}

export async function signUpWithEmail(email: string, password: string, name: string): Promise<{
  user: CloudUser | null
  needsConfirmation: boolean
}> {
  const emailRedirectTo = typeof window !== 'undefined'
    ? window.location.origin + window.location.pathname
    : undefined
  const { data, error } = await getSupabase().auth.signUp({
    email,
    password,
    options: {
      data: { full_name: name.trim() || email.split('@')[0] },
      emailRedirectTo,
    },
  })
  if (error) throw error
  return {
    user: mapAuthUser(data.user),
    needsConfirmation: !data.session,
  }
}

export async function signInWithOAuth(provider: 'github' | 'google'): Promise<void> {
  const redirectTo = typeof window !== 'undefined'
    ? window.location.origin + window.location.pathname
    : undefined
  const { error } = await getSupabase().auth.signInWithOAuth({
    provider,
    options: { redirectTo },
  })
  if (error) throw error
}

export async function signOutCloud(): Promise<void> {
  if (!isSupabaseConfigured()) return
  const { error } = await getSupabase().auth.signOut()
  if (error) throw error
}
