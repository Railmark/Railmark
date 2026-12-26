import { getSchema } from '@tiptap/core'
import { expect, it } from 'vitest'
import {
  documentExtensions, documentFields, documentLength, mergeDocument, requirementDocument, templateDocument,
} from '@/lib/requirement-document'

const schema = getSchema(documentExtensions)
const old = { background: '退款失败\n无法重新提交', implementation: '增加重试入口', scope: '退款', acceptance: '可重试' }

it('preserves legacy plain text literally and maps the repair template by section ID', () => {
  const original = { ...old, background: '<img src=x>\n\n**原文**' }
  const legacy = schema.nodeFromJSON(requirementDocument(original, true))
  expect(documentFields(legacy)).toMatchObject(original)
  const fix = templateDocument('fix')
  fix.content![0].content![0].text = '新的标题'
  fix.content![1].content = [{ type: 'text', text: '退款失败', marks: [{ type: 'bold' }] }]
  fix.content![3].content = [{ type: 'text', text: '收到回调' }]
  fix.content![5].content = [{ type: 'text', text: '重新提交' }]
  fix.content![7].content = [{ type: 'text', text: '再次付款' }]
  const doc = schema.nodeFromJSON(fix)
  const saved = documentFields(doc)
  expect(saved).toMatchObject({ background: '退款失败', implementation: '收到回调', scope: '重新提交', acceptance: '再次付款' })
  expect(documentLength(doc)).toBe(16)
  expect(requirementDocument(saved)).toEqual(doc.toJSON())
})

it('keeps formatting when an older client changes a different section and rejects invalid stored links', () => {
  const content = requirementDocument(old, true)
  content.content![1].content![0].marks = [{ type: 'italic' }]
  const saved = documentFields(schema.nodeFromJSON(content))
  const updated = requirementDocument({ ...saved, acceptance: '新条件' })
  expect(updated.content![1].content![0].marks).toEqual([{ type: 'italic' }])
  expect(documentFields(schema.nodeFromJSON(updated))).toMatchObject({ ...old, acceptance: '新条件' })
  content.content![1].content![0].marks = [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }]
  const invalid = { ...saved, bodyDocument: JSON.stringify(content) }
  expect(requirementDocument(invalid)).toEqual(requirementDocument(old))
})

it('merges a formatting-only edit with a concurrent text edit', () => {
  const content = requirementDocument(old, true)
  content.content![1].content![0].marks = [{ type: 'bold' }]
  const local = documentFields(schema.nodeFromJSON(content))
  const merged = mergeDocument(old, local, { ...old, scope: '新增入口' })
  expect(merged.scope).toBe('新增入口')
  expect(requirementDocument(merged).content![1].content![0].marks).toEqual([{ type: 'bold' }])
})

it('retains a formatted custom heading when a legacy client clears its paragraph', () => {
  const content = requirementDocument(old, true)
  content.content![0].content = [{ type: 'text', text: '退款场景', marks: [{ type: 'italic' }] }]
  const saved = documentFields(schema.nodeFromJSON(content))
  const updated = requirementDocument({ ...saved, background: '' })
  expect(updated.content![0].content).toEqual(content.content![0].content)
  expect(documentFields(schema.nodeFromJSON(updated)).background).toBe('')
})
