import { t } from '../i18n'
// Never pass the input string through on parse failure. Only network remotes may leave the device.
function parseRemote(value: string) {
  const raw = value.trim()
  if (!raw || /[\s\\\x00-\x1f]/.test(raw) || /(?:^|\/)(?:\.|%2e){1,2}(?:\/|$)/i.test(raw)) return
  const scp = !raw.includes('://') && raw.match(/^(?:([^@:/]+)@)?(\[[\da-f:]+\]|[^@:/?#]+):(\/?[^/?#][^?#]*)/i)
  try {
    if (scp && (scp[2].length === 1 || scp[3].includes('@') || /^(?:https?|ssh|file)$/i.test(scp[2]))) return
    // Git passes SCP path bytes literally. URI paths are decoded once by the SSH transport.
    const url = new URL(scp ? 'ssh://' + scp[2] + '/' + scp[3].replaceAll('%','%25') : raw)
    if (!['http:', 'https:', 'ssh:'].includes(url.protocol) || !url.hostname || !url.pathname.slice(1)) return
    if (!scp && !/^(https?|ssh):\/\/[^/]/i.test(raw)) return
    const git = url.protocol === 'ssh:' && (scp ? scp[1] : url.username) === 'git'
    url.username = git ? 'git' : ''
    url.password = url.search = url.hash = ''
    if (url.protocol === 'ssh:' && url.port === '22') url.port = ''
    const host = url.host.toLowerCase()
    // Preserve segments. SCP sends the spelling verbatim. A decoded URI
    // separator cannot prove a directory boundary across transports.
    const segments = scp ? scp[3].split('/') : url.pathname.slice(1).split('/').map(decodeURIComponent)
    if (segments.some(part => /[\x00-\x1f]/.test(part))) return
    const uncertain = segments.some(part => /[/\\]/.test(part)) || (!scp && !segments[0])
    const path = ('/' + segments.join('/')).replace(/\/+$/, '').replace(/\.git$/, '')
    if (!path || path === '/') return
    const display = scp ? (git ? 'git@' : '') + host + ':' + scp[3] : url.href
    // Only GitHub explicitly treats owner and repository case as interchangeable.
    const absolute = scp && scp[3].startsWith('/')
    const key = (absolute ? 'scp-root:' : '') + (url.port ? url.protocol + '//' : '') + host + (host === 'github.com' ? path.toLowerCase() : path)
    // A self-hosted SSH URL uses an absolute path. Keep the historical
    // transport-normalized key for display utilities, but never auto-bind it
    // to a login-relative SCP path.
    const binding = !scp && url.protocol === 'ssh:' && !url.port && host !== 'github.com'
      ? 'scp-root:' + host + '/' + path : key
    const webPath = uncertain ? undefined : path.replace(/^\/+/, '').split('/').map(encodeURIComponent).join('/')
    return { key: uncertain ? '' : key, display, binding: uncertain ? '' : binding,
      webPath, host, protocol: url.protocol, port: url.port, requiresReview: !!scp && /%[0-9a-f]{2}/i.test(scp[3]) }
  } catch {
    return
  }
}

// Old clients serialized Unicode SCP paths as percent escapes. There is no
// provenance marker in canonical_remote. Require an explicit local choice.
export function scpReviewAddress(value: string) {
  if (!value.includes('%')) return
  const parsed = parseRemote(value)
  if (parsed?.requiresReview) return parsed.display
}

export function remoteWebPath(value: string) {
  const parsed = parseRemote(value)
  if (!parsed?.webPath || (parsed.protocol === 'ssh:' && parsed.port)) return
  return { host: parsed.host, repoPath: parsed.webPath }
}

export const normalizeGitRemote = (value: string) => parseRemote(value)?.key ?? ''
export const gitBindingKey = (value: string) => parseRemote(value)?.binding ?? ''
export const displayRemote = (value: string) => parseRemote(value)?.display ?? ''

export function sharedRemote(value = '') {
  const safe = displayRemote(value)
  if (!safe && value.trim()) throw new Error(t('请填写 HTTPS、HTTP、SSH 或 SCP 仓库地址，不要填写本机路径'))
  return safe
}
