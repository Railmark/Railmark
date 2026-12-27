// Isolated live Supabase dual-account + Realtime + concurrency + revocation E2E verifier.
// NEVER reads .env or NEXT_PUBLIC_*; runs ONLY when explicitly opted in via RAILMARK_LIVE_SUPABASE_E2E=1.
import { verifyTeamFlow } from './supabase-team-flow.mjs'
import { createClient } from '@supabase/supabase-js'

function requireEnv(name) {
  const val = process.env[name]?.trim()
  if (!val) throw new Error(`Missing required isolated test env var: ${name}`)
  return val
}

if (process.env.RAILMARK_LIVE_SUPABASE_E2E !== '1') {
  console.log('Skipped: set RAILMARK_LIVE_SUPABASE_E2E=1 with dedicated RAILMARK_TEST_SUPABASE_* env vars to run.')
  process.exit(0)
}

const url = requireEnv('RAILMARK_TEST_SUPABASE_URL')
const anonKey = requireEnv('RAILMARK_TEST_SUPABASE_PUBLISHABLE_KEY')
const serviceKey = requireEnv('RAILMARK_TEST_SUPABASE_SERVICE_ROLE_KEY')
const emailA = requireEnv('RAILMARK_TEST_USER_A_EMAIL')
const passA = requireEnv('RAILMARK_TEST_USER_A_PASSWORD')
const emailB = requireEnv('RAILMARK_TEST_USER_B_EMAIL')
const passB = requireEnv('RAILMARK_TEST_USER_B_PASSWORD')

if (process.env.RAILMARK_PROD_SUPABASE_URL && url === process.env.RAILMARK_PROD_SUPABASE_URL) {
  throw new Error('Refusing to run against RAILMARK_PROD_SUPABASE_URL')
}

const opts = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } }
const admin = createClient(url, serviceKey, opts)
const clientA = createClient(url, anonKey, opts)
const clientB = createClient(url, anonKey, opts)

await verifyTeamFlow({ admin, clientA, clientB, emailA, passA, emailB, passB })
