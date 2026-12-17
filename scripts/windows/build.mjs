import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const testOnly = process.argv[2] === '--test-only'
const arch = testOnly ? 'x64' : process.argv[2] ?? 'x64'
if (arch !== 'x64') throw Error('Windows packaging currently targets x64 only')
const stage = resolve('build/windows-amd64')
const out = resolve('dist/windows', testOnly ? 'test-x64' : arch)
const env = { ...process.env, CGO_ENABLED: '0', NEXT_TELEMETRY_DISABLED: '1' }
// Do not inherit a developer's cloud endpoints from .env.local during export.
for (const key of ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY']) env[key] = testOnly ? '' : env[key] ?? ''
execFileSync('go', ['tool', 'mygo', 'build', '-platform', 'windows/amd64', '-skip-installer'], { stdio: 'inherit', env })
const exe = join(stage, 'Railmark.exe')
const bytes = readFileSync(exe)
const pe = bytes.readUInt32LE(60)
if (bytes.readUInt16LE(0) !== 0x5a4d || bytes.readUInt32LE(pe) !== 0x4550 ||
    bytes.readUInt16LE(pe + 4) !== 0x8664 || bytes.readUInt16LE(pe + 24 + 68) !== 2) {
  throw Error('Expected an x64 Windows GUI executable')
}
mkdirSync(out, { recursive: true })
copyFileSync(exe, join(out, 'Railmark.exe'))
console.log(join(out, 'Railmark.exe'))
