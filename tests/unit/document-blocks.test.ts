import { getSchema } from '@tiptap/core'
import { expect, it } from 'vitest'
import { attachmentBytes, validAttachments } from '@/lib/document-attachments'
import { pastedCallout } from '@/lib/document-blocks'
import {
  canSaveDocument, documentExtensions, documentFields, documentTemplate, mergeDocument,
  missingSections, readingDocument, requirementDocument, templateBody, templateDocument,
} from '@/lib/requirement-document'

const schema = getSchema(documentExtensions)
const text = (value: string) => ({ type: 'text', text: value })
const paragraph = (value: string) => ({ type: 'paragraph', content: [text(value)] })

it('does not count empty template headings, checkboxes or invisible characters as a description', () => {
  for (const type of ['business', 'fix', 'technical', 'experience'] as const) {
    const body = templateBody(type)
    expect(documentTemplate(body)).toBe(type)
    expect(canSaveDocument(body)).toBe(false)
    expect(canSaveDocument({ ...body, scope: '\n\u200b\t' })).toBe(false)
    const sample = schema.nodeFromJSON(requirementDocument(body))
    expect(missingSections(sample, type).size).toBe(0)
    expect(sample.lastChild?.type.name).toBe('acceptance')
  }
})

it('round trips callouts, references, a table and a checked acceptance item with their plain text', () => {
  const doc = templateDocument('technical')
  const nodes = doc.content!
  nodes[1] = pastedCallout('> [!IMPORTANT]\n> 影响面\n> 线上用户')!
  nodes[3] = { type: 'paragraph', content: [{ type: 'reference', attrs: { kind: 'bot', label: '评审', id: 5 } }] }
  nodes[5] = { type: 'table', content: [{ type: 'tableRow', content: [
    { type: 'tableCell', content: [paragraph('查询')] }, { type: 'tableCell', content: [paragraph('升级')] },
  ] }] }
  nodes[7] = { type: 'acceptance', attrs: { done: true, blockId: 'check-1' }, content: [text('回滚')] }
  const before = schema.nodeFromJSON(doc)
  const body = documentFields(before)
  expect(body).toMatchObject({ background: '影响面\n线上用户', implementation: '@评审', scope: '查询\n升级', acceptance: '回滚' })
  expect(requirementDocument(body)).toEqual(before.toJSON())
  expect(pastedCallout('> [!NOTE]\n普通文本')).toBeUndefined()
})

it('does not overwrite concurrent edits when a legacy document first receives block IDs', () => {
  const original = { background: '背景', implementation: '', scope: '旧范围', acceptance: '确认' }
  const local = requirementDocument(original, true)
  local.content![1] = paragraph('新背景')
  local.content!.forEach((node, index) => { node.attrs = { ...node.attrs, blockId: String(index) } })
  const latest = { ...original, scope: '新范围' }
  expect(mergeDocument(original, documentFields(schema.nodeFromJSON(local)), latest))
    .toMatchObject({ background: '新背景', scope: '新范围' })
})

it('rejects external images, mismatched types and oversized binary payloads before rendering', () => {
  expect(attachmentBytes('https://example.test/test.png')).toBe(0)
  expect(attachmentBytes('data:image/svg+xml;base64,' + btoa('<svg/>'))).toBe(0)
  expect(attachmentBytes('data:image/png;base64,' + btoa('not png'))).toBe(0)
  const file = (size: number) => ({
    type: 'attachment', attrs: { url: 'data:text/plain;base64,' + btoa('a'.repeat(size)), name: '指南.txt' },
  })
  const max = file(512 * 1024)
  expect(attachmentBytes(max.attrs.url)).toBe(512 * 1024)
  expect(attachmentBytes(file(512 * 1024 + 1).attrs.url)).toBe(0)
  expect(validAttachments(schema.nodeFromJSON({ type: 'doc', content: [max, max] }))).toBe(true)
  expect(validAttachments(schema.nodeFromJSON({ type: 'doc', content: [max, max, file(1)] }))).toBe(false)
})

it('omits unused headings and empty checks only in the reader', () => {
  const doc = templateDocument('fix')
  doc.content![1] = paragraph('在商户后台提交')
  const body = documentFields(schema.nodeFromJSON(doc))
  expect(readingDocument(body).content?.map(node => node.type)).toEqual(['heading', 'paragraph'])
  expect(requirementDocument(body, true).content).toHaveLength(8)
})

it('keeps custom and formatted headings even if the following paragraph is empty', () => {
  const doc = templateDocument('fix')
  doc.content![1] = paragraph('申请退款')
  doc.content![2].content = [text('重要提示：不要重复退款')]
  doc.content![4].content![0].marks = [{ type: 'bold' }]
  const body = documentFields(schema.nodeFromJSON(doc))
  const read = readingDocument(body).content!.filter(node => node.type === 'heading')
  expect(read.map(node => node.content![0].text)).toEqual(['复现步骤', '重要提示：不要重复退款', '预期表现'])
  expect(read[2].content![0].marks).toEqual([{ type: 'bold' }])
})

it('requires a written description alongside references or attachments', () => {
  const blocks = [
    { type: 'paragraph', content: [{ type: 'reference', attrs: { kind: 'project', label: 'api', id: 3 } }] },
    { type: 'attachment', attrs: { url: 'data:text/plain;base64,YQ==', name: '说明.txt' } },
  ]
  const draft = documentFields(schema.nodeFromJSON({ type: 'doc', content: blocks }))
  expect(canSaveDocument(draft)).toBe(false)
  const complete = documentFields(schema.nodeFromJSON({ type: 'doc', content: [paragraph('变更接口'), ...blocks] }))
  expect(canSaveDocument(complete)).toBe(true)
})
