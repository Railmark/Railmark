import { entryId, versionedReferences } from '@/lib/collab/references'
import { matchesToken } from '@/lib/collab/mention-token'
import { pinyin } from 'pinyin-pro'
import type { TeamActor } from '@/lib/cloud/types'
import { BOT_ENGINE_LABELS } from '@/lib/cloud/workflow-templates'
import type { CollabDoc, CollabSession, CollabView } from '@/lib/collab/types'
import { t } from '@/lib/i18n'
import { currentStage, latestDoc } from './context'

export interface Mention {
  token: string
  label: string
  detail: string
  actor?: TeamActor
  doc?: CollabDoc
  anchor?: string
  branch?: string
  messageId?: string
}

export function mentions(view: CollabView & { session: CollabSession, room?: { memberIds: number[] } }): Mention[] {
  const { session, actors, branches } = view
  const primary = currentStage(session)?.actorId
  const ids = new Set([primary, ...session.stages.map(stage => stage.actorId),
    ...(view.room?.memberIds ?? actors.filter(actor => actor.kind === 'human').map(actor => actor.id))])
  const items: Mention[] = []
  for (const id of ids) {
    const actor = actors.find(item => item.id === id && item.enabled)
    if (!actor) continue
    const role = actor.botConfig?.roleLabel ?? session.stages.find(stage => stage.actorId === id)?.title
    const engine = actor.botEngine && BOT_ENGINE_LABELS[actor.botEngine]
    const detail = [primary === id && t('当前主责'), role, engine].filter(Boolean).join(' · ')
    items.push({ actor, token: actor.displayName, label: actor.displayName, detail })
  }
  for (const branch of branches) items.push({ token: branch, label: branch, detail: t('分支'), branch })
  for (const kind of ['requirement', 'plan', 'report'] as const) {
    const doc = latestDoc(session, kind)
    if (!doc) continue
    items.push({ token: doc.title, label: doc.title, detail: 'v' + doc.version, doc })
    if (kind !== 'requirement') continue
    for (const line of doc.markdown.split('\n')) {
      const anchor = entryId(line)
      if (!anchor) continue
      const label = line.split('|').slice(1, 3).map(cell => cell.trim()).join(' · ')
      items.push({ token: anchor, label: label || line.trim(), detail: t('需求页'), doc, anchor })
    }
  }
  return [...items, ...versionedReferences(session)]
}

export { entryId }

export function matchesMention(item: Mention, term: string) {
  const normalized = term.toLowerCase().replaceAll('-', '')
  const source = (item.label + ' ' + item.detail).toLowerCase().replaceAll('-', '')
  if (source.includes(normalized)) return true
  const full = pinyin(source, { toneType: 'none', type: 'array' }).join('')
  const short = pinyin(source, { pattern: 'first', toneType: 'none', type: 'array' }).join('')
  return full.includes(normalized) || short.includes(normalized)
}

export function queryAt(text: string, cursor: number) {
  const match = text.slice(0, cursor).match(/(?:^|[\s，。；：])@([^@\s]*(?:@v?\d*)?)$/u)
  return match ? { start: cursor - match[1].length - 1, term: match[1] } : undefined
}

export function references(text: string, items: Mention[]) {
  const ordered = [...items].sort((a, b) => b.token.length - a.token.length)
  const parts: (string | Mention)[] = []
  let start = 0
  for (let pos = text.indexOf('@'); pos >= 0; pos = text.indexOf('@', pos + 1)) {
    const afterAt = text.slice(pos + 1)
    const item = ordered.find(entry => matchesToken(afterAt, entry.token) &&
      !(entry.doc && !entry.token.includes('@') && afterAt.slice(entry.token.length).startsWith('@v')))
    if (!item) continue
    parts.push(text.slice(start, pos), item)
    start = pos + 1 + item.token.length
    pos = start - 1
  }
  parts.push(text.slice(start))
  return parts
}
