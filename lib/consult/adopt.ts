import { getSchema, type JSONContent } from '@tiptap/core'
import type { Requirement, SaveRequirementInput, Workspace } from '../mygo'
import { documentExtensions, documentFields, requirementDocument } from '../requirement-document'
import { t } from '../i18n'

const schema = getSchema(documentExtensions)
export type Destination = 'background' | 'acceptance' | 'related' | 'child' | 'session'

export function frozenDocument(item: Requirement, data: Workspace) {
  const parent = item.parentId ? data.requirements.find(p => p.id === item.parentId) : undefined
  return item.state === 'canceled' || parent?.state === 'canceled'
    || data.versions.some(v => v.state === 'released' && (v.id === item.versionId || v.id === parent?.versionId))
}

export function changedDocument(a: Requirement, b: Requirement) {
  return ['background', 'acceptance', 'scope', 'implementation', 'bodyDocument'].some(key =>
    a[key as keyof Requirement] !== b[key as keyof Requirement])
}

function line(text: string, acceptance = false): JSONContent {
  return { type: acceptance ? 'acceptance' : 'paragraph', attrs: { blockId: crypto.randomUUID(), done: false },
    content: [{ type: 'text', text }] }
}

// Append at a known section boundary. Never replace text by fuzzy matching a quote.
export function appendAdvice(item: Requirement, text: string[], section: 'background' | 'acceptance') {
  const doc = requirementDocument(item)
  const content = [...(doc.content ?? [])]
  const at = content.findIndex(n => n.type === 'heading' && n.attrs?.section === section)
  const next = content.findIndex((n,i) => i > at && n.type === 'heading' && n.attrs?.section)
  const lines = text.map(value => line(value, section === 'acceptance'))
  if (at < 0 && section === 'acceptance') {
    content.push({type: 'heading', attrs: { level: 2, section, blockId: crypto.randomUUID() },
      content: [{ type: 'text', text: t('验收标准') }]}, ...lines)
  } else content.splice(next < 0 ? content.length : next, 0, ...lines)
  const result = schema.nodeFromJSON({ ...doc, content })
  result.check()
  return documentFields(result)
}

export function linkedIssue(item: Requirement, title: string, text: string[], child: boolean, commentId: string,
  direction = item.direction, businessLineId = item.businessLineId): SaveRequirementInput {
  const source: JSONContent = { type:'paragraph', attrs: { blockId: crypto.randomUUID() }, content: [
    { type: 'reference', attrs: { kind:'requirement', id: item.id, label: item.key + ' ' + item.title, commentId } },
    { type: 'text', text: ' · ' + t('来源讨论') },
  ] }
  return { id:0, parentId:child ? item.id : 0, versionId:child ? item.versionId : 0, title:title.trim(),
    category:item.category || 'business', state:'backlog', priority:item.priority, direction, businessLineId,
    labels:[], assignee:'', squadId:child ? item.squadId : 0, workflowId:0, projects:[], sourceUrl:'',
    ...documentFields(schema.nodeFromJSON({ type:'doc', content: [source, ...text.map(v => line(v))] })) }
}
