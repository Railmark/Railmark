import { appLocale, t, textForLocale, type AppLocale } from '../i18n'
import { partText, type MessagePart } from './message-part'
import type { CollabMessage, CollabSession } from './types'

// Keep the quote readable on older clients. The cloud ledger only permits
// referenceId and text, so the complete quote must survive a round trip.
function quoteHeader(locale: AppLocale, part: MessagePart) {
  const label = textForLocale(locale, '引用咨询')
  const scope = part.kind === 'document' ? textForLocale(locale, '文档')
    : textForLocale(locale, '未核对项 {0}').replace('{0}', String(part.index + 1))
  return '\n\n' + label + ' · ' + scope + '\n'
}

export function consultationText(name: string, question: string, part?: MessagePart, quote?: string) {
  const request = '@' + name + ' ' + question
  if (!part) return request
  if (!quote?.trim()) throw Error(t('咨询已更新，请核对最新消息'))
  return request + quoteHeader(appLocale, part) + quote
}

export function consultationReference(session: CollabSession, opening: Pick<CollabMessage, 'text' | 'referenceId'>) {
  const { text, referenceId } = opening
  const source = referenceId ? session.messages.find(message => message.id === referenceId) : undefined
  if (!referenceId) return { request: text }
  // Read both locales so changing the UI language cannot change a retry.
  let invalid = false
  for (const locale of ['zh-CN', 'en-US'] as const) {
    const prefix = '\n\n' + textForLocale(locale, '引用咨询') + ' · '
    if (!text.includes(prefix)) continue
    invalid = true
    if (!source) continue
    const parts: MessagePart[] = []
    if (source.docId) parts.push({ kind: 'document', docId: source.docId })
    source.unverifiedItems?.forEach((_, index) => parts.push({ kind: 'unchecked', index }))
    for (const part of parts) {
      const header = quoteHeader(locale, part)
      if (!text.includes(header)) continue
      const quote = partText(session, source, part)
      if (!quote) continue
      const suffix = header + quote
      if (text.endsWith(suffix)) {
        return { request: text.slice(0, -suffix.length), part, reference: { id: source.id, actorId: source.actorId, text: quote } }
      }
    }
  }
  if (invalid) throw Error(t('咨询已更新，请核对最新消息'))
  return { request: text, reference: source }
}
