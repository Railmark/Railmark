import type { CollabSession } from './types'

type Assets = CollabSession['assets']

// Only index links provided by a person. Signed URLs must not become permanent ledger entries.
export function linkedAssets(text: string, previous: Assets = []): Assets {
  const assets = new Map(previous.map(item => [item.url, item]))
  for (const match of text.matchAll(/https:\/\/[^\s<>"'，。；）)\]]+/gi)) {
    try {
      const url = new URL(match[0])
      if (url.search || url.hash || url.username || url.password || assets.has(url.href)) continue
      const name = decodeURIComponent(url.pathname.split('/').at(-1) || url.hostname)
      const kind = /\.(png|jpe?g|webp|gif|avif)$/i.test(name) ? 'image' : 'file'
      assets.set(url.href, { url: url.href, name, kind })
    } catch { /* Keep malformed links as plain text. */ }
  }
  return Array.from(assets.values())
}
