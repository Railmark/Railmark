import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

// Resolve Next's own env loader, including under pnpm's isolated node_modules.
const { loadEnvConfig } = createRequire(import.meta.resolve('next/package.json'))('@next/env')

export function desktopBuild(args, overrides = {}) {
  loadEnvConfig(process.cwd(), args[0] === 'dev')
  const env = { ...process.env, ...overrides }
  const endpoint = env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/+$/, '')
  if (endpoint) {
    const url = new URL(endpoint)
    if (url.origin !== endpoint || !['https:', 'http:'].includes(url.protocol)) throw Error('Invalid Supabase origin')
    const key = env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? ''
    if (key && !/^sb_publishable_[\w-]+$/.test(key)) {
      const jwt = key.split('.')
      if (!/^[\w.-]+$/.test(key) || jwt.length !== 3 || JSON.parse(Buffer.from(jwt[1], 'base64url').toString()).role !== 'anon')
        throw Error('Desktop builds require a publishable or anon key')
    }
    env.MYGO_LDFLAGS = `${env.MYGO_LDFLAGS ?? ''} -X railmark/internal/desktop/cloud.deploymentSupabaseURL=${endpoint} -X railmark/internal/desktop/cloud.deploymentPublishableKey=${key}`
  }
  execFileSync('go', ['tool', 'mygo', ...args], { stdio: 'inherit', env })
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) desktopBuild(process.argv.slice(2))
