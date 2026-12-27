import type { CollabDoc, CollabSession } from './types'

export function entryId(line: string) {
  return line.match(/^\s*(?:[|*+-]\s*)?(?:\*\*|\x60)?((?:AC|R|D)-?\d+)\b/i)?.[1]
}

export function versionedReferences(s: CollabSession) {
  const docs = (s.docs ?? []).flatMap(doc => {
    const version = 'v' + doc.version
    const entries = doc.markdown.split('\n').flatMap(line => {
      const anchor = entryId(line)
      if (!anchor || !['requirement', 'report'].includes(doc.kind)) return []
      const label = line.split('|').slice(1, 3).map(cell => cell.trim()).join(' · ')
      const prefix = doc.kind === 'report' && anchor.startsWith('AC') ? 'report/' : ''
      return [{ token: prefix + anchor + '@' + version, label: label || line.trim(),
        detail: doc.title + ' · ' + version, doc, anchor }]
    })
    return [{ token: doc.kind + '@' + version, label: doc.title, detail: version, doc }, ...entries]
  })
  const outputs = s.messages.flatMap((message, i) => {
    const node = message.nodeOutput
    if (!node && !message.delivery) return []
    const stage = s.stages[message.stageIndex!]
    return [{ token: 'output@' + (i + 1), label: node?.name ?? stage?.title ?? '',
      detail: '#' + (i + 1), messageId: message.id }]
  })
  return [...docs, ...outputs]
}

export function referencedDoc(s: CollabSession, token: string): { doc: CollabDoc, anchor?: string } | undefined {
  const matched = versionedReferences(s).find(item => item.token === token)
  if (matched && 'doc' in matched) return { doc: matched.doc, anchor: 'anchor' in matched && typeof matched.anchor === 'string' ? matched.anchor : undefined }
}
