import { Extension, getSchema, type JSONContent } from '@tiptap/core'
import type { Node } from '@tiptap/pm/model'
import StarterKit from '@tiptap/starter-kit'
import { t } from './i18n'
import type { Requirement } from './mygo'

const fields = ['background', 'implementation', 'scope', 'acceptance'] as const
type Field = typeof fields[number]
export type RequirementBody = Pick<Requirement, Field> & { bodyDocument?: string }
export type Template = 'business' | 'fix' | 'blank'

export function templates() {
  return {
    business: {
      name: t('业务需求'),
      headings: [t('需求背景'), t('实现逻辑'), t('交付范围'), t('验收条件')],
      hints: [t('谁在什么场景下遇到了什么问题？'), t('系统要如何响应？'), t('涉及哪些页面、服务或接口？'), t('写下可以验证的结果…')],
    },
    fix: {
      name: t('问题修复'),
      headings: [t('问题现象'), t('复现步骤'), t('预期结果'), t('回归验证')],
      hints: [t('描述异常现象…'), t('按顺序描述复现过程…'), t('正确行为是什么？'), t('哪些场景需要复测？')],
    },
    blank: { name: t('空白文档'), headings: [], hints: [] },
  }
}

export function validLink(value: string) {
  return typeof value === 'string' && /^https?:\/\/[^\s]+$/i.test(value) && URL.canParse(value)
}

export const documentExtensions = [
  StarterKit.configure({
    trailingNode: false,
    heading: { levels: [2, 3] },
    link: { openOnClick: false, autolink: false, linkOnPaste: false, isAllowedUri: validLink },
  }),
  Extension.create({
    name: 'requirementSections',
    addGlobalAttributes() {
      return [{
        types: ['heading'],
        attributes: {
          section: { default: null, rendered: false },
          template: { default: null, rendered: false },
        },
      }]
    },
  }),
]

const schema = getSchema(documentExtensions)

function paragraphs(value: string): JSONContent[] {
  return value.split(/\r\n?|\n/).map(text => ({
    type: 'paragraph',
    content: text ? [{ type: 'text', text }] : [],
  }))
}

function chapter(template: Template, index: number, value = ''): JSONContent[] {
  const caption = templates()[template].headings[index]
  return [{
    type: 'heading',
    attrs: { level: 2, section: fields[index], template },
    content: [{ type: 'text', text: caption }],
  }, ...paragraphs(value)]
}

export function templateDocument(template: Template, missing = new Set<Field>(fields)): JSONContent {
  const content = template === 'blank' ? paragraphs('') : fields.flatMap((field, index) =>
    missing.has(field) ? chapter(template, index) : [])
  return { type: 'doc', content }
}

function sectionOf(node: Node): Field | undefined {
  if (node.type.name !== 'heading' || node.attrs.level !== 2) return
  if (fields.includes(node.attrs.section)) return node.attrs.section
  const { business, fix } = templates()
  return fields.find((_, i) => [business.headings[i], fix.headings[i]].includes(node.textContent))
}

export function missingSections(doc: Node) {
  const missing = new Set<Field>(fields)
  doc.forEach(node => {
    const field = sectionOf(node)
    if (field) missing.delete(field)
  })
  return missing
}

export function sectionHint(node: Node) {
  const field = sectionOf(node)
  if (!field) return ''
  const { business, fix } = templates()
  const sample = node.attrs.template === 'fix' || fix.headings.includes(node.textContent) ? fix : business
  return sample.hints[fields.indexOf(field)]
}

function blocks(doc: Node) {
  const sections: Record<Field, Node[]> = { background: [], implementation: [], scope: [], acceptance: [] }
  let field: Field = 'background'
  doc.forEach(node => {
    field = sectionOf(node) ?? field
    sections[field].push(node)
  })
  return sections
}

function plainText(nodes: Node[]) {
  return nodes.filter(node => !sectionOf(node))
    .map(node => node.textBetween(0, node.content.size, '\n', '\n')).join('\n').trim()
}

export function documentLength(doc: Node) {
  let count = 0
  doc.forEach(node => {
    if (!sectionOf(node)) count += [...node.textContent.replace(/\s/g, '')].length
  })
  return count
}

export function canSaveDocument(body: RequirementBody) {
  return fields.some(key => body[key].trim())
}

export function documentFields(doc: Node): RequirementBody {
  const sections = blocks(doc)
  return {
    background: plainText(sections.background),
    implementation: plainText(sections.implementation),
    scope: plainText(sections.scope),
    acceptance: plainText(sections.acceptance),
    bodyDocument: JSON.stringify(doc.toJSON()),
  }
}

function readDocument(raw: string) {
  const doc = schema.nodeFromJSON(JSON.parse(raw))
  doc.check()
  if (doc.type !== schema.topNodeType) throw new Error('Invalid document')
  doc.descendants(node => {
    if (node.marks.some(mark => mark.type.name === 'link' && !validLink(mark.attrs.href))) {
      throw new Error('Invalid link')
    }
  })
  return doc
}

export function requirementDocument(body: RequirementBody, editing = false): JSONContent {
  if (body.bodyDocument) {
    try {
      const doc = readDocument(body.bodyDocument)
      const sections = blocks(doc)
      const changed = fields.filter(field => plainText(sections[field]) !== body[field].trim())
      if (!changed.length) return doc.toJSON()

      // Older clients can still write the four plain-text fields independently.
      const content: JSONContent[] = []
      const replaced = new Set<Field>()
      let field: Field = 'background'
      function replace(key: Field) {
        if (replaced.has(key)) return
        replaced.add(key)
        const heading = sections[key].find(node => sectionOf(node))
        if (heading) content.push(heading.toJSON(), ...paragraphs(body[key]))
        else if (sections[key].length) content.push(...paragraphs(body[key]))
        else if (body[key].trim()) content.push(...chapter('business', fields.indexOf(key), body[key]))
      }
      doc.forEach(node => {
        field = sectionOf(node) ?? field
        if (changed.includes(field)) replace(field)
        else content.push(node.toJSON())
      })
      changed.forEach(replace)
      return { type: 'doc', content: content.length ? content : paragraphs('') }
    } catch {
      // Invalid or newer document formats fall back to the persisted plain text.
    }
  }
  const content = fields.flatMap((key, index) =>
    editing || body[key].trim() ? chapter('business', index, body[key]) : [])
  return { type: 'doc', content: content.length ? content : paragraphs('') }
}

export function mergeDocument(before: RequirementBody, draft: RequirementBody, latest: RequirementBody) {
  const original = blocks(schema.nodeFromJSON(requirementDocument(before, true)))
  const localDocument = schema.nodeFromJSON(requirementDocument(draft, true))
  const local = blocks(localDocument)
  const remote = blocks(schema.nodeFromJSON(requirementDocument(latest, true)))
  const changes = new Set(fields.filter(key => JSON.stringify(original[key]) !== JSON.stringify(local[key])))
  const content: JSONContent[] = []
  const inserted = new Set<Field>()
  let field: Field = 'background'
  localDocument.forEach(node => {
    field = sectionOf(node) ?? field
    if (changes.has(field)) content.push(node.toJSON())
    else if (!inserted.has(field)) content.push(...remote[field].map(block => block.toJSON()))
    inserted.add(field)
  })
  for (const key of fields) {
    if (!inserted.has(key) && !changes.has(key)) content.push(...remote[key].map(node => node.toJSON()))
  }
  return documentFields(schema.nodeFromJSON({ type: 'doc', content: content.length ? content : paragraphs('') }))
}
