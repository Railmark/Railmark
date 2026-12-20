import { t } from '../i18n'
// Never pass the input string through on parse failure. Only network remotes may leave the device.
function parseRemote(value: string) {
  const raw = value.trim()
  if (!raw || /[\s\\\x00-\x1f]/.test(raw) || /(?:^|\/)(?:\.|%2e){1,2}(?:\/|$)/i.test(raw)) return
  const scp = !raw.includes('://') && raw.match(/^(?:([^@:/]+)@)?(\[[\da-f:]+\]|[^@:/?#]+):(\/?[^/?#][^?#]*)/i)
  try {
    if (scp && (scp[2].length === 1 || scp[3].includes('@') || /^(?:https?|ssh|file)$/i.test(scp[2]))) return
    const url = new URL(scp ? 'ssh://' + scp[2] + '/' + scp[3] : raw)
    if (!['http:', 'https:', 'ssh:'].includes(url.protocol) || !url.hostname || !url.pathname.slice(1)) return
    if (!scp && !/^(https?|ssh):\/\/[^/]/i.test(raw)) return
    const git = url.protocol === 'ssh:' && (scp ? scp[1] : url.username) === 'git'
    url.username = git ? 'git' : ''
    url.password = url.search = url.hash = ''
    if (url.protocol === 'ssh:' && url.port === '22') url.port = ''
    const host = url.host.toLowerCase()
    const path = url.pathname.replace(/\/+$/, '').replace(/\.git$/, '')
    if (!path || path === '/') return
    const display = scp ? (git ? 'git@' : '') + host + ':' + url.pathname.slice(1) : url.href
    // Only GitHub explicitly treats owner and repository case as interchangeable.
    const absolute = scp && scp[3].startsWith('/')
    const key = (absolute ? 'scp-root:' : '') + (url.port ? url.protocol + '//' : '') + host + (host === 'github.com' ? path.toLowerCase() : path)
    // A self-hosted SSH URL uses an absolute path. Keep the historical
    // transport-normalized key for display utilities, but never auto-bind it
    // to a login-relative SCP path.
    const binding = !scp && url.protocol === 'ssh:' && !url.port && host !== 'github.com'
      ? 'scp-root:' + host + '/' + path : key
    return { key, display, binding }
  } catch {
    return
  }
}

export const normalizeGitRemote = (value: string) => parseRemote(value)?.key ?? ''
export const gitBindingKey = (value: string) => parseRemote(value)?.binding ?? ''
export const displayRemote = (value: string) => parseRemote(value)?.display ?? ''

export function sharedRemote(value = '') {
  const safe = displayRemote(value)
  if (!safe && value.trim()) throw new Error(t('请填写 HTTPS、HTTP、SSH 或 SCP 仓库地址，不要填写本机路径'))
  return safe
}
