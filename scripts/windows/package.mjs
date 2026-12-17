import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { isAbsolute, join, resolve } from 'node:path'
import { appIcon } from './resources.mjs'

const { version, author: publisher } = JSON.parse(readFileSync('package.json', 'utf8'))
if (!/^\d+\.\d+\.\d+$/.test(version) || version.split('.').some(v => +v > 65535)) throw Error('Expected numeric PE version')
const windows = process.platform === 'win32'
const dir = resolve('dist/windows/x64')
const prefix = 'Railmark-' + version + '-windows-x64'
const setup = prefix + '-setup.exe', archive = prefix + '.zip'
const app = 'Railmark.exe', meta = 'build.json'
const files = [app, setup, archive, meta]
const run = (file, args, cwd = dir, options = {}) => execFileSync(file, args, {
  cwd, encoding: 'utf8', env: { ...process.env, COPYFILE_DISABLE: '1' }, ...options,
})
const hash = name => createHash('sha256').update(readFileSync(join(dir, name))).digest('hex')
const sums = () => files.map(name => hash(name) + '  ' + name + '\n').join('')
const tool = process.env.RAILMARK_SIGN_TOOL

function sign(name) {
  if (!tool) return
  if (!windows || !isAbsolute(tool)) throw Error('Set RAILMARK_SIGN_TOOL to an absolute Windows signing executable')
  run(tool, [join(dir, name)])
  verifySignature(name)
}

function verifySignature(name) {
  run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    "if ((Get-AuthenticodeSignature -LiteralPath '" + name + "').Status -ne 'Valid') {exit 1}"])
}

function pack() {
  const temp = mkdtempSync(resolve('build/nsis-'))
  try {
    sign(app)
    writeFileSync(join(temp, 'Railmark.ico'), appIcon(join(dir, app), version, publisher))
    copyFileSync(join(dir, app), join(temp, app))
    copyFileSync('scripts/windows/installer.nsi', join(temp, 'installer.nsi'))
    const nsis = windows && ['ProgramFiles(x86)', 'ProgramFiles']
      .map(key => process.env[key] && join(process.env[key], 'NSIS', 'makensis.exe')).find(p => p && existsSync(p))
    const flag = windows ? '/' : '-'
    run(nsis || 'makensis', ['V3', 'WX', 'DVERSION=' + version, 'DPUBLISHER=' + publisher]
      .map(v => flag + v).concat('installer.nsi'), temp, { stdio: 'inherit' })
    copyFileSync(join(temp, 'Railmark-setup.exe'), join(dir, setup))
    sign(setup)
    run('tar', ['-a', '-cf', archive, app])
    const metadata = {
      product: 'Railmark', version, publisher, arch: 'x64', platform: 'windows',
      signature: tool ? 'verified-app-and-setup' : 'unsigned',
      commit: run('git', ['rev-parse', 'HEAD']).trim(),
      builtAt: new Date().toISOString(), go: run('go', ['version']).trim(),
      mygo: run('go', ['list', '-m', 'github.com/egoist/mygo'], process.cwd()).trim(),
      artifacts: [app, setup, archive].map(name => ({ name, bytes: statSync(join(dir, name)).size, sha256: hash(name) })),
    }
    writeFileSync(join(dir, meta), JSON.stringify(metadata, null, 2) + '\n')
    writeFileSync(join(dir, 'SHA256SUMS.txt'), sums())
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
}

function verify() {
  if (readFileSync(join(dir, 'SHA256SUMS.txt'), 'utf8') !== sums()) throw Error('Invalid SHA-256 manifest')
  const info = JSON.parse(readFileSync(join(dir, meta)))
  if (info.version !== version || info.arch !== 'x64' || info.publisher !== publisher) throw Error('Invalid build metadata')
  appIcon(join(dir, app), version, publisher)
  const installer = readFileSync(join(dir, setup))
  if (installer.readUInt16LE() !== 0x5a4d || !installer.includes('NullsoftInst') ||
      !installer.includes(Buffer.from(version, 'utf16le'))) throw Error('Invalid NSIS installer')
  if (run('tar', ['-tf', archive]).trim() !== app) throw Error('Unexpected ZIP contents')
  const unpacked = run('tar', ['-xOf', archive, app], dir, { encoding: 'buffer', maxBuffer: 128 << 20 })
  if (createHash('sha256').update(unpacked).digest('hex') !== hash(app)) throw Error('ZIP mismatch')
  if (info.signature !== 'unsigned') [app, setup].forEach(verifySignature)
  console.log(info.signature, version, '\n' + sums())
}
if (process.argv[2] !== '--verify') pack()
verify()
