import type { Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import type { Node } from '@tiptap/pm/model'
import { documentFields, templateDocument, templates } from '@/lib/requirement-document'
import type { RequirementType } from '@/lib/requirement-type'

export type AssistantFields = { title: string; original: string; acceptance: string }

function section(doc: Node, name: 'background' | 'acceptance') {
  const headings = Object.values(templates()).map(sample => sample.headings[name === 'background' ? 0 : 3])
  const nodes: { node: Node; pos: number }[] = []
  let inside = false
  let end: number | undefined
  doc.forEach((node, pos) => {
    if (node.type.name === 'heading' && node.attrs.level === 2) {
      inside = node.attrs.section ? node.attrs.section === name : headings.includes(node.textContent)
      if (inside) end = pos + node.nodeSize
    } else if (inside) {
      nodes.push({ node, pos })
      end = pos + node.nodeSize
    }
  })
  return { nodes, end }
}

// Work on the live document so marks, block IDs, references and undo history survive
// a reply. A checked, edited or formatted suggestion now belongs to the author.
export function applyAssistantReply(editor: Editor, fields: AssistantFields, type: RequirementType,
  previous: Record<string, string> = {}) {
  const { doc, schema, tr } = editor.state
  const body = documentFields(doc)
  const acceptance = fields.acceptance.trim()
  const checks = { ...previous }
  if (acceptance && acceptance !== body.acceptance) {
    const { nodes, end } = section(doc, 'acceptance')
    const wanted = new Set(acceptance.split(/\r?\n/).map(text => text.trim()).filter(Boolean))
    const existing = new Set(body.acceptance.split('\n').map(text => text.trim()))
    for (const { node, pos } of nodes) {
      const id = node.attrs.blockId
      if (node.type.name !== 'acceptance' || node.attrs.done) continue
      const empty = !node.content.size
      const generated = id && checks[id] === node.textContent && node.childCount === 1
        && node.firstChild?.isText && !node.firstChild.marks.length
      if (!empty && (!generated || wanted.has(node.textContent))) continue
      tr.delete(tr.mapping.map(pos), tr.mapping.map(pos + node.nodeSize))
      delete checks[id]
    }
    const additions: Node[] = []
    if (end === undefined) {
      const heading = templateDocument(type, new Set(['acceptance'])).content![0]
      additions.push(schema.nodeFromJSON(heading))
    }
    for (const text of wanted) {
      if (existing.has(text)) continue
      const blockId = crypto.randomUUID()
      checks[blockId] = text
      additions.push(schema.nodes.acceptance.create({ blockId }, schema.text(text)))
    }
    if (additions.length) tr.insert(tr.mapping.map(end ?? doc.content.size), additions)
  }

  const original = fields.original.trim()
  if (original && !body.background && !body.implementation && !body.scope) {
    const { nodes } = section(doc, 'background')
    const blank = nodes.find(({ node }) => node.type.name === 'paragraph' && !node.content.size)
    const paragraphs = original.split(/\r?\n/).map(text => schema.nodes.paragraph.create(null, text ? schema.text(text) : null))
    const start = blank?.pos ?? nodes[0]?.pos ?? 0
    tr.replaceWith(start, start + (blank?.node.nodeSize ?? 0), paragraphs)
  }
  if (tr.docChanged) editor.view.dispatch(closeHistory(tr))
  return checks
}
